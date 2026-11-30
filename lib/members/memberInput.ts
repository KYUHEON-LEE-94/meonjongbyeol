export const MEMBER_NAME_MAX = 25
export const RIOT_GAME_NAME_MAX = 30
export const RIOT_TAGLINE_MAX = 10
export const REJECTED_REASON_MAX = 200

/** 멤버당 등록 가능한 라이엇 계정 수. DB의 account_no CHECK(1~3)와 반드시 같아야 한다. */
export const MAX_RIOT_ACCOUNTS = 3

export type RiotIdInput = {
  riot_game_name: string
  riot_tagline: string
}

export type MemberInput = RiotIdInput & {
  member_name: string
}

type ParseResult =
  | { ok: true; value: MemberInput }
  | { ok: false; message: string }

type RiotIdParseResult =
  | { ok: true; value: RiotIdInput }
  | { ok: false; message: string }

/**
 * 태그라인에 문자 종류 제한을 두지 않는다. 길이만 본다.
 * 실데이터가 Riot 문서보다 관대하다 — 한글(`딸 깍#쉽다쉬워`)과 공백(`뭘 봐#2 C`)이 모두 존재한다.
 * `^[A-Za-z0-9]{2,10}$` 로 막으면 정상 계정이 등록 불가가 되고,
 * riot_accounts 의 DB CHECK 와도 어긋나 백필이 23514 로 실패한다.
 * riot_accounts.riot_tagline CHECK 와 항상 같은 규칙을 유지할 것.
 */
function taglineError(riot_tagline: string): string | null {
  if (riot_tagline.length > RIOT_TAGLINE_MAX) {
    return `태그라인은 ${RIOT_TAGLINE_MAX}자 이하여야 합니다.`
  }
  return null
}

/**
 * 라이엇 ID(게임명+태그라인)만 받는 파서. riot_accounts 라우트 전용.
 * member_name 은 사람 축(members)이라 계정 추가/수정으로는 바뀌지 않는다.
 */
