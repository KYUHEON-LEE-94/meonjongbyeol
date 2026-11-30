import { NextResponse } from 'next/server'
import { requireAdmin } from '@/app/lib/isAdmin'
import { revalidatePath } from 'next/cache'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/supabase'
import { UUID_RE } from '@/lib/calendar/events'
import { isMissingTableError, type PgErrorLike } from '@/lib/db/pgErrors'

export const dynamic = 'force-dynamic'

/**
 * members를 참조하는 자식 테이블. FK의 ON DELETE 설정이 무엇이든(NO ACTION 포함)
 * 추방이 동작하도록 애플리케이션에서 명시적으로 먼저 정리한다.
 * 순서: 리프 → 루트.
 */
const CHILD_TABLES = [
  'riot_accounts',
  'custom_game_teams',
  'custom_game_participants',
  'steam_owned_games',
  'sync_logs',
] as const

/**
 * TFT 시절 레거시 테이블(scripts/sql/20261201_drop_legacy_tft.sql 이 DROP 한다).
 * SQL 실행 전에는 FK 가 members 삭제를 막지 않도록 행을 먼저 지우고,
 * 실행 후에는 테이블 부재(42P01/PGRST205)를 무시해 SQL 전후 모두 추방이 동작하게 한다.
 * 어차피 DROP 될 데이터라 hall_of_fame 도 스냅샷 보존 없이 삭제한다.
 * 타입에서 제거된 테이블이라 untyped 클라이언트로 호출한다. SQL 적용·배포가 끝나면 이 목록째 지운다.
 */
const LEGACY_CHILD_TABLES = [
  'custom_game_results',
  'member_rank_history',
  'tft_match_participants',
  'hall_of_fame',
] as const

// 테이블 자체가 없는 환경이나 컬럼 부재(42703)는 정리할 대상이 없다는 뜻이므로 무시한다.
function isIgnorablePurgeError(error: PgErrorLike): boolean {
  return isMissingTableError(error) || error?.code === '42703'
}

async function purgeChildRows(
  supabase: SupabaseClient<Database>,
  memberId: string,
): Promise<string | null> {
  const legacy = supabase as unknown as SupabaseClient
  for (const table of LEGACY_CHILD_TABLES) {
    const { error } = await legacy.schema('public').from(table).delete().eq('member_id', memberId)
    if (error && !isIgnorablePurgeError(error)) {
      return `${table} 정리 실패: ${error.message}`
    }
  }
  for (const table of CHILD_TABLES) {
    const { error } = await supabase.schema('public').from(table).delete().eq('member_id', memberId)
    if (error && !isIgnorablePurgeError(error)) {
      return `${table} 정리 실패: ${error.message}`
    }
  }
  return null
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: memberId } = await params

  const { ok, supabase } = await requireAdmin()
  if (!ok) {
    return NextResponse.json({ ok: false, message: '관리자만 가능합니다.' }, { status: 403 })
  }
  if (!UUID_RE.test(memberId)) {
    return NextResponse.json({ ok: false, message: '멤버 식별자가 올바르지 않습니다.' }, { status: 400 })
  }

  const { data: member, error: memberError } = await supabase
    .schema('public')
    .from('members')
    .select('id, member_name')
    .eq('id', memberId)
    .maybeSingle()

  if (memberError) {
    return NextResponse.json({ ok: false, message: memberError.message }, { status: 500 })
  }
  if (!member) {
    return NextResponse.json({ ok: false, message: '해당 멤버를 찾을 수 없습니다.' }, { status: 404 })
  }

  // 오조작 방지: 멤버명을 정확히 타이핑해야만 삭제된다.
  const body = await req.json().catch(() => null)
  const confirmName = String((body as { confirmName?: unknown } | null)?.confirmName ?? '').trim()

  if (confirmName !== member.member_name) {
    return NextResponse.json(
      { ok: false, message: '멤버명이 일치하지 않습니다. 정확히 입력해주세요.' },
      { status: 400 },
    )
  }

  const purgeError = await purgeChildRows(supabase, memberId)
  if (purgeError) {
    return NextResponse.json({ ok: false, message: purgeError }, { status: 500 })
  }

  const { error: memberDeleteError } = await supabase
    .schema('public')
    .from('members')
    .delete()
    .eq('id', memberId)

  if (memberDeleteError) {
    return NextResponse.json({ ok: false, message: memberDeleteError.message }, { status: 500 })
  }

  revalidatePath('/lol')
  revalidatePath('/')
  revalidatePath('/custom-games')
  revalidatePath('/admin/members/control')

  return NextResponse.json({ ok: true, memberId, message: `"${member.member_name}" 멤버를 삭제했습니다.` })
}
