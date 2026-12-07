export type DiscordActivityStatus = 'ready' | 'unconfigured' | 'unavailable'

export type DiscordActivityMember = {
  memberId: string
  memberName: string
  avatarUrl: string | null
  hasActivityData: boolean
  attendanceDays: number | null
  voiceSeconds: number | null
  voiceJoins: number | null
  /** 음성 채널 텍스트 채팅 수 */
  voiceMessages: number | null
  messages: number | null
}

export type DiscordActivityOverview = {
  status: DiscordActivityStatus
  from: string
  to: string
  generatedAt: string | null
  members: DiscordActivityMember[]
}

/** 음성 상태 분해(초). 봇이 아직 제공하지 않는 값은 null. */
export type DiscordVoiceStatesDto = {
  /** 본인이 마이크를 끈 시간 */
  muted: number | null
  /** 방장(관리자)이 시킨 서버 뮤트 시간 */
  serverMuted: number | null
  deafened: number | null
  afk: number | null
  streaming: number | null
}

export type DiscordMemberDailyDto = {
  date: string
  voiceJoins: number
  voiceSeconds: number
  voiceMessages: number
  messages: number
  attended: boolean
  qualified: boolean
  states: DiscordVoiceStatesDto | null
}

/**
 * 멤버 1명 기간 상세 응답(공개·관리자 공용).
 * ⚠ discord_id / Discord user_id 원문은 절대 포함하지 않는다.
 */
export type DiscordMemberDetailResponse =
  | {
      status: 'ready'
      period: { from: string; to: string }
      totals: {
        attendanceDays: number
        qualifiedDays: number
        voiceJoins: number
        voiceSeconds: number
        voiceMessages: number
        messages: number
      }
      /** 기간 내 모든 날짜(데이터 없는 날 0). 날짜 오름차순. */
      daily: DiscordMemberDailyDto[]
      /** 봇이 상태 필드를 하나도 주지 않으면 null. */
      states: DiscordVoiceStatesDto | null
    }
  | { status: 'unconfigured' | 'unavailable'; period: { from: string; to: string } }

/** 홈 대시보드 Discord 음성 TOP5 항목(공개 집계, discord_id 미포함). */
export type DiscordTop5Entry = {
  name: string
  avatarUrl: string | null
  voiceLabel: string
}
