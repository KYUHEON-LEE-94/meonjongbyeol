export type DiscordActivityPeriod = {
  from: string
  to: string
}

export type ParsedDiscordActivityMember = {
  userId: string
  userName: string | null
  attendanceDays: number
  qualifiedDays: number
  voiceJoins: number
  voiceSeconds: number
  voiceMessages: number
  messages: number
  /** 지금 서버에 있는지(봇 필드 `in_guild`). 봇이 안 주면 null = 판단 불가. */
  inGuild: boolean | null
  /** 가진 역할 수(봇 필드 `role_ids` 길이, @everyone 제외). 역할 ID 원문은 보관하지 않는다. 안 주면 null. */
  roleCount: number | null
}

export type ParsedDiscordActivitySummary = {
  guildId: string
  period: DiscordActivityPeriod
  timezone: string
  members: ParsedDiscordActivityMember[]
  generatedAt: string
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

function formatUtcDate(date: Date): string {
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0'),
  ].join('-')
}

/** KST 오늘을 포함하는 최근 일수의 양끝 날짜를 계산한다. */
export function getKstDateRange(now: Date = new Date(), days = 30): DiscordActivityPeriod {
  if (!Number.isInteger(days) || days < 1) throw new Error('days는 1 이상의 정수여야 합니다.')
  const kstNow = new Date(now.getTime() + KST_OFFSET_MS)
  const toUtc = Date.UTC(kstNow.getUTCFullYear(), kstNow.getUTCMonth(), kstNow.getUTCDate())
  return {
    from: formatUtcDate(new Date(toUtc - (days - 1) * DAY_MS)),
    to: formatUtcDate(new Date(toUtc)),
  }
}

/** KST 기준 오늘 날짜(YYYY-MM-DD). 기간 프리셋의 기준일로 쓴다. */
export function getKstTodayDate(now: Date = new Date()): string {
  return getKstDateRange(now, 1).to
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function isValidActivityDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && formatUtcDate(date) === value
}

/**
 * 외부에서 들어온 from/to 문자열을 검증해 기간으로 만든다.
 * - 형식(YYYY-MM-DD)·실재 날짜·from≤to·최대 폭(기본 366일)을 강제한다.
 * - 하나라도 어긋나면 null(호출부에서 400/기본값 처리).
 */
export function parseActivityPeriod(from: unknown, to: unknown, maxDays = 366): DiscordActivityPeriod | null {
  if (!isValidActivityDate(from) || !isValidActivityDate(to) || from > to) return null
  const spanDays = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1
  if (spanDays < 1 || spanDays > maxDays) return null
  return { from, to }
}

export function formatDiscordVoiceDuration(seconds: number): string {
  const safeSeconds = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  if (safeSeconds < 60) return '0분'

  const totalMinutes = Math.floor(safeSeconds / 60)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours >= 100) return '100시간+'
  if (hours === 0) return `${minutes}분`
  if (minutes === 0) return `${hours}시간`
  return `${hours}시간 ${minutes}분`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value >= 0
}

function parseMember(value: unknown): ParsedDiscordActivityMember | null {
  if (!isRecord(value)) return null
  if (
    !isNonEmptyString(value.user_id) ||
    (value.user_name !== undefined && value.user_name !== null && typeof value.user_name !== 'string') ||
    !isNonNegativeInteger(value.attendance_days) ||
    !isNonNegativeInteger(value.qualified_days) ||
    !isNonNegativeInteger(value.voice_joins) ||
    !isNonNegativeInteger(value.voice_seconds) ||
    !isNonNegativeInteger(value.voice_messages) ||
    !isNonNegativeInteger(value.messages)
  ) return null

  return {
    userId: value.user_id,
    userName: typeof value.user_name === 'string' ? value.user_name : null,
    attendanceDays: value.attendance_days,
    qualifiedDays: value.qualified_days,
    voiceJoins: value.voice_joins,
    voiceSeconds: value.voice_seconds,
    voiceMessages: value.voice_messages,
    messages: value.messages,
    inGuild: typeof value.in_guild === 'boolean' ? value.in_guild : null,
    // in_guild 를 모르면 role_ids 가 빈 배열이어도 '역할 없음'으로 단정하지 않는다.
    roleCount: typeof value.in_guild === 'boolean' && Array.isArray(value.role_ids) ? value.role_ids.filter((id) => typeof id === 'string' && id.length > 0).length : null,
  }
}

