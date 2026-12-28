import { isBotIssuedMember } from '@/lib/botAccounts/member'
import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { createRouteClient } from '@/lib/supabase/route'
import { supabaseService } from '@/lib/supabase/service'
import { getDiscordId } from '@/lib/auth/discord'
import {
  RIOT_OR_STEAM_REQUIRED_MESSAGE,
  isSameRiotId,
  parseSelfRegistrationInput,
  type RiotIdInput,
} from '@/lib/members/memberInput'
import { applySteamLink, prepareSteamLink } from '@/lib/members/steamLink'
import { isNotNullViolation } from '@/lib/db/pgErrors'
import {
  REQUIRE_REAPPROVAL_ON_RIOT_ID_CHANGE,
  ensurePrimaryAccount,
  mirrorPrimaryToMember,
} from '@/lib/members/primaryAccount'
import { RIOT_ID_NOT_FOUND_MESSAGE, isRiotIdNotFound } from '@/lib/riot/verifyRiotId'

export const dynamic = 'force-dynamic'

const RIOT_OPTIONAL_MIGRATION_MESSAGE =
  '스팀만으로 가입하는 기능이 아직 활성화되지 않았습니다. 라이엇 ID로 등록하거나 관리자에게 문의해주세요. (scripts/sql/20261130_member_riot_optional.sql 미적용)'

/** members 쓰기 이전에만 호출한다 — 존재하지 않는 Riot ID 로 행을 바꾸지 않는다. */
function riotIdNotFoundResponse() {
  return NextResponse.json({ ok: false, message: RIOT_ID_NOT_FOUND_MESSAGE }, { status: 400 })
}

/**
 * members(사람)와 riot_accounts(계정) 양쪽을 정합화한다.
 * 이 라우트가 다루는 것은 항상 **대표 계정**이다(부계정은 /api/me/riot-accounts 담당).
 * 마이그레이션 미적용 환경에서는 ensurePrimaryAccount가 무해하게 통과한다.
 */
async function syncPrimaryAccount(
  memberId: string,
  input: RiotIdInput,
): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  const ensured = await ensurePrimaryAccount(memberId, input)
  if (!ensured.ok) {
    return {
      ok: false,
      status: ensured.conflict ? 409 : 400,
      message: ensured.conflict
        ? '이미 다른 멤버가 등록한 라이엇 ID입니다. 관리자에게 문의해주세요.'
        : ensured.message,
    }
  }
  await mirrorPrimaryToMember(memberId)
  return { ok: true }
}

const SELECT_COLUMNS =
  'id, member_name, riot_game_name, riot_tagline, status, rejected_reason, requested_at, approved_at, user_id, discord_id'

type ClaimableRow = {
  id: string
  user_id: string | null
  discord_id: string | null
  status: string | null
}

type ClaimLookup =
  | { ok: true; row: ClaimableRow | null }
  | { ok: false; status: number; message: string }

/**
 * 와일드카드 없는 ilike는 대소문자 무시 동등 비교로 동작하지만, 사용자 입력에
 * `%`/`_`/`*`가 섞이면 패턴이 되어 버린다. 그래서 조회 결과를 소문자 정확 일치로
 * 한 번 더 거른다.
 */
async function findClaimableRow(gameName: string, tagline: string): Promise<ClaimLookup> {
  const { data, error } = await supabaseService
    .schema('public')
    .from('members')
    .select('id, user_id, discord_id, status, riot_game_name, riot_tagline')
    .ilike('riot_game_name', gameName)
    .ilike('riot_tagline', tagline)

  if (error) {
    return { ok: false, status: 500, message: error.message }
  }

  const matches = (data ?? []).filter(
    (row) =>
      (row.riot_game_name ?? '').toLowerCase() === gameName.toLowerCase() &&
      (row.riot_tagline ?? '').toLowerCase() === tagline.toLowerCase(),
  )
  if (matches.length === 0) return { ok: true, row: null }

  const claimable = matches.find((row) => !row.user_id)
  if (!claimable) {
    return {
      ok: false,
      status: 409,
      message: '이미 다른 계정에 연결된 라이엇 ID입니다. 관리자에게 문의해주세요.',
    }
  }

  return {
    ok: true,
    row: {
      id: claimable.id,
      user_id: claimable.user_id,
      discord_id: claimable.discord_id,
      status: claimable.status,
    },
  }
}

