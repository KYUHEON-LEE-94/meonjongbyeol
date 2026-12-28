import 'server-only'
import { parseBotAccountFeed, type BotAccount } from './rules'

const DEFAULT_API_BASE_URL = 'https://tactician-discord-bot-mwonjonggem.up.railway.app'

export type BotFeedResult =
  | { status: 'ready'; accounts: BotAccount[]; invalid: number }
  | { status: 'unconfigured' | 'unavailable' }

/**
 * 봇 발급 계정 전체 목록. ⚠ API 형식은 초안이다 — 봇 개발자가 확정하면 rules.ts 의 파서를 맞춘다.
 * 응답에 비밀번호 해시가 있으므로 캐시하지 않고, 본문을 로그에 남기지 않는다.
 */
export async function fetchBotAccounts(): Promise<BotFeedResult> {
  const apiKey = process.env.DISCORD_ACTIVITY_API_KEY?.trim()
  const guildId = process.env.DISCORD_ACTIVITY_GUILD_ID?.trim()
  const baseUrl = process.env.DISCORD_ACTIVITY_API_BASE_URL?.trim() || DEFAULT_API_BASE_URL
  if (!apiKey || !guildId) return { status: 'unconfigured' }

  try {
    const response = await fetch(new URL(`/api/v1/guilds/${encodeURIComponent(guildId)}/accounts`, baseUrl), {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(8_000),
      cache: 'no-store',
    })
    if (!response.ok) {
      console.warn(`[bot-accounts] 계정 API 조회 실패: HTTP ${response.status}`)
      return { status: 'unavailable' }
    }
    const parsed = parseBotAccountFeed(await response.json(), guildId)
    if (!parsed) {
      console.warn('[bot-accounts] 계정 API 응답 형식이 올바르지 않음')
      return { status: 'unavailable' }
    }
    return { status: 'ready', ...parsed }
  } catch {
    console.warn('[bot-accounts] 계정 API 요청 실패')
    return { status: 'unavailable' }
  }
}