/** 외부 API 응답을 신뢰 경계에서 검증한다. 일부 행만 잘못돼도 전체 응답을 거부한다. */
export function parseDiscordActivitySummary(value: unknown): ParsedDiscordActivitySummary | null {
  if (!isRecord(value) || !isRecord(value.period) || !Array.isArray(value.members)) return null
  if (
    !isNonEmptyString(value.guild_id) ||
    !isNonEmptyString(value.period.from) ||
    !isNonEmptyString(value.period.to) ||
    !isNonEmptyString(value.timezone) ||
    !isNonEmptyString(value.generated_at)
  ) return null

  const members: ParsedDiscordActivityMember[] = []
  for (const member of value.members) {
    const parsed = parseMember(member)
    if (!parsed) return null
    members.push(parsed)
  }

  return {
    guildId: value.guild_id,
    period: { from: value.period.from, to: value.period.to },
    timezone: value.timezone,
    members,
    generatedAt: value.generated_at,
  }
}

// ─── 멤버 1명 기간 상세 (GET /api/v1/guilds/{guild_id}/members/{user_id}) ─────────

/**
 * 음성 상태 분해(초). 봇이 아직 제공하지 않으면 각 값이 null 이다.
 * - mutedSeconds: 본인이 마이크를 끈 시간(봇 필드 `user_voice_mute`, 구 이름 `muted_seconds`)
 * - serverMutedSeconds: 방장(관리자)이 시킨 서버 뮤트 시간(봇 필드 `oper_voice_mute`)
 */
export type DiscordVoiceStates = {
  mutedSeconds: number | null
  serverMutedSeconds: number | null
  deafenedSeconds: number | null
  afkSeconds: number | null
  streamingSeconds: number | null
}

export type ParsedDiscordDailyActivity = DiscordVoiceStates & {
  date: string
  voiceJoins: number
  voiceSeconds: number
  voiceMessages: number
  messages: number
  attended: boolean
  qualified: boolean
}

export type ParsedDiscordMemberDetail = DiscordVoiceStates & {
  userId: string
  attendanceDays: number
  qualifiedDays: number
  voiceJoins: number
  voiceSeconds: number
  voiceMessages: number
  messages: number
  daily: ParsedDiscordDailyActivity[]
}

const SNOWFLAKE_RE = /^\d{1,25}$/

/** Discord snowflake(숫자 문자열)만 허용한다. 외부 URL 경로에 그대로 들어가므로 엄격히 검증한다. */
export function isDiscordSnowflake(value: unknown): value is string {
  return typeof value === 'string' && SNOWFLAKE_RE.test(value)
}

/** 선택 필드: 없거나 null 이거나 형식이 틀리면 null(전체 응답을 거부하지 않는다). */
function optionalSeconds(value: unknown): number | null {
  return isNonNegativeInteger(value) ? value : null
}

function parseVoiceStates(value: Record<string, unknown>): DiscordVoiceStates {
  return {
    mutedSeconds: optionalSeconds(value.user_voice_mute ?? value.muted_seconds),
    serverMutedSeconds: optionalSeconds(value.oper_voice_mute ?? value.server_muted_seconds),
    deafenedSeconds: optionalSeconds(value.deafened_seconds),
    afkSeconds: optionalSeconds(value.afk_seconds),
    streamingSeconds: optionalSeconds(value.streaming_seconds),
  }
}

/** 상태 중 하나라도 값이 있으면 true — 봇이 상태 필드를 제공하는지 판별한다. */
export function hasAnyVoiceState(states: DiscordVoiceStates): boolean {
  return (
    states.mutedSeconds !== null ||
    states.serverMutedSeconds !== null ||
    states.deafenedSeconds !== null ||
    states.afkSeconds !== null ||
    states.streamingSeconds !== null
  )
}

function parseDaily(value: unknown): ParsedDiscordDailyActivity | null {
  if (!isRecord(value)) return null
  if (
    !isValidActivityDate(value.date) ||
    !isNonNegativeInteger(value.voice_joins) ||
    !isNonNegativeInteger(value.voice_seconds) ||
    !isNonNegativeInteger(value.voice_messages) ||
    !isNonNegativeInteger(value.messages) ||
    typeof value.attended !== 'boolean' ||
    typeof value.qualified !== 'boolean'
  ) return null
  return {
    date: value.date,
    voiceJoins: value.voice_joins,
    voiceSeconds: value.voice_seconds,
    voiceMessages: value.voice_messages,
    messages: value.messages,
    attended: value.attended,
    qualified: value.qualified,
    ...parseVoiceStates(value),
  }
}