async function getSessionUser() {
  const supabase = await createRouteClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return null
  return user
}

export async function GET() {
  const user = await getSessionUser()
  if (!user) {
    return NextResponse.json({ ok: false, message: '로그인이 필요합니다.' }, { status: 401 })
  }

  const { data: byUserId, error } = await supabaseService
    .schema('public')
    .from('members')
    .select(SELECT_COLUMNS)
    .eq('user_id', user.id)
    .maybeSingle()

  if (error) {
    return NextResponse.json({ ok: false, message: error.message }, { status: 500 })
  }
  if (byUserId) {
    return NextResponse.json({ ok: true, member: byUserId })
  }

  // user_id 미연결(관리자가 discord_id만 사전 등록한 경우) 대비 fallback
  const discordId = getDiscordId(user)
  if (!discordId) {
    return NextResponse.json({ ok: true, member: null })
  }

  const { data: byDiscord, error: discordError } = await supabaseService
    .schema('public')
    .from('members')
    .select(SELECT_COLUMNS)
    .eq('discord_id', discordId)
    .maybeSingle()

  if (discordError) {
    return NextResponse.json({ ok: false, message: discordError.message }, { status: 500 })
  }
  // 다른 계정이 이미 연결된 행은 계정 탈취 방지를 위해 노출하지 않는다.
  if (!byDiscord || (byDiscord.user_id && byDiscord.user_id !== user.id)) {
    return NextResponse.json({ ok: true, member: null })
  }

  return NextResponse.json({ ok: true, member: byDiscord })
}

const PENDING_COLUMNS = (nowIso: string) => ({
  status: 'pending' as const,
  requested_at: nowIso,
  approved_at: null,
  approved_by: null,
  rejected_reason: null,
})

function revalidateMemberPages() {
  revalidatePath('/lol')
  revalidatePath('/')
  revalidatePath('/profile')
}

/** 스팀 단계가 실패해도 멤버 행이 유효(라이엇 보유)한 경우 — 등록은 유지하고 경고만 덧붙인다. */
function withdrawnResponse() {
  return NextResponse.json(
    { ok: false, message: '디스코드 권한이 없어 탈퇴 처리된 계정이에요. 권한을 다시 받거나 관리자에게 문의해주세요.' },
    { status: 403 },
  )
}

function withSteamWarning(message: string, steamWarning: string | null): string {
  return steamWarning ? `${message} (스팀 연결은 실패했어요: ${steamWarning})` : message
}

function migrationRequiredResponse() {
  return NextResponse.json(
    { ok: false, migration_required: true, message: RIOT_OPTIONAL_MIGRATION_MESSAGE },
    { status: 503 },
  )
}

/**
 * 라이엇 ID 또는 스팀 계정 중 **최소 1개**로 등록/수정한다.
 *
 * 순서 원칙: 실패할 수 있는 외부 검증(라이엇 실존·스팀 정규화/선점/실존)은 **모든 DB 쓰기 전에** 끝낸다.
 * 스팀만으로 신규 가입했는데 스팀 연결이 실패하면 방금 만든 행을 지운다(고아 멤버 방지).
 * 기존 행(본인·discord 사전등록·인계)은 절대 삭제하지 않는다.
 */
