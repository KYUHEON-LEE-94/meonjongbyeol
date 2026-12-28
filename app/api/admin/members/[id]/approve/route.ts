import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { requireAdmin } from '@/app/lib/isAdmin'
import { syncOneMember } from '@/lib/sync/syncMember'
import { doSyncMember } from '@/lib/sync/doSyncMember'
import { writeSyncLog } from '@/lib/sync/writeSyncLog'
import { liftWithdrawal } from '@/lib/botAccounts/withdrawals'
import { memberHasRiotAccount } from '@/lib/members/primaryAccount'

export const dynamic = 'force-dynamic'

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { ok, user, supabase } = await requireAdmin()
  if (!ok) {
    return NextResponse.json({ ok: false, message: '관리자만 가능합니다.' }, { status: 403 })
  }

  const { id: memberId } = await ctx.params

  const { data: member, error: findError } = await supabase
    .schema('public')
    .from('members')
    .select('id, member_name, status, user_id')
    .eq('id', memberId)
    .maybeSingle()

  if (findError) {
    return NextResponse.json({ ok: false, message: findError.message }, { status: 500 })
  }
  if (!member) {
    return NextResponse.json({ ok: false, message: '해당 멤버를 찾을 수 없습니다.' }, { status: 404 })
  }
  if (member.status === 'approved') {
    return NextResponse.json({ ok: false, message: '이미 승인된 멤버입니다.' }, { status: 409 })
  }

  // 자동 탈퇴된 멤버는 로그인 차단부터 푼다. 디스코드 권한이 계속 없으면 크론이 다시 탈퇴시킨다.
  if (member.status === 'withdrawn') {
    try {
      await liftWithdrawal(member.id, member.user_id)
    } catch (e) {
      return NextResponse.json({ ok: false, message: e instanceof Error ? e.message : '탈퇴 해제에 실패했습니다.' }, { status: 500 })
    }
  }

  const { error: updateError } = await supabase
    .schema('public')
    .from('members')
    .update({
      status: 'approved',
      approved_at: new Date().toISOString(),
      approved_by: user.id,
      rejected_reason: null,
    })
    .eq('id', memberId)

  if (updateError) {
    return NextResponse.json({ ok: false, message: updateError.message }, { status: 400 })
  }

  revalidatePath('/lol')
  revalidatePath('/')
  revalidatePath('/admin/members/control')

  // 스팀만으로 가입한 멤버(라이엇 미등록)는 동기화할 계정이 없다 → 경고 없이 승인만 완료.
  const riot = await memberHasRiotAccount(memberId)
  if (riot.ok && !riot.hasRiot) {
    return NextResponse.json({
      ok: true,
      memberId,
      message: '승인이 완료되었습니다. (라이엇 미등록 — 랭크 동기화 생략)',
      syncWarning: null,
    })
  }

  // 승인 자체는 이미 확정됐으므로 Riot 동기화 실패는 경고로만 돌려준다(롤백하지 않음).
  const t0 = Date.now()
  let syncWarning: string | null = null
  try {
    const result = await syncOneMember(memberId, doSyncMember)
    // skipped = 다른 실행(크론 등)이 이미 이 멤버를 동기화 중이다. 실패가 아니므로 경고하지 않는다.
    const skipped = result.skipped === 'in_progress'
    await writeSyncLog({
      type: 'manual',
      memberId,
      status: skipped ? 'skipped' : result.ok ? 'success' : 'error',
      message: skipped ? 'in_progress' : result.error ?? null,
      durationMs: Date.now() - t0,
    })
    if (!result.ok && !skipped) {
      syncWarning = result.error ?? '동기화에 실패했습니다. Riot ID를 확인해주세요.'
    }
  } catch (e) {
    syncWarning = e instanceof Error ? e.message : '동기화 중 오류가 발생했습니다.'
  }

  if (!syncWarning) {
    revalidatePath('/lol')
    revalidatePath('/')
  }

  return NextResponse.json({
    ok: true,
    memberId,
    message: syncWarning
      ? `승인은 완료됐지만 동기화에 실패했습니다: ${syncWarning}`
      : '승인 및 동기화가 완료되었습니다.',
    syncWarning,
  })
}