/** 멤버 상세 응답 검증. 필수 필드·daily 행이 하나라도 틀리면 전체 거부, 상태 필드만 개별 null. */
/** daily 는 배열(`[{date,...}]`)이 표준이고, 날짜 키 객체(`{"2026-12-07": {...}}`)도 배열로 바꿔 받는다. */
function normalizeDaily(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value
  if (!isRecord(value)) return null
  return Object.entries(value).map(([date, day]) => (isRecord(day) ? { date, ...day } : day))
}

export function parseDiscordMemberDetail(value: unknown): ParsedDiscordMemberDetail | null {
  if (!isRecord(value)) return null
  const rawDaily = normalizeDaily(value.daily)
  if (!rawDaily) return null
  if (
    !isNonEmptyString(value.user_id) ||
    !isNonNegativeInteger(value.attendance_days) ||
    !isNonNegativeInteger(value.qualified_days) ||
    !isNonNegativeInteger(value.voice_joins) ||
    !isNonNegativeInteger(value.voice_seconds) ||
    !isNonNegativeInteger(value.voice_messages) ||
    !isNonNegativeInteger(value.messages)
  ) return null

  const daily: ParsedDiscordDailyActivity[] = []
  for (const day of rawDaily) {
    const parsed = parseDaily(day)
    if (!parsed) return null
    daily.push(parsed)
  }

  return {
    userId: value.user_id,
    attendanceDays: value.attendance_days,
    qualifiedDays: value.qualified_days,
    voiceJoins: value.voice_joins,
    voiceSeconds: value.voice_seconds,
    voiceMessages: value.voice_messages,
    messages: value.messages,
    daily,
    ...parseVoiceStates(value),
  }
}

// ─── 기간 계산 (KST 날짜 문자열 기반 — 브라우저 로컬 타임존을 쓰지 않는다) ─────────

function shiftDate(date: string, deltaDays: number): string {
  return formatUtcDate(new Date(Date.parse(`${date}T00:00:00Z`) + deltaDays * DAY_MS))
}

/** 기간의 일수(양끝 포함). */
export function countActivityDays(period: DiscordActivityPeriod): number {
  return Math.round((Date.parse(`${period.to}T00:00:00Z`) - Date.parse(`${period.from}T00:00:00Z`)) / DAY_MS) + 1
}

/** 기간 내 모든 날짜(오름차순). 최대 366개. */
export function listActivityDates(period: DiscordActivityPeriod): string[] {
  const days = Math.min(366, Math.max(0, countActivityDays(period)))
  return Array.from({ length: days }, (_, index) => shiftDate(period.from, index))
}

/** today(YYYY-MM-DD, KST)를 끝으로 하는 최근 N일. */
export function getRecentDaysRange(today: string, days: number): DiscordActivityPeriod {
  return { from: shiftDate(today, -(days - 1)), to: today }
}

/**
 * 달력 월 기간. 진행 중인 달은 today 까지, 미래 달은 null.
 * month 는 1~12.
 */
export function getKstMonthRange(year: number, month: number, today: string): DiscordActivityPeriod | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return null
  const from = `${year}-${String(month).padStart(2, '0')}-01`
  if (from > today) return null
  const lastDay = formatUtcDate(new Date(Date.UTC(year, month, 0)))
  return { from, to: lastDay > today ? today : lastDay }
}

export type ActivityMonth = { year: number; month: number; key: string; label: string }

/** today 가 속한 달부터 과거로 n개월(최신 먼저). key = 'YYYY-MM'. */
export function getKstRecentMonths(n: number, today: string): ActivityMonth[] {
  let year = Number(today.slice(0, 4))
  let month = Number(today.slice(5, 7))
  const months: ActivityMonth[] = []
  for (let i = 0; i < n; i += 1) {
    months.push({ year, month, key: `${year}-${String(month).padStart(2, '0')}`, label: `${year}년 ${month}월` })
    month -= 1
    if (month === 0) { month = 12; year -= 1 }
  }
  return months
}