export async function POST(req: Request) {
  const user = await getSessionUser()
  if (!user) {
    return NextResponse.json({ ok: false, message: '로그인이 필요합니다.' }, { status: 401 })
  }

  const body = await req.json().catch(() => null)
  const parsed = parseSelfRegistrationInput(body)
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, message: parsed.message }, { status: 400 })
  }
  const { member_name, riot, steam } = parsed.value
  const bindOptions = { bindUserId: user.id }

  // ⚠ body의 id는 절대 신뢰하지 않는다. 대상 행은 오직 세션 user_id로 특정한다.
  const { data: existing, error: findError } = await supabaseService
    .schema('public')
    .from('members')
    .select('id, riot_game_name, riot_tagline, status, steam_id64')
    .eq('user_id', user.id)
    .maybeSingle()

  if (findError) {
    return NextResponse.json({ ok: false, message: findError.message }, { status: 500 })
  }

  const discordId = getDiscordId(user)
  const nowIso = new Date().toISOString()

  const prepareSteam = async (targetId: string | null) => {
    if (!steam) return { ok: true as const, prepared: null }
    return prepareSteamLink(targetId, steam)
  }

  // ── 기존 멤버(본인 행) 수정 ───────────────────────────────────────────
  if (existing) {
    // 다시 신청해서 탈퇴를 되돌리는 경로를 막는다.
    if (existing.status === 'withdrawn') return withdrawnResponse()
    const existingHasRiot = Boolean(existing.riot_game_name)
    if (!riot) {
      // 라이엇을 가진 멤버의 수정 폼은 항상 대표 라이엇 ID를 보낸다(종전 동작 유지).
      if (existingHasRiot) {
        return NextResponse.json(
          { ok: false, message: '라이엇 게임명과 태그라인을 모두 입력해주세요.' },
          { status: 400 },
        )
      }
      if (!steam && !existing.steam_id64) {
        return NextResponse.json({ ok: false, message: RIOT_OR_STEAM_REQUIRED_MESSAGE }, { status: 400 })
      }
    }

    const riotIdChanged = riot ? !isSameRiotId(riot, existing) : false
    if (riot && riotIdChanged && (await isRiotIdNotFound(riot.riot_game_name, riot.riot_tagline))) {
      return riotIdNotFoundResponse()
    }

    const steamPrep = await prepareSteam(existing.id)
    if (!steamPrep.ok) {
      return NextResponse.json({ ok: false, message: steamPrep.message }, { status: steamPrep.status })
    }

    // 스팀만 있던 멤버가 라이엇을 처음 추가하는 것도 "공개 노출값 변경"이라 같은 재승인 정책을 탄다.
    const backToPending =
      existing.status !== 'approved' ||
      (riotIdChanged &&
        REQUIRE_REAPPROVAL_ON_RIOT_ID_CHANGE &&
        // 봇 발급 멤버의 첫 라이엇 등록은 재승인하지 않는다(권한 부여 = 승인).
        !(!existingHasRiot && (await isBotIssuedMember(existing.id))))

    const { error: updateError } = await supabaseService
      .schema('public')
      .from('members')
      .update({
        member_name,
        ...(riot ? { riot_game_name: riot.riot_game_name, riot_tagline: riot.riot_tagline } : {}),
        ...(backToPending ? PENDING_COLUMNS(nowIso) : {}),
      })
      .eq('id', existing.id)
      .eq('user_id', user.id)

    if (updateError) {
      return NextResponse.json({ ok: false, message: updateError.message }, { status: 400 })
    }

    if (riot) {
      const synced = await syncPrimaryAccount(existing.id, riot)
      if (!synced.ok) {
        if (!existingHasRiot) {
          // 라이엇을 처음 추가하다 실패(예: 타인 선점 409)하면 캐시에 검증 안 된 Riot ID 가 남지 않게 되돌린다.
          await supabaseService
            .schema('public')
            .from('members')
            .update({ riot_game_name: null, riot_tagline: null })
            .eq('id', existing.id)
        }
        return NextResponse.json({ ok: false, message: synced.message }, { status: synced.status })
      }
    }

    let steamWarning: string | null = null
    if (steamPrep.prepared) {
      const linked = await applySteamLink(existing.id, steamPrep.prepared, bindOptions)
      if (!linked.ok) steamWarning = linked.message
    }

    revalidateMemberPages()

    return NextResponse.json({
      ok: true,
      status: backToPending ? 'pending' : existing.status,
      message: withSteamWarning(
        backToPending ? '신청이 접수되었습니다. 관리자 승인 후 이용할 수 있어요.' : '정보가 수정되었습니다.',
        steamWarning,
      ),
    })
  }

  // ── 신규 신청 ────────────────────────────────────────────────────────
  if (!riot && !steam) {
    return NextResponse.json({ ok: false, message: RIOT_OR_STEAM_REQUIRED_MESSAGE }, { status: 400 })
  }

  // discord_id가 이미 다른 계정에 연결돼 있으면 중복 등록을 막는다.
  if (discordId) {
    const { data: discordRow } = await supabaseService
      .schema('public')
      .from('members')
      .select('id, user_id, riot_game_name, riot_tagline, status')
      .eq('discord_id', discordId)
      .maybeSingle()

    if (discordRow && discordRow.user_id && discordRow.user_id !== user.id) {
      return NextResponse.json(
        { ok: false, message: '이미 다른 계정에 연결된 Discord 계정입니다. 관리자에게 문의해주세요.' },
        { status: 409 },
      )
    }

    if (discordRow) {
      if (discordRow.status === 'withdrawn') return withdrawnResponse()
      if (
        riot &&
        !isSameRiotId(riot, discordRow) &&
        (await isRiotIdNotFound(riot.riot_game_name, riot.riot_tagline))
      ) {
        return riotIdNotFoundResponse()
      }

      const steamPrep = await prepareSteam(discordRow.id)
      if (!steamPrep.ok) {
        return NextResponse.json({ ok: false, message: steamPrep.message }, { status: steamPrep.status })
      }

      // 관리자가 사전 등록한 기존 행이라 실패해도 삭제할 수 없다 → 스팀을 **먼저** 기록한다.
      // 스팀 기록이 실패하면 행은 손대지 않은 채로 남고, 성공하면 bindUserId 로 user_id 까지 연결된다.
      if (steamPrep.prepared) {
        const linked = await applySteamLink(discordRow.id, steamPrep.prepared, bindOptions)
        if (!linked.ok) {
          return NextResponse.json({ ok: false, message: linked.message }, { status: linked.status })
        }
      }

      const { error: linkError } = await supabaseService
        .schema('public')
        .from('members')
        .update({
          user_id: user.id,
          member_name,
          ...(riot ? { riot_game_name: riot.riot_game_name, riot_tagline: riot.riot_tagline } : {}),
          ...PENDING_COLUMNS(nowIso),
        })
        .eq('id', discordRow.id)

      if (linkError) {
        return NextResponse.json({ ok: false, message: linkError.message }, { status: 400 })
      }

      if (riot) {
        const linkedSync = await syncPrimaryAccount(discordRow.id, riot)
        if (!linkedSync.ok) {
          return NextResponse.json(
            { ok: false, message: linkedSync.message },
            { status: linkedSync.status },
          )
        }
      }

      revalidateMemberPages()
      return NextResponse.json({ ok: true, status: 'pending', message: '신청이 접수되었습니다.' })
    }
  }

  if (riot) {
    // Discord OAuth 전환 이전에 관리자가 만들어 둔 행(discord_id/user_id 모두 null)을
    // 같은 Riot ID로 신청한 본인에게 인계한다. 인계하지 않으면 같은 사람이 두 행으로
    // 쪼개져 기존 랭크·매치 기록이 새 행에 붙지 않는다.
    const takeover = await findClaimableRow(riot.riot_game_name, riot.riot_tagline)
    if (!takeover.ok) {
      return NextResponse.json({ ok: false, message: takeover.message }, { status: takeover.status })
    }

    if (takeover.row) {
      if (takeover.row.discord_id && discordId && takeover.row.discord_id !== discordId) {
        return NextResponse.json(
          { ok: false, message: '이미 다른 Discord 계정에 연결된 라이엇 ID입니다. 관리자에게 문의해주세요.' },
          { status: 409 },
        )
      }

      const steamPrep = await prepareSteam(takeover.row.id)
      if (!steamPrep.ok) {
        return NextResponse.json({ ok: false, message: steamPrep.message }, { status: steamPrep.status })
      }

      // 이미 승인되어 랭킹에 올라와 있던 기존 멤버는 인계 후에도 approved를 유지한다.
      // (Discord 전환 전부터 관리자가 등록해 둔 사람들이므로 재승인을 요구하면
      //  로그인할 때마다 랭킹에서 사라졌다 돌아오는 혼란이 생긴다)
      // 그 외(pending·rejected·신규)는 종전대로 관리자 승인을 거친다.
      const keepApproved = takeover.row.status === 'approved'
      if (takeover.row.status === 'withdrawn') return withdrawnResponse()

      const { data: claimed, error: claimError } = await supabaseService
        .schema('public')
        .from('members')
        .update({
          user_id: user.id,
          discord_id: discordId,
          member_name,
          riot_game_name: riot.riot_game_name,
          riot_tagline: riot.riot_tagline,
          ...(keepApproved ? {} : PENDING_COLUMNS(nowIso)),
        })
        .eq('id', takeover.row.id)
        // .is('user_id', null) 가드로 동시 인계 경합(TOCTOU)을 막는다.
        .is('user_id', null)
        .select('id')

      if (claimError) {
        return NextResponse.json({ ok: false, message: claimError.message }, { status: 400 })
      }
      if (!claimed || claimed.length === 0) {
        return NextResponse.json(
          { ok: false, message: '이미 다른 계정에 연결된 라이엇 ID입니다. 관리자에게 문의해주세요.' },
          { status: 409 },
        )
      }

      const claimedSync = await syncPrimaryAccount(takeover.row.id, riot)
      if (!claimedSync.ok) {
        return NextResponse.json(
          { ok: false, message: claimedSync.message },
          { status: claimedSync.status },
        )
      }

      let steamWarning: string | null = null
      if (steamPrep.prepared) {
        const linked = await applySteamLink(takeover.row.id, steamPrep.prepared, bindOptions)
        if (!linked.ok) steamWarning = linked.message
      }

      revalidateMemberPages()

      return NextResponse.json({
        ok: true,
        status: keepApproved ? 'approved' : 'pending',
        linked: true,
        message: withSteamWarning(
          keepApproved
            ? '기존 멤버 정보에 연결했습니다. 바로 랭킹에 반영돼요.'
            : '기존 멤버 정보에 연결했습니다. 관리자 승인 후 랭킹에 표시돼요.',
          steamWarning,
        ),
      })
    }

    // 인계(takeover) 경로는 이미 DB에 있던 Riot ID 그대로라 확인하지 않는다. 신규 행만 확인.
    if (await isRiotIdNotFound(riot.riot_game_name, riot.riot_tagline)) {
      return riotIdNotFoundResponse()
    }
  }

  // 스팀 검증은 행 생성 **전에** — 잘못된 스팀 입력으로 고아 멤버 행을 만들지 않는다.
  const steamPrep = await prepareSteam(null)
  if (!steamPrep.ok) {
    return NextResponse.json({ ok: false, message: steamPrep.message }, { status: steamPrep.status })
  }

  const { data: created, error: insertError } = await supabaseService
    .schema('public')
    .from('members')
    .insert({
      member_name,
      riot_game_name: riot?.riot_game_name ?? null,
      riot_tagline: riot?.riot_tagline ?? null,
      user_id: user.id,
      discord_id: discordId,
      status: 'pending',
      requested_at: nowIso,
    })
    .select('id')
    .single()

  if (insertError || !created) {
    // 스팀만 가입인데 members.riot_* 가 아직 NOT NULL(20261130 미적용)이면 23502.
    if (isNotNullViolation(insertError)) return migrationRequiredResponse()
    return NextResponse.json(
      { ok: false, message: insertError?.message ?? '신청에 실패했습니다.' },
      { status: 400 },
    )
  }

  const deleteCreated = () =>
    supabaseService.schema('public').from('members').delete().eq('id', created.id)

  if (riot) {
    const createdSync = await syncPrimaryAccount(created.id, riot)
    if (!createdSync.ok) {
      // riot_accounts 생성이 실패하면 members만 남아 계정 없는 멤버가 된다. 보상 삭제.
      await deleteCreated()
      return NextResponse.json(
        { ok: false, message: createdSync.message },
        { status: createdSync.status },
      )
    }
  }

  let steamWarning: string | null = null
  if (steamPrep.prepared) {
    const linked = await applySteamLink(created.id, steamPrep.prepared, bindOptions)
    if (!linked.ok) {
      if (!riot) {
        // 스팀이 유일한 연결 수단인데 실패(선점 경합 23505 등) → 계정 없는 고아 행이 되므로 보상 삭제.
        await deleteCreated()
        return NextResponse.json({ ok: false, message: linked.message }, { status: linked.status })
      }
      steamWarning = linked.message
    }
  }

  revalidateMemberPages()

  return NextResponse.json({
    ok: true,
    status: 'pending',
    message: withSteamWarning('신청이 접수되었습니다. 관리자 승인 후 이용할 수 있어요.', steamWarning),
  })
}
