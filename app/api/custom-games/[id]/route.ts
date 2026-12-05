import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { resolveAvatarUrl, withAvatarColumn } from '@/lib/members/avatar'
import { authorizeGameManage, canManageGame, getViewerMember } from '@/lib/customGames/authorize'
import {
  fetchGame,
  isCheckViolation,
  isMissingColumnError,
  lolMigrationRequiredResponse,
  migrationRequiredResponse,
  steamMigrationRequiredResponse,
} from '@/lib/customGames/game'
import {
  effectiveMemberCapacity,
  participationPosition,
  splitParticipants,
} from '@/lib/customGames/waitlist'
import { LOL_ROUND, filterConfirmedSlots } from '@/lib/customGames/lolSlots'
import { fetchLolResultRaw, type FetchLolResultRaw } from '@/lib/customGames/lolResults'
import type { LolResultView } from '@/lib/customGames/lolStats'
import {
  parseCapacity,
  parseGameKind,
  parseGameType,
  parseMaxRounds,
  parseScheduledAt,
  parseTitle,
  type GameKind,
} from '@/lib/customGames/constants'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

type DetailMemberRow = {
  id: string
  member_name: string
  riot_game_name: string | null
  riot_tagline: string | null
  lol_tier: string | null
  lol_rank: string | null
  lol_league_points: number | null
  discord_avatar_url?: string | null
}