/** 'YYYY-MM-DD' → 'MM/DD' */
export function formatActivityShortDate(date: string): string {
  return `${date.slice(5, 7)}/${date.slice(8, 10)}`
}

// ─── 기간 선택(피커) 상태 → 기간·라벨 ─────────────────────────────────────────

export type ActivityPeriodPreset = 'recent7' | 'recent30' | 'thisMonth' | 'lastMonth' | 'month' | 'range'

export const ACTIVITY_PRESET_LABELS: Record<ActivityPeriodPreset, string> = {
  recent7: '최근 7일',
  recent30: '최근 30일',
  thisMonth: '이번 달',
  lastMonth: '지난달',
  month: '월 선택',
  range: '기간 지정',
}

export type ActivityPeriodSelection = {
  preset: ActivityPeriodPreset
  /** preset='month' 일 때 'YYYY-MM' */
  monthKey: string
  /** preset='range' 일 때 */
  rangeFrom: string
  rangeTo: string
}

export type ResolvedActivityPeriod =
  | { ok: true; period: DiscordActivityPeriod; label: string; days: number }
  | { ok: false; error: string }

export function createActivityPeriodSelection(preset: ActivityPeriodPreset, today: string): ActivityPeriodSelection {
  const recent = getRecentDaysRange(today, 7)
  return { preset, monthKey: today.slice(0, 7), rangeFrom: recent.from, rangeTo: recent.to }
}

function monthOf(date: string): { year: number; month: number } {
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) }
}

function withRange(title: string, period: DiscordActivityPeriod): string {
  const range = period.from === period.to
    ? formatActivityShortDate(period.from)
    : `${formatActivityShortDate(period.from)}–${formatActivityShortDate(period.to)}`
  return `${title} (${range})`
}

/**
 * 피커 상태를 실제 기간으로 환산한다(today = KST 오늘 YYYY-MM-DD).
 * 기간 지정은 parseActivityPeriod 규칙(형식·from≤to·최대 366일)을 그대로 따른다.
 */
export function resolveActivityPeriodSelection(selection: ActivityPeriodSelection, today: string): ResolvedActivityPeriod {
  const done = (title: string, period: DiscordActivityPeriod): ResolvedActivityPeriod => ({
    ok: true,
    period,
    label: withRange(title, period),
    days: countActivityDays(period),
  })

  switch (selection.preset) {
    case 'recent7':
      return done('최근 7일', getRecentDaysRange(today, 7))
    case 'recent30':
      return done('최근 30일', getRecentDaysRange(today, 30))
    case 'thisMonth': {
      const { year, month } = monthOf(today)
      const period = getKstMonthRange(year, month, today)
      return period ? done(`${year}년 ${month}월`, period) : { ok: false, error: '기간을 계산하지 못했습니다.' }
    }
    case 'lastMonth': {
      const { year, month } = monthOf(today)
      const prevYear = month === 1 ? year - 1 : year
      const prevMonth = month === 1 ? 12 : month - 1
      const period = getKstMonthRange(prevYear, prevMonth, today)
      return period ? done(`${prevYear}년 ${prevMonth}월`, period) : { ok: false, error: '기간을 계산하지 못했습니다.' }
    }
    case 'month': {
      if (!/^\d{4}-\d{2}$/.test(selection.monthKey)) return { ok: false, error: '월을 선택해 주세요.' }
      const { year, month } = monthOf(`${selection.monthKey}-01`)
      const period = getKstMonthRange(year, month, today)
      return period ? done(`${year}년 ${month}월`, period) : { ok: false, error: '아직 오지 않은 달입니다.' }
    }
    case 'range': {
      if (!isValidActivityDate(selection.rangeFrom) || !isValidActivityDate(selection.rangeTo)) {
        return { ok: false, error: '날짜를 올바르게 입력해 주세요.' }
      }
      if (selection.rangeFrom > selection.rangeTo) return { ok: false, error: '시작일이 종료일보다 늦습니다.' }
      if (selection.rangeTo > today) return { ok: false, error: '종료일은 오늘 이후일 수 없습니다.' }
      const period = parseActivityPeriod(selection.rangeFrom, selection.rangeTo)
      return period ? done('기간 지정', period) : { ok: false, error: '기간은 최대 366일까지 선택할 수 있습니다.' }
    }
  }
}
