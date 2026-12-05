/**
 * 롤 협곡 내전 결과·전적 — 서버·클라이언트 공용 순수 타입/함수.
 * ⚠ 'server-only' 모듈을 import 하지 않는다(상세 페이지 Client Component 가 import 한다).
 */

/** 이 경기 수 이상부터 순위를 매긴다. 미달 멤버는 순위 없이 아래쪽에 보인다. */
export const LOL_STATS_MIN_GAMES = 3

/** 최근 전적 점 표시 개수. SQL(lol_custom_game_member_stats)의 left(..., 5)와 맞춘다. */
export const LOL_RECENT_LIMIT = 5

export type LolTeamIndex = 1 | 2

export type LolResultPlayerView = {
  team_index: LolTeamIndex
  position: string | null
  /** 추방된 멤버는 null (스냅샷 이름으로 남는다) */
  member_id: string | null
  /** 현재 members.member_name 우선, 없으면 기록 시점 스냅샷 이름 */
  display_name: string
  is_guest: boolean
  avatar_url: string | null
}

export type LolResultView = {
  winner_team: LolTeamIndex
  recorded_at: string
  updated_at: string
  recorded_by_name: string | null
  players: LolResultPlayerView[]
}

export type LolMemberStat = {
  member_id: string
  member_name: string
  avatar_url: string | null
  games: number
  wins: number
  losses: number
  last_played_at: string | null
  /** 'W' | 'L' 문자열, 최신이 왼쪽 */
  recent: string
}

/** 승률(%) 반올림. 경기가 없으면 0. */
export function winRate(wins: number, games: number): number {
  if (games <= 0) return 0
  return Math.round((wins / games) * 100)
}

/**
 * 순위 대상(경기 수 ≥ LOL_STATS_MIN_GAMES)은 승률 desc → 승수 desc → 경기 수 desc → 이름 asc.
 * 기준 미달은 경기 수 desc → 이름 asc 로 따로 돌려준다.
 */
export function sortLolStats(stats: readonly LolMemberStat[]): {
  ranked: LolMemberStat[]
  provisional: LolMemberStat[]
} {
  const byName = (a: LolMemberStat, b: LolMemberStat) => a.member_name.localeCompare(b.member_name, 'ko')
  const ranked = stats
    .filter((s) => s.games >= LOL_STATS_MIN_GAMES)
    .sort(
      (a, b) =>
        b.wins / b.games - a.wins / a.games ||
        b.wins - a.wins ||
        b.games - a.games ||
        byName(a, b),
    )
  const provisional = stats
    .filter((s) => s.games < LOL_STATS_MIN_GAMES)
    .sort((a, b) => b.games - a.games || byName(a, b))
  return { ranked, provisional }
}

/** 'WLW' → ['W','L','W']. 알 수 없는 글자는 버린다. */
export function parseRecent(recent: string): ('W' | 'L')[] {
  return Array.from(recent)
    .filter((c): c is 'W' | 'L' => c === 'W' || c === 'L')
    .slice(0, LOL_RECENT_LIMIT)
}

/** 스크린리더용: "최근 5경기: 승 패 승" */
export function formatRecentLabel(recent: string): string {
  const marks = parseRecent(recent)
  if (marks.length === 0) return '최근 경기 없음'
  return `최근 ${marks.length}경기: ${marks.map((c) => (c === 'W' ? '승' : '패')).join(' ')}`
}
