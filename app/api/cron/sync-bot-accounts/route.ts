import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { BOT_ACCOUNTS_ENABLED } from '@/lib/constants/features'
import { fetchBotAccounts } from '@/lib/botAccounts/feed'
import { provisionBotAccounts } from '@/lib/botAccounts/provision'
import { applyRoleWithdrawals } from '@/lib/botAccounts/withdrawals'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

/**
 * 봇 발급 계정 반영 + 디스코드 권한이 없는 멤버 탈퇴 처리. 외부 크론이 5분마다 호출한다.
 * `?dry=1` 은 DB 를 바꾸지 않고 탈퇴 대상 이름만 돌려준다.
 */
export async function GET(request: Request) {
  const token = process.env.CRON_SECRET ?? process.env.ADMIN_SYNC_TOKEN
  if (!token || request.headers.get('authorization') !== `Bearer ${token}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const dryRun = new URL(request.url).searchParams.get('dry') === '1'
  if (!BOT_ACCOUNTS_ENABLED && !dryRun) return NextResponse.json({ ok: false, status: 'disabled' })

  try {
    // 관리자 명단을 못 읽으면 관리자를 탈퇴시킬 수 있으므로 전체를 중단한다.
    const { data: adminRows, error } = await supabaseAdmin.from('admins').select('user_id, discord_id')
    if (error) throw new Error(`관리자 조회 실패: ${error.message}`)
    const admins = {
      discordIds: new Set((adminRows ?? []).flatMap((a) => (a.discord_id ? [a.discord_id as string] : []))),
      userIds: new Set((adminRows ?? []).flatMap((a) => (a.user_id ? [a.user_id as string] : []))),
    }

    const feed = await fetchBotAccounts()
    const accounts = feed.status === 'ready' ? feed.accounts : null
    const provision = accounts && !dryRun ? await provisionBotAccounts(accounts, admins.discordIds) : null
    const withdrawals = await applyRoleWithdrawals(accounts, admins, dryRun)

    if (!dryRun) {
      revalidatePath('/')
      revalidatePath('/lol')
      revalidatePath('/steam')
      revalidatePath('/discord')
    }
    return NextResponse.json({
      ok: feed.status === 'ready' && withdrawals.status !== 'blocked' && withdrawals.status !== 'unavailable',
      feed: feed.status,
      invalid_accounts: feed.status === 'ready' ? feed.invalid : 0,
      provision,
      withdrawals,
    })
  } catch (e) {
    console.error('[bot-accounts] 크론 실패', e instanceof Error ? e.message : '오류 발생')
    return NextResponse.json({ error: '봇 계정을 반영하지 못했습니다.' }, { status: 500 })
  }
}
