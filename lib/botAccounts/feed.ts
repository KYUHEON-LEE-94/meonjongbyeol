import 'server-only'
import { parseBotAccountPage, type BotAccount } from './rules'

const DEFAULT_API_BASE_URL = 'https://tactician-discord-bot-mwonjonggem.up.railway.app'
const PAGE_SIZE = 100
/** next_cursor 가 끝나지 않는 오류에서 무한 반복하지 않게 한다. */
const MAX_PAGES = 20

export type BotFeedResult =
  | { status: 'ready'; accounts: BotAccount[]; invalid: number }
  | { status: 'unconfigured' | 'unavailable' }

/**
 * 봇이 발급한 사이트 계정 전체(GET /api/v1/site-accounts). 활동 API 와 **별도 키**를 쓴다.
 * 한 페이지라도 실패하면 전체를 버린다 — 일부만 반영하면 권한 판정이 어긋난다.
 * 응답에 비밀번호 해시가 있으므로 캐시하지 않고, 본문을 로그에 남기지 않는다.
 */
export async function fetchBotAccounts(): Promise<BotFeedResult> {
  const apiKey = process.env.SITE_ACCOUNT_SYNC_KEY?.trim()
  const guildId = process.env.DISCORD_ACTIVITY_GUILD_ID?.trim()
  const baseUrl = process.env.DISCORD_ACTIVITY_API_BASE_URL?.trim() || DEFAULT_API_BASE_URL
  if (!apiKey || !guildId) return { status: 'unconfigured' }

  const accounts: BotAccount[] = []
  let invalid = 0
  let cursor: string | null = null
  try {
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const url = new URL('/api/v1/site-accounts', baseUrl)
      url.searchParams.set('limit', String(PAGE_SIZE))
      if (cursor) url.searchParams.set('cursor', cursor)
      const response: Response = await fetch(url, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(8_000),
        cache: 'no-store',
      })
      if (!response.ok) {
        console.warn(`[bot-accounts] 계정 API 조회 실패: HTTP ${response.status}`)
        return { status: 'unavailable' }
      }
      const parsed = parseBotAccountPage(await response.json(), guildId)
      if (!parsed) {
        console.warn('[bot-accounts] 계정 API 응답 형식이 올바르지 않음')
        return { status: 'unavailable' }
      }
      accounts.push(...parsed.accounts)
      invalid += parsed.invalid
      cursor = parsed.nextCursor
      if (!cursor) return { status: 'ready', accounts, invalid }
    }
    console.warn('[bot-accounts] 계정 API 페이지가 끝나지 않음')
    return { status: 'unavailable' }
  } catch {
    console.warn('[bot-accounts] 계정 API 요청 실패')
    return { status: 'unavailable' }
  }
}
