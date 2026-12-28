/** 봇 계정 피드 검증 + 권한 판정. 순수 함수만 둔다(DB·네트워크 없음). */

export type BotAccount = {
  discordId: string
  userName: string | null
  avatarUrl: string | null
  loginId: string
  passwordHash: string
  status: 'active' | 'revoked'
  issuedAt: string
}

const SNOWFLAKE_RE = /^\d{15,22}$/
const LOGIN_ID_RE = /^[A-Za-z0-9._-]{3,40}$/
/** 비용 10~14 만 받는다. 너무 낮으면 약하고, 너무 높으면 로그인 요청이 서버를 붙잡는다. */
const BCRYPT_RE = /^\$2[aby]\$1[0-4]\$[./A-Za-z0-9]{53}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseAccount(value: unknown): BotAccount | null {
  if (!isRecord(value)) return null
  const { user_id, user_name, avatar_url, login_id, password_hash, status, issued_at } = value
  // user_id 가 숫자면 JSON 파싱에서 자릿수가 깨진다 → 문자열만 받는다.
  if (typeof user_id !== 'string' || !SNOWFLAKE_RE.test(user_id)) return null
  if (typeof login_id !== 'string' || !LOGIN_ID_RE.test(login_id)) return null
  if (typeof password_hash !== 'string' || !BCRYPT_RE.test(password_hash)) return null
  if (status !== 'active' && status !== 'revoked') return null
  if (typeof issued_at !== 'string' || Number.isNaN(Date.parse(issued_at))) return null
  return {
    discordId: user_id,
    userName: typeof user_name === 'string' ? user_name : null,
    avatarUrl: typeof avatar_url === 'string' ? avatar_url : null,
    loginId: login_id,
    passwordHash: password_hash,
    status,
    issuedAt: new Date(issued_at).toISOString(),
  }
}

/** 틀이 잘못되면 전체 거부, 계정 1건이 잘못되면 그 건만 건너뛴다(한 명 때문에 전원 발급이 막히지 않게). */
export function parseBotAccountFeed(value: unknown, guildId: string): { accounts: BotAccount[]; invalid: number } | null {
  if (!isRecord(value) || value.guild_id !== guildId || !Array.isArray(value.accounts)) return null
  const accounts: BotAccount[] = []
  let invalid = 0
  for (const row of value.accounts) {
    const parsed = parseAccount(row)
    if (parsed) accounts.push(parsed)
    else invalid += 1
  }
  return { accounts, invalid }
}

export type RoleSnapshot = { inGuild: boolean | null; roleCount: number | null }
export type AccessState = 'present' | 'missing' | 'unknown'

/** 확실할 때만 'missing'. 봇이 값을 안 주거나 목록에 없으면 'unknown' 이고 아무도 탈퇴시키지 않는다. */
export function resolveAccess(role: RoleSnapshot | null, feedStatus: BotAccount['status'] | null): AccessState {
  if (feedStatus === 'revoked') return 'missing'
  if (role?.inGuild === false) return 'missing'
  if (role?.inGuild === true && role.roleCount === 0) return 'missing'
  if (role?.inGuild === true && role.roleCount !== null) return 'present'
  return feedStatus === 'active' ? 'present' : 'unknown'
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
