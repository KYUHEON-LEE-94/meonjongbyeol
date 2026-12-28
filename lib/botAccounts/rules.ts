/** 봇 계정 피드 검증 + 권한 판정. 순수 함수만 둔다(DB·네트워크 없음). */

export type BotAccount = {
  discordId: string
  userName: string | null
  avatarUrl: string | null
  loginId: string
  /** Argon2id. 아직 비밀번호를 받지 않았으면 null */
  passwordHash: string | null
  passwordUpdatedAt: string | null
  /** 서버에 있고 역할이 하나라도 있으면 true. 역할이 없거나 서버를 나가면 false */
  eligible: boolean
  issuedAt: string
}

const SNOWFLAKE_RE = /^\d{15,22}$/
export const LOGIN_ID_MAX = 64
const LOGIN_ID_RE = /^\S+$/
const ARGON2ID_RE = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/

/** 비용이 지나치게 크면 로그인 요청 하나가 서버 메모리·시간을 붙잡으므로 상한을 둔다. */
function isArgon2idHash(value: string): boolean {
  const match = ARGON2ID_RE.exec(value)
  if (!match || value.length > 300) return false
  const [m, t, p] = match.slice(1).map(Number)
  return m >= 8 * p && m <= 262_144 && t >= 1 && t <= 10 && p >= 1 && p <= 16
}

function isDateString(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseAccount(value: unknown): BotAccount | null {
  if (!isRecord(value)) return null
  const { discord_id, display_name, username, avatar_url, login_id, eligible, issued_at } = value
  const passwordHash = value.password_hash ?? null
  const passwordUpdatedAt = value.password_updated_at ?? null
  // discord_id 가 숫자면 JSON 파싱에서 자릿수가 깨진다 → 문자열만 받는다.
  if (typeof discord_id !== 'string' || !SNOWFLAKE_RE.test(discord_id)) return null
  if (typeof login_id !== 'string' || login_id.length > LOGIN_ID_MAX || !LOGIN_ID_RE.test(login_id)) return null
  if (passwordHash !== null && (typeof passwordHash !== 'string' || !isArgon2idHash(passwordHash))) return null
  if (passwordUpdatedAt !== null && !isDateString(passwordUpdatedAt)) return null
  if (typeof eligible !== 'boolean' || !isDateString(issued_at)) return null
  return {
    discordId: discord_id,
    userName: [display_name, username].find((v): v is string => typeof v === 'string' && v.trim() !== '') ?? null,
    avatarUrl: typeof avatar_url === 'string' ? avatar_url : null,
    loginId: login_id,
    passwordHash,
    passwordUpdatedAt: passwordUpdatedAt === null ? null : new Date(passwordUpdatedAt).toISOString(),
    eligible,
    issuedAt: new Date(issued_at).toISOString(),
  }
}

/** 1페이지를 검증한다. 다른 서버의 계정은 버린다. 틀이 잘못되면 전체 거부, 계정 1건이 잘못되면 그 건만 건너뛴다(한 명 때문에 전원 발급이 막히지 않게). */
export function parseBotAccountPage(
  value: unknown,
  guildId: string,
): { accounts: BotAccount[]; invalid: number; nextCursor: string | null } | null {
  if (!isRecord(value) || !Array.isArray(value.items)) return null
  const nextCursor = value.next_cursor ?? null
  if (nextCursor !== null && typeof nextCursor !== 'string') return null
  const accounts: BotAccount[] = []
  let invalid = 0
  for (const row of value.items) {
    if (isRecord(row) && typeof row.guild_id === 'string' && row.guild_id !== guildId) continue
    const parsed = parseAccount(row)
    if (parsed) accounts.push(parsed)
    else invalid += 1
  }
  return { accounts, invalid, nextCursor }
}

export type RoleSnapshot = { inGuild: boolean | null; roleCount: number | null }
export type AccessState = 'present' | 'missing' | 'unknown'

/**
 * 계정이 발급된 사람은 봇의 eligible 이 그대로 기준이다. 발급 전인 사람만 활동 요약의 역할 정보로 판정한다.
 * 확실할 때만 'missing'. 봇이 값을 안 주거나 목록에 없으면 'unknown' 이고 아무도 탈퇴시키지 않는다.
 */
export function resolveAccess(role: RoleSnapshot | null, eligible: boolean | null): AccessState {
  if (eligible !== null) return eligible ? 'present' : 'missing'
  if (role?.inGuild === false) return 'missing'
  if (role?.inGuild === true && role.roleCount === 0) return 'missing'
  if (role?.inGuild === true && role.roleCount !== null) return 'present'
  return 'unknown'
}

export type AccessMember = { id: string; status: string; access: AccessState }
export type AccessRecord = { roleMissingSince: string; withdrawnAt: string | null }
export type AccessPlan = { observe: string[]; clear: string[]; withdraw: string[]; restore: string[]; blocked: boolean }

/**
 * - 승인 멤버만 탈퇴 대상(대기 중인 사람은 아직 권한을 받기 전일 수 있다)
 * - 처음 발견하면 기록만 하고, graceMs 뒤에도 없으면 탈퇴
 * - 한 번에 maxPerRun 명을 넘으면 봇 장애로 보고 아무도 탈퇴시키지 않는다
 */
export function planAccessChanges(
  members: AccessMember[],
  records: Map<string, AccessRecord>,
  options: { now: number; graceMs: number; maxPerRun: number },
): AccessPlan {
  const plan: AccessPlan = { observe: [], clear: [], withdraw: [], restore: [], blocked: false }
  for (const member of members) {
    const record = records.get(member.id)
    if (member.status === 'withdrawn') {
      if (member.access === 'present' && record?.withdrawnAt) plan.restore.push(member.id)
    } else if (member.access === 'present') {
      if (record) plan.clear.push(member.id)
    } else if (member.access === 'missing' && member.status === 'approved') {
      if (!record || record.withdrawnAt) plan.observe.push(member.id)
      else if (options.now - Date.parse(record.roleMissingSince) >= options.graceMs) plan.withdraw.push(member.id)
    }
  }
  if (plan.withdraw.length > options.maxPerRun) plan.blocked = true
  return plan
}
