import 'server-only'

import { fetchDiscordMemberActivity } from './memberActivity'
import type { DiscordActivityPeriod } from './activityHelpers'
import type { DiscordActivityOverview } from '@/types/discordActivity'

/**
 * 공개 Discord 활동 집계(승인 멤버만, discord_id 미포함). /discord ISR 초기값과 /api/discord/activity 공용.
 * ⚠ 세션을 읽지 않는다 — ISR 페이지에서도 호출된다.
 */
export async function loadPublicDiscordOverview(period: DiscordActivityPeriod): Promise<DiscordActivityOverview> {
  try {
    const result = await fetchDiscordMemberActivity(period, { includeUnlinked: false })
    return {
      status: result.status,
      from: result.period.from,
      to: result.period.to,
      generatedAt: null,
      members: result.rows
        .filter((row): row is typeof row & { memberId: string } => row.memberId !== null)
        .map((row) => ({
          memberId: row.memberId,
          memberName: row.displayName,
          avatarUrl: row.avatarUrl,
          hasActivityData: true,
          attendanceDays: row.attendanceDays,
          voiceSeconds: row.voiceSeconds,
          voiceJoins: row.voiceJoins,
          voiceMessages: row.voiceMessages,
          messages: row.messages,
        })),
    }
  } catch (e) {
    console.warn('[discord] 활동 조회 실패', e instanceof Error ? e.message : '오류 발생')
    return { status: 'unavailable', from: period.from, to: period.to, generatedAt: null, members: [] }
  }
}
