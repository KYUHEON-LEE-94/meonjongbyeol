import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { authorizeGameManage } from '@/lib/customGames/authorize'
import { rejectNonLolGame } from '@/lib/customGames/game'
import { getConfirmedMemberIds } from '@/lib/customGames/lolSlots'
import {
  LOL_RESULT_RECORDABLE_STATUSES,
  isLolResultMigrationMissing,
  lolResultMigrationRequiredResponse,
  parseRecordLolResultRow,
} from '@/lib/customGames/lolResults'
import { LOL_CAPACITY } from '@/lib/customGames/constants'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const TEAM_SIZE = LOL_CAPACITY / 2

/**
 * 롤 협곡 내전 결과(승리 팀) 기록·수정(PUT) / 취소(DELETE). 관리자 OR 주최자(canManageGame).
 *
 * ⚠ body 에서는 winner_team 만 읽는다. recorded_by 는 세션에서 해석한 member id 뿐이다.
 *   최초 기록 때 custom_game_teams 를 스냅샷으로 복사하고, 수정은 승리 팀만 바꾼다(RPC).
 *   종료 RPC(포인트)와 독립 — 결과 기록·수정·취소는 point_ledger 를 건드리지 않는다.
 */
export async function PUT(req: Request, ctx: Ctx) {
  const { id } = await ctx.params

  const auth = await authorizeGameManage(id)
  if (!auth.ok) return auth.response
  const { viewer, game } = auth

  const notLol = rejectNonLolGame(game)
  if (notLol) return notLol
  if (game.lol_mode !== 'rift') {
    return NextResponse.json({ error: '협곡 내전에서만 결과를 기록할 수 있습니다' }, { status: 400 })
  }
  if (!LOL_RESULT_RECORDABLE_STATUSES.includes(game.status)) {
    return NextResponse.json({ error: '내전을 종료한 뒤 결과를 기록할 수 있습니다' }, { status: 400 })
  }

  const body = (await req.json().catch(() => null)) as { winner_team?: unknown } | null
  const winner = body?.winner_team
  if (winner !== 1 && winner !== 2) {
    return NextResponse.json({ error: '승리 팀은 1 또는 2여야 합니다' }, { status: 400 })
  }

  const confirmed = await getConfirmedMemberIds(game)
  if (!confirmed.ok) {
    console.error('[custom-games/lol-result] 확정 인원 조회 실패', confirmed.message)
    return NextResponse.json({ error: '결과를 기록하지 못했습니다' }, { status: 500 })
  }

  const { data, error } = await supabaseAdmin.rpc('record_lol_result', {
    p_game_id: id,
    p_winner_team: winner,
    p_recorded_by: viewer.member?.id ?? null,
    p_confirmed: [...confirmed.ids],
  })

  if (error) {
    if (isLolResultMigrationMissing(error)) return lolResultMigrationRequiredResponse()
    console.error('[custom-games/lol-result] 기록 실패', error.message)
    return NextResponse.json({ error: '결과를 기록하지 못했습니다' }, { status: 500 })
  }

  const row = parseRecordLolResultRow(data)
  if (!row) return NextResponse.json({ error: '알 수 없는 응답입니다' }, { status: 500 })

  switch (row.status) {
    case 'recorded':
    case 'updated':
    case 'noop': {
      if (row.status !== 'noop') revalidatePath('/lol')
      return NextResponse.json({
        ok: true,
        status: row.status,
        winner_team: row.winner_team,
        team1_count: row.team1_count,
        team2_count: row.team2_count,
        incomplete: row.team1_count !== TEAM_SIZE || row.team2_count !== TEAM_SIZE,
      })
    }
    case 'not_found':
      return NextResponse.json({ error: '내전을 찾을 수 없습니다' }, { status: 404 })
    case 'not_rift':
      return NextResponse.json({ error: '협곡 내전에서만 결과를 기록할 수 있습니다' }, { status: 400 })
    case 'not_ended':
      return NextResponse.json({ error: '내전을 종료한 뒤 결과를 기록할 수 있습니다' }, { status: 400 })
    case 'invalid':
      return NextResponse.json({ error: '요청 형식이 올바르지 않습니다' }, { status: 400 })
    case 'empty_team':
      return NextResponse.json({ error: '양 팀에 최소 1명씩 배정되어야 합니다' }, { status: 400 })
    case 'no_members':
      return NextResponse.json({ error: '멤버가 한 명도 없는 경기는 기록할 수 없습니다' }, { status: 400 })
    default:
      return NextResponse.json({ error: '알 수 없는 응답입니다' }, { status: 500 })
  }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params

  const auth = await authorizeGameManage(id)
  if (!auth.ok) return auth.response

  const notLol = rejectNonLolGame(auth.game)
  if (notLol) return notLol

  const { data, error } = await supabaseAdmin.rpc('delete_lol_result', { p_game_id: id })

  if (error) {
    if (isLolResultMigrationMissing(error)) return lolResultMigrationRequiredResponse()
    console.error('[custom-games/lol-result] 취소 실패', error.message)
    return NextResponse.json({ error: '결과를 취소하지 못했습니다' }, { status: 500 })
  }

  const status: unknown = data
  if (status !== 'deleted' && status !== 'none') {
    return NextResponse.json({ error: '알 수 없는 응답입니다' }, { status: 500 })
  }
  if (status === 'deleted') revalidatePath('/lol')
  return NextResponse.json({ ok: true, status })
}
