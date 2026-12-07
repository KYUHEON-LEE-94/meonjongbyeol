import 'server-only'

import { fetchDiscordMemberDetail } from './activity'
import { hasAnyVoiceState, listActivityDates, type DiscordActivityPeriod, type DiscordVoiceStates } from './activityHelpers'
import type { DiscordMemberDailyDto, DiscordMemberDetailResponse, DiscordVoiceStatesDto } from '@/types/discordActivity'

function toStatesDto(states: DiscordVoiceStates): DiscordVoiceStatesDto | null {
  if (!hasAnyVoiceState(states)) return null
  return {
    muted: states.mutedSeconds,
    serverMuted: states.serverMutedSeconds,
    deafened: states.deafenedSeconds,
    afk: states.afkSeconds,
    streaming: states.streamingSeconds,
  }
}

/**
 * discord_id(서버 전용)로 상세를 조회해 클라이언트 응답 형태로 변환한다.
 * 응답에는 discord_id / user_id 를 싣지 않는다. 기간 내 빠진 날짜는 0 으로 채운다.
 */
export async function buildDiscordMemberDetailResponse(
  discordId: string,
  period: DiscordActivityPeriod,
): Promise<DiscordMemberDetailResponse> {
  const result = await fetchDiscordMemberDetail(discordId, period)
  if (result.status !== 'ready') return { status: result.status, period: result.period }

  const { detail } = result
  const byDate = new Map(detail.daily.map((day) => [day.date, day]))
  const daily: DiscordMemberDailyDto[] = listActivityDates(period).map((date) => {
    const day = byDate.get(date)
    if (!day) {
      return { date, voiceJoins: 0, voiceSeconds: 0, voiceMessages: 0, messages: 0, attended: false, qualified: false, states: null }
    }
    return {
      date,
      voiceJoins: day.voiceJoins,
      voiceSeconds: day.voiceSeconds,
      voiceMessages: day.voiceMessages,
      messages: day.messages,
      attended: day.attended,
      qualified: day.qualified,
      states: toStatesDto(day),
    }
  })

  return {
    status: 'ready',
    period,
    totals: {
      attendanceDays: detail.attendanceDays,
      qualifiedDays: detail.qualifiedDays,
      voiceJoins: detail.voiceJoins,
      voiceSeconds: detail.voiceSeconds,
      voiceMessages: detail.voiceMessages,
      messages: detail.messages,
    },
    daily,
    states: toStatesDto(hasAnyVoiceState(detail) ? detail : sumDailyStates(detail.daily)),
  }
}

const STATE_KEYS = ['mutedSeconds', 'serverMutedSeconds', 'deafenedSeconds', 'afkSeconds', 'streamingSeconds'] as const

/** 봇이 합계 없이 날짜별 값만 줄 때 기간 합계를 만든다. 어느 날에도 값이 없는 필드는 null. */
function sumDailyStates(daily: DiscordVoiceStates[]): DiscordVoiceStates {
  const out: DiscordVoiceStates = {
    mutedSeconds: null, serverMutedSeconds: null, deafenedSeconds: null, afkSeconds: null, streamingSeconds: null,
  }
  for (const day of daily) {
    for (const key of STATE_KEYS) {
      const v = day[key]
      if (v !== null) out[key] = (out[key] ?? 0) + v
    }
  }
  return out
}