export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params

  const fetched = await fetchGame(id)
  if (!fetched.ok) return fetched.response
  const game = fetched.game

  const viewer = await getViewerMember()
  const viewerMemberId = viewer?.member?.id ?? null

  // ── 멤버 참가자 ──────────────────────────────────────────────────
  const { data: participantRows } = await supabaseAdmin
    .from('custom_game_participants')
    .select('id, member_id, joined_at')
    .eq('custom_game_id', id)
    .order('joined_at')
    .order('id')

  // ── 롤 협곡 결과(스냅샷) — 이름·아바타는 아래 멤버 조회에 합쳐 한 번에 해석한다 ──
  // 미적용(테이블 부재)·기타 오류 모두 상세 GET 은 200 을 유지하고 결과 UI 만 숨긴다.
  const isRift = game.game_kind === 'lol' && game.lol_mode === 'rift'
  let lolResultRaw: FetchLolResultRaw | null = null
  if (isRift) {
    lolResultRaw = await fetchLolResultRaw(id)
    if (!lolResultRaw.ok && !lolResultRaw.missing) {
      console.warn('[custom-games/detail] 내전 결과 조회 실패 — 결과 UI 를 숨긴다')
    }
  }
  const lolResultIds = lolResultRaw?.ok
    ? [
        ...lolResultRaw.players.flatMap((p) => (p.member_id ? [p.member_id] : [])),
        ...(lolResultRaw.header?.recorded_by ? [lolResultRaw.header.recorded_by] : []),
      ]
    : []

  const memberIds = (participantRows ?? []).map((p) => p.member_id)
  const lookupIds = [
    ...new Set([...memberIds, ...(game.host_member_id ? [game.host_member_id] : []), ...lolResultIds]),
  ]

  const { data: memberData } = await withAvatarColumn((cols) =>
    supabaseAdmin
      .from('members')
      .select(`id, member_name, riot_game_name, riot_tagline, lol_tier, lol_rank, lol_league_points${cols}`)
      .in('id', lookupIds.length > 0 ? lookupIds : ['__none__']),
  )
  const memberRows = (memberData ?? []) as DetailMemberRow[]

  const memberMap = new Map(memberRows.map((m) => [m.id, m]))

  // ── 게스트 참가자 ─────────────────────────────────────────────────
  // 레거시 롤체 내전의 게스트도 정원을 소비하므로(effectiveMemberCapacity) 조회는 유지한다.
  const { data: guestRows } = await supabaseAdmin
    .from('custom_game_guests')
    .select('id, display_name')
    .eq('custom_game_id', id)
    .order('joined_at')

  const guests = guestRows ?? []

  // 확정/대기는 저장된 상태가 아니라 (joined_at, id) 순번에서 파생된다.
  const { confirmed, waitlist } = splitParticipants(
    participantRows ?? [],
    effectiveMemberCapacity(game.capacity, guests.length),
  )

  const toParticipant = (
    p: { id: string; member_id: string; joined_at: string },
    index: number,
    isConfirmed: boolean,
  ) => {
    const m = memberMap.get(p.member_id)
    return {
      id: p.id,
      member_id: p.member_id,
      member_name: m?.member_name ?? '알 수 없음',
      riot_game_name: m?.riot_game_name ?? '',
      riot_tagline: m?.riot_tagline ?? '',
      lol_tier: m?.lol_tier ?? null,
      lol_rank: m?.lol_rank ?? null,
      lol_league_points: m?.lol_league_points ?? null,
      avatar_url: resolveAvatarUrl(m),
      joined_at: p.joined_at,
      position: index + 1,
      confirmed: isConfirmed,
      is_host: p.member_id === game.host_member_id,
    }
  }

  const confirmedParticipants = confirmed.map((p, i) => toParticipant(p, i, true))
  const waitlistParticipants = waitlist.map((p, i) => toParticipant(p, confirmed.length + i, false))
  // 기존 소비자를 위해 전체 목록도 그대로 유지한다.
  const participants = [...confirmedParticipants, ...waitlistParticipants]

  // ── 롤 팀/포지션 배정 (롤 전용, position 포함) ──────────────────────
  let lolTeams: {
    team_index: number
    member_id: string | null
    guest_id: string | null
    guest_name: string | null
    position: string | null
  }[] = []
  if (game.game_kind === 'lol') {
    const withPosition = await supabaseAdmin
      .from('custom_game_teams')
      .select('team_index, member_id, guest_id, guest_name, position')
      .eq('custom_game_id', id)
      .eq('round_number', LOL_ROUND)
      .order('team_index')
    if (withPosition.error) {
      // 20260731(position)/20260732(guest_name) 미적용 → 없이 재조회해 degrade.
      if (isMissingColumnError(withPosition.error)) {
        const { data: legacyRows } = await supabaseAdmin
          .from('custom_game_teams')
          .select('team_index, member_id, guest_id')
          .eq('custom_game_id', id)
          .eq('round_number', LOL_ROUND)
          .order('team_index')
        lolTeams = (legacyRows ?? []).map((t) => ({ ...t, position: null, guest_name: null }))
      }
    } else {
      lolTeams = withPosition.data ?? []
    }
    // ★ 표시 필터 = replace_lol_teams 비교 필터(round 1 + 외부인 또는 확정 멤버).
    //   대기로 밀린 멤버의 잔존 행을 숨긴다 — 둘이 어긋나면 관리자 저장이 영구 409 가 된다.
    lolTeams = filterConfirmedSlots(lolTeams, new Set(confirmed.map((p) => p.member_id)))
  }

  const mySlotRow = viewerMemberId ? lolTeams.find((t) => t.member_id === viewerMemberId) : undefined

  let lolResult: LolResultView | null = null
  if (lolResultRaw?.ok && lolResultRaw.header) {
    const header = lolResultRaw.header
    lolResult = {
      winner_team: header.winner_team,
      recorded_at: header.recorded_at,
      updated_at: header.updated_at,
      recorded_by_name: header.recorded_by ? memberMap.get(header.recorded_by)?.member_name ?? null : null,
      players: lolResultRaw.players.map((p) => {
        const m = p.member_id ? memberMap.get(p.member_id) : undefined
        return {
          team_index: p.team_index,
          position: p.position,
          member_id: p.member_id,
          display_name: m?.member_name ?? p.display_name,
          is_guest: p.is_guest,
          avatar_url: m ? resolveAvatarUrl(m) : null,
        }
      }),
    }
  }

  const mine = viewerMemberId
    ? participants.find((p) => p.member_id === viewerMemberId) ?? null
    : null

  return NextResponse.json({
    game: {
      ...game,
      host_member_name: game.host_member_id
        ? memberMap.get(game.host_member_id)?.member_name ?? null
        : null,
    },
    participants,
    confirmed: confirmedParticipants,
    waitlist: waitlistParticipants,
    guests,
    lol_teams: lolTeams,
    my_slot: mySlotRow ? { team_index: mySlotRow.team_index, position: mySlotRow.position } : null,
    lol_result_enabled: Boolean(lolResultRaw?.ok),
    lol_result: lolResult,
    can_manage: canManageGame(game, viewerMemberId, viewer?.isAdmin ?? false),
    my_participation: mine
      ? {
          id: mine.id,
          ...participationPosition(mine.position - 1, confirmedParticipants.length),
          is_host: mine.is_host,
        }
      : null,
    ...(fetched.migrationRequired ? { migration_required: true } : {}),
  })
}