export function parseRiotAccountInput(body: unknown): RiotIdParseResult {
  const source = (body ?? {}) as Record<string, unknown>
  const asString = (v: unknown) => (typeof v === 'string' ? v : '')

  const riot_game_name = asString(source.riot_game_name).trim()
  const riot_tagline = asString(source.riot_tagline).trim().replace(/^#/, '')

  if (!riot_game_name || !riot_tagline) {
    return { ok: false, message: '라이엇 게임명과 태그라인을 모두 입력해주세요.' }
  }
  if (riot_game_name.length > RIOT_GAME_NAME_MAX) {
    return { ok: false, message: `라이엇 게임명은 ${RIOT_GAME_NAME_MAX}자 이하여야 합니다.` }
  }
  const taglineMessage = taglineError(riot_tagline)
  if (taglineMessage) {
    return { ok: false, message: taglineMessage }
  }

  return { ok: true, value: { riot_game_name, riot_tagline } }
}

/**
 * 자가 등록/관리자 등록 공용 입력 파서.
 * 화이트리스트 3개 컬럼만 뽑아내므로 status·approved_by 등 권한 컬럼이
 * 페이로드에 섞여 들어와도 이 함수를 통과한 값에는 절대 포함되지 않는다.
 */
export function parseMemberInput(body: unknown): ParseResult {
  const source = (body ?? {}) as Record<string, unknown>

  // 문자열이 아닌 값(객체·배열·숫자)이 String()으로 조용히 강제 변환되어
  // "[object Object]" 같은 값이 통과하지 않도록 타입 자체를 거른다.
  const asString = (v: unknown) => (typeof v === 'string' ? v : '')

  const member_name = asString(source.member_name).trim()
  const riot_game_name = asString(source.riot_game_name).trim()
  const riot_tagline = asString(source.riot_tagline).trim().replace(/^#/, '')

  if (!member_name || !riot_game_name || !riot_tagline) {
    return { ok: false, message: '단톡방 아이디, 라이엇 게임명, 태그라인을 모두 입력해주세요.' }
  }
  if (member_name.length > MEMBER_NAME_MAX) {
    return { ok: false, message: `단톡방 아이디는 ${MEMBER_NAME_MAX}자 이하여야 합니다.` }
  }
  if (riot_game_name.length > RIOT_GAME_NAME_MAX) {
    return { ok: false, message: `라이엇 게임명은 ${RIOT_GAME_NAME_MAX}자 이하여야 합니다.` }
  }
  const taglineMessage = taglineError(riot_tagline)
  if (taglineMessage) {
    return { ok: false, message: taglineMessage }
  }

  return { ok: true, value: { member_name, riot_game_name, riot_tagline } }
}

export const RIOT_OR_STEAM_REQUIRED_MESSAGE = '라이엇 ID 또는 스팀 계정 중 하나는 입력해 주세요.'

/** 스팀 입력 원문 상한. lib/steam/resolveSteamId.ts 의 STEAM_INPUT_MAX 와 같은 값(그쪽은 server-only). */
export const STEAM_INPUT_RAW_MAX = 200

export type SelfRegistrationInput = {
  member_name: string
  /** 게임명·태그라인 둘 다 비면 null. 한쪽만 있으면 파서가 400 으로 거절한다. */
  riot: RiotIdInput | null
  /** 스팀 입력 원문(SteamID64·프로필 URL·커스텀 URL·친구 코드). 정규화는 resolveSteamId 가 한다. */
  steam: string | null
}

/**
 * 사용자 자가 등록(POST /api/me/member) 전용 파서.
 * 라이엇·스팀은 각각 선택이다. "둘 중 하나는 필수" 판정은 라우트가 한다
 * (기존 멤버의 닉네임만 수정하는 경우처럼 둘 다 비어도 되는 맥락이 있기 때문).
 * 화이트리스트 키(member_name/riot_game_name/riot_tagline/steam)만 읽는다.
 */
export function parseSelfRegistrationInput(
  body: unknown,
): { ok: true; value: SelfRegistrationInput } | { ok: false; message: string } {
  const source = (body ?? {}) as Record<string, unknown>
  const asString = (v: unknown) => (typeof v === 'string' ? v : '')

  const member_name = asString(source.member_name).trim()
  const riot_game_name = asString(source.riot_game_name).trim()
  const riot_tagline = asString(source.riot_tagline).trim().replace(/^#/, '')
  const steamRaw = asString(source.steam).trim()

  if (!member_name) {
    return { ok: false, message: '단톡방 아이디를 입력해주세요.' }
  }
  if (member_name.length > MEMBER_NAME_MAX) {
    return { ok: false, message: `단톡방 아이디는 ${MEMBER_NAME_MAX}자 이하여야 합니다.` }
  }

  let riot: RiotIdInput | null = null
  if (riot_game_name || riot_tagline) {
    const parsedRiot = parseRiotAccountInput({ riot_game_name, riot_tagline })
    if (!parsedRiot.ok) return parsedRiot
    riot = parsedRiot.value
  }

  if (steamRaw.length > STEAM_INPUT_RAW_MAX) {
    return { ok: false, message: `스팀 입력은 ${STEAM_INPUT_RAW_MAX}자 이하여야 합니다.` }
  }

  return { ok: true, value: { member_name, riot, steam: steamRaw || null } }
}

/** b 는 null 허용 — 스팀만으로 가입한 멤버는 members.riot_* 가 null 이다(null 이면 항상 "다름"). */
export function isSameRiotId(
  a: RiotIdInput,
  b: { riot_game_name: string | null; riot_tagline: string | null },
) {
  return (
    a.riot_game_name.toLowerCase() === (b.riot_game_name ?? '').toLowerCase() &&
    a.riot_tagline.toLowerCase() === (b.riot_tagline ?? '').toLowerCase()
  )
}
