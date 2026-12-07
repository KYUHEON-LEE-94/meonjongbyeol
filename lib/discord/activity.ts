import 'server-only'

import {
  getKstDateRange,
  isDiscordSnowflake,
  parseDiscordActivitySummary,
  parseDiscordMemberDetail,
  type DiscordActivityPeriod,
  type ParsedDiscordActivitySummary,
  type ParsedDiscordMemberDetail,
} from './activityHelpers'

const DEFAULT_API_BASE_URL = 'https://tactician-discord-bot-mwonjonggem.up.railway.app'
const REQUEST_TIMEOUT_MS = 5_000
const CACHE_SECONDS = 300

export type DiscordGuildActivityResult =
  | ({ status: 'ready' } & ParsedDiscordActivitySummary)
  | { status: 'unconfigured' | 'unavailable'; period: DiscordActivityPeriod }

/** 지정한 KST 기간의 길드 활동 요약을 조회한다. 실패/미설정은 status 로 안전하게 degrade 한다. */
export async function fetchDiscordGuildActivityForPeriod(period: DiscordActivityPeriod): Promise<DiscordGuildActivityResult> {
  const apiKey = process.env.DISCORD_ACTIVITY_API_KEY?.trim()
  const guildId = process.env.DISCORD_ACTIVITY_GUILD_ID?.trim()
  const baseUrl = process.env.DISCORD_ACTIVITY_API_BASE_URL?.trim() || DEFAULT_API_BASE_URL

  if (!apiKey || !guildId) return { status: 'unconfigured', period }

  let url: URL
  try {
    url = new URL(`/api/v1/guilds/${encodeURIComponent(guildId)}/members/summary`, baseUrl)
  } catch {
    console.warn('Discord activity API is unavailable: invalid base URL')
    return { status: 'unavailable', period }
  }
  url.searchParams.set('from', period.from)
  url.searchParams.set('to', period.to)
  url.searchParams.set('min_voice_seconds', '0')

  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      next: { revalidate: CACHE_SECONDS },
    })
    if (!response.ok) {
      console.warn(`Discord activity API is unavailable: HTTP ${response.status}`)
      return { status: 'unavailable', period }
    }

    const body: unknown = await response.json()
    const parsed = parseDiscordActivitySummary(body)
    if (!parsed || parsed.guildId !== guildId) {
      console.warn('Discord activity API is unavailable: invalid response schema')
      return { status: 'unavailable', period }
    }
    return { status: 'ready', ...parsed }
  } catch {
    console.warn('Discord activity API is unavailable: request failed')
    return { status: 'unavailable', period }
  }
}

/** 최근 30일 활동 요약(기본 뷰). */
export function fetchDiscordGuildActivity(now: Date = new Date()): Promise<DiscordGuildActivityResult> {
  return fetchDiscordGuildActivityForPeriod(getKstDateRange(now, 30))
}

export type DiscordMemberDetailResult =
  | { status: 'ready'; period: DiscordActivityPeriod; detail: ParsedDiscordMemberDetail }
  | { status: 'unconfigured' | 'unavailable'; period: DiscordActivityPeriod }

/**
 * 멤버 1명의 기간 상세(일별 + 선택 음성 상태 필드)를 조회한다.
 * - summary 와 같은 타임아웃·fetch cache·degrade 규칙. userId(=discord_id)는 서버에서만 다루고 로그에 남기지 않는다.
 */
export async function fetchDiscordMemberDetail(userId: string, period: DiscordActivityPeriod): Promise<DiscordMemberDetailResult> {
  const apiKey = process.env.DISCORD_ACTIVITY_API_KEY?.trim()
  const guildId = process.env.DISCORD_ACTIVITY_GUILD_ID?.trim()
  const baseUrl = process.env.DISCORD_ACTIVITY_API_BASE_URL?.trim() || DEFAULT_API_BASE_URL

  if (!apiKey || !guildId) return { status: 'unconfigured', period }
  if (!isDiscordSnowflake(userId)) return { status: 'unavailable', period }

  let url: URL
  try {
    url = new URL(`/api/v1/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(userId)}`, baseUrl)
  } catch {
    console.warn('Discord member detail API is unavailable: invalid base URL')
    return { status: 'unavailable', period }
  }
  url.searchParams.set('from', period.from)
  url.searchParams.set('to', period.to)
  url.searchParams.set('min_voice_seconds', '0')

  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      next: { revalidate: CACHE_SECONDS },
    })
    if (!response.ok) {
      console.warn(`Discord member detail API is unavailable: HTTP ${response.status}`)
      return { status: 'unavailable', period }
    }

    const body: unknown = await response.json()
    const parsed = parseDiscordMemberDetail(body)
    if (!parsed || parsed.userId !== userId) {
      console.warn('Discord member detail API is unavailable: invalid response schema')
      return { status: 'unavailable', period }
    }
    return { status: 'ready', period, detail: parsed }
  } catch {
    console.warn('Discord member detail API is unavailable: request failed')
    return { status: 'unavailable', period }
  }
}