export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params

  const auth = await authorizeGameManage(id)
  if (!auth.ok) return auth.response
  const { game } = auth

  if (game.status === 'ended' || game.status === 'cancelled') {
    return NextResponse.json({ error: '종료된 내전은 수정할 수 없습니다' }, { status: 400 })
  }

  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: '요청 형식이 올바르지 않습니다' }, { status: 400 })
  }

  // ⚠ 화이트리스트. host_member_id / status / id 는 어떤 경우에도 여기서 바뀌지 않는다.
  const patch: {
    title?: string
    game_kind?: GameKind
    game_kind_label?: string | null
    steam_app_id?: number | null
    lol_mode?: string | null
    game_type?: string
    capacity?: number
    max_rounds?: number
    scheduled_at?: string
  } = {}

  if (body.title !== undefined) {
    const parsed = parseTitle(body.title)
    if (!parsed.ok) return NextResponse.json({ error: parsed.message }, { status: 400 })
    patch.title = parsed.value
  }

  // 레거시 롤체(tft) 행은 종류를 유지한 채 제목·일정·정원만 고칠 수 있어야 한다(새 tft 생성·전환은 거부).
  const kind = parseGameKind(
    body.game_kind !== undefined ? body.game_kind : game.game_kind,
    body.game_kind_label !== undefined ? body.game_kind_label : game.game_kind_label,
    body.steam_app_id !== undefined ? body.steam_app_id : game.steam_app_id,
    body.lol_mode !== undefined ? body.lol_mode : game.lol_mode,
    { allowLegacyTft: game.game_kind === 'tft' && (body.game_kind === undefined || body.game_kind === 'tft') },
  )
  if (!kind.ok) return NextResponse.json({ error: kind.message }, { status: 400 })

  if (
    body.game_kind !== undefined ||
    body.game_kind_label !== undefined ||
    body.steam_app_id !== undefined ||
    body.lol_mode !== undefined
  ) {
    patch.game_kind = kind.value.game_kind
    patch.game_kind_label = kind.value.game_kind_label
    // ⚠ kind가 steam이 아니게 되면 appid를 반드시 함께 비운다.
    //   앱이 빠뜨려도 DB CHECK(20260727 STEP 3)가 23514로 최종 차단한다.
    if (kind.value.steam_app_id !== game.steam_app_id) {
      patch.steam_app_id = kind.value.steam_app_id
    }
    // ⚠ kind가 lol이 아니게 되면 lol_mode를 반드시 함께 비운다.
    //   앱이 빠뜨려도 DB CHECK(20260731)가 23514로 최종 차단한다.
    if (kind.value.lol_mode !== game.lol_mode) {
      patch.lol_mode = kind.value.lol_mode
    }
  }

  const gameType = parseGameType(
    kind.value.game_kind !== 'tft'
      ? 'solo'
      : body.game_type !== undefined
        ? body.game_type
        : game.game_type,
  )
  if (!gameType.ok) return NextResponse.json({ error: gameType.message }, { status: 400 })
  if (gameType.value !== game.game_type) patch.game_type = gameType.value

  const capacity = parseCapacity(
    body.capacity !== undefined ? body.capacity : game.capacity,
    kind.value.game_kind,
    gameType.value,
  )
  if (!capacity.ok) return NextResponse.json({ error: capacity.message }, { status: 400 })
  if (capacity.value !== game.capacity) patch.capacity = capacity.value

  if (body.max_rounds !== undefined) {
    const parsed = parseMaxRounds(body.max_rounds)
    if (!parsed.ok) return NextResponse.json({ error: parsed.message }, { status: 400 })
    patch.max_rounds = parsed.value
  }

  if (body.scheduled_date !== undefined || body.scheduled_time !== undefined) {
    const parsed = parseScheduledAt(body.scheduled_date, body.scheduled_time)
    if (!parsed.ok) return NextResponse.json({ error: parsed.message }, { status: 400 })
    patch.scheduled_at = parsed.value
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ ok: true, unchanged: true })
  }

  const { error } = await supabaseAdmin.from('custom_games').update(patch).eq('id', id)
  if (error) {
    if (patch.steam_app_id !== undefined || kind.value.game_kind === 'steam') {
      if (isMissingColumnError(error) || isCheckViolation(error)) {
        return steamMigrationRequiredResponse()
      }
    }
    if (patch.lol_mode !== undefined || kind.value.game_kind === 'lol') {
      if (isMissingColumnError(error) || isCheckViolation(error)) {
        return lolMigrationRequiredResponse()
      }
    }
    if (isMissingColumnError(error)) return migrationRequiredResponse()
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  // 게임 종류가 실제로 바뀌면 이전 종류의 팀 배정(TFT 4팀×2 / 롤 5:5·포지션)은
  // 새 화면에서 렌더되지 않아 관리 불가 상태로 남는다. 종류 전환 시 함께 정리한다.
  if (patch.game_kind !== undefined && patch.game_kind !== game.game_kind) {
    await supabaseAdmin.from('custom_game_teams').delete().eq('custom_game_id', id)
  }

  // 일정이 실제로 바뀌면 리마인더(30분 디스코드 / 60분 웹 푸시)를 재무장한다.
  // 이미 발송된 내전을 미루면 claim 컬럼이 남아 새 시각에 대한 알림이 영영 오지 않는다.
  // ★ 메인 patch 에 넣지 않고 컬럼별로 따로 update 한다 — 마이그레이션 미적용 환경에서
  //   컬럼 하나가 없으면(PGRST204) 일정 변경 자체가 실패하고, 한쪽 부재가 다른 쪽 리셋을 막는다.
  if (patch.scheduled_at !== undefined) {
    const prevMs = game.scheduled_at ? new Date(game.scheduled_at).getTime() : NaN
    if (new Date(patch.scheduled_at).getTime() !== prevMs) {
      const [discordReset, pushReset] = await Promise.all([
        supabaseAdmin.from('custom_games').update({ reminder_sent_at: null }).eq('id', id),
        supabaseAdmin.from('custom_games').update({ push_reminder_sent_at: null }).eq('id', id),
      ])
      for (const [column, result] of [
        ['reminder_sent_at', discordReset],
        ['push_reminder_sent_at', pushReset],
      ] as const) {
        if (result.error && !isMissingColumnError(result.error)) {
          console.warn('[custom-games] 리마인더 재무장 실패', { gameId: id, column, message: result.error.message })
        }
      }
    }
  }

  return NextResponse.json({ ok: true })
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params

  const auth = await authorizeGameManage(id)
  if (!auth.ok) return auth.response

  const { error } = await supabaseAdmin.from('custom_games').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
