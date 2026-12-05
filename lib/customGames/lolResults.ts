import 'server-only'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { isMissingFunctionError, isMissingTableError, type PgErrorLike } from '@/lib/db/pgErrors'
import type { LolTeamIndex } from './lolStats'

export const LOL_RESULT_MIGRATION_REQUIRED_MESSAGE =
  '내전 결과 기록 기능이 아직 활성화되지 않았습니다. 관리자에게 문의해주세요. ' +
  '(scripts/sql/20261205_custom_game_lol_results.sql 미적용)'

export function lolResultMigrationRequiredResponse(): NextResponse {
  return NextResponse.json(
    { error: LOL_RESULT_MIGRATION_REQUIRED_MESSAGE, migration_required: true },
    { status: 503 },
  )
}

/** 결과 테이블/RPC 부재(20261205 미적용). */
export function isLolResultMigrationMissing(error: PgErrorLike): boolean {
  return isMissingTableError(error) || isMissingFunctionError(error)
}

/** 결과 기록·수정 가능 상태. recruiting 은 팀이 계속 바뀌므로 거부한다. */
export const LOL_RESULT_RECORDABLE_STATUSES: readonly string[] = ['ended', 'in_progress']

export const LOL_RESULT_RPC_STATUSES = [
  'recorded',
  'updated',
  'noop',
  'not_found',
  'not_rift',
  'not_ended',
  'invalid',
  'empty_team',
  'no_members',
] as const
export type LolResultRpcStatus = (typeof LOL_RESULT_RPC_STATUSES)[number]

export function isLolResultRpcStatus(value: unknown): value is LolResultRpcStatus {
  return typeof value === 'string' && (LOL_RESULT_RPC_STATUSES as readonly string[]).includes(value)
}

export type LolResultRpcRow = {
  status: LolResultRpcStatus
  winner_team: number | null
  team1_count: number
  team2_count: number
  member_count: number
}

function toInt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** record_lol_result 반환(returns table → 배열). 컬럼명은 SQL 의 out_ 접두사와 일치해야 한다. */
export function parseRecordLolResultRow(data: unknown): LolResultRpcRow | null {
  const raw: unknown = Array.isArray(data) ? data[0] : data
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!isLolResultRpcStatus(r.out_status)) return null
  return {
    status: r.out_status,
    winner_team: typeof r.out_winner_team === 'number' ? r.out_winner_team : null,
    team1_count: toInt(r.out_team1_count),
    team2_count: toInt(r.out_team2_count),
    member_count: toInt(r.out_member_count),
  }
}

export type LolResultHeaderRow = {
  game_id: string
  winner_team: LolTeamIndex
  recorded_by: string | null
  recorded_at: string
  updated_at: string
}

export type LolResultPlayerRow = {
  team_index: LolTeamIndex
  position: string | null
  member_id: string | null
  guest_name: string | null
  display_name: string
  is_guest: boolean
}

export type FetchLolResultRaw =
  | { ok: true; header: LolResultHeaderRow | null; players: LolResultPlayerRow[] }
  | { ok: false; missing: boolean }

/** 결과 헤더 + 스냅샷(최대 10행). 이름·아바타 해석은 호출부(상세 GET)의 멤버 조회에 합친다. */
export async function fetchLolResultRaw(gameId: string): Promise<FetchLolResultRaw> {
  const header = await supabaseAdmin
    .from('custom_game_lol_results')
    .select('game_id, winner_team, recorded_by, recorded_at, updated_at')
    .eq('game_id', gameId)
    .maybeSingle()
  if (header.error) return { ok: false, missing: isMissingTableError(header.error) }
  if (!header.data) return { ok: true, header: null, players: [] }

  const players = await supabaseAdmin
    .from('custom_game_lol_result_players')
    .select('team_index, position, member_id, guest_name, display_name, is_guest')
    .eq('game_id', gameId)
    .order('team_index')
    .order('id')
  if (players.error) return { ok: false, missing: isMissingTableError(players.error) }

  return {
    ok: true,
    header: header.data as LolResultHeaderRow,
    players: (players.data ?? []) as LolResultPlayerRow[],
  }
}

export type LolMemberStatRow = {
  member_id: string
  games: number
  wins: number
  losses: number
  last_played_at: string | null
  recent: string
}

/**
 * 승인 멤버 공개 집계(service_role RPC). 세션을 읽지 않으므로 ISR 페이지(/lol)에서 호출해도 안전하다.
 * 미적용·실패면 ok:false — 호출부는 섹션을 숨긴다.
 */
export async function fetchLolMemberStats(): Promise<{ ok: true; rows: LolMemberStatRow[] } | { ok: false }> {
  const { data, error } = await supabaseAdmin.rpc('lol_custom_game_member_stats')
  if (error) {
    if (!isLolResultMigrationMissing(error)) {
      console.warn('[lol-results] 내전 전적 집계 실패', error.message)
    }
    return { ok: false }
  }
  if (!Array.isArray(data)) return { ok: true, rows: [] }

  const rows: LolMemberStatRow[] = []
  for (const item of data as unknown[]) {
    if (!item || typeof item !== 'object') continue
    const r = item as Record<string, unknown>
    if (typeof r.out_member_id !== 'string') continue
    rows.push({
      member_id: r.out_member_id,
      games: toInt(r.out_games),
      wins: toInt(r.out_wins),
      losses: toInt(r.out_losses),
      last_played_at: typeof r.out_last_played_at === 'string' ? r.out_last_played_at : null,
      recent: typeof r.out_recent === 'string' ? r.out_recent : '',
    })
  }
  return { ok: true, rows }
}
