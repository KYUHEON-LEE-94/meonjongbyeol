'use client'

import MemberAvatar from '@/app/components/MemberAvatar'
import { TEAM_STYLES, nameInitial } from '@/app/custom-games/_components/LolTeamAssignPanel'
import { LOL_POSITIONS } from '@/lib/customGames/constants'
import { positionLabel } from '@/lib/customGames/display'
import { BADGE, CARD, H2 } from '@/lib/ui/styles'

/**
 * 읽기 전용 팀 구성 한 칸. 현재 배정(lol_teams)과 결과 스냅샷 양쪽을 같은 모양으로 정규화해 넘긴다.
 * is_guest=false 인데 member_id 가 null 이면 추방된 멤버(스냅샷 이름만 남음)다.
 */
export type LolReadonlyRow = {
  team_index: number
  position: string | null
  member_id: string | null
  name: string
  avatar_url: string | null
  is_guest: boolean
}

type Props = {
  rows: LolReadonlyRow[]
  isRift: boolean
  /** 기록된 승리 팀. 없으면 승/패 표시를 하지 않는다. */
  winnerTeam?: 1 | 2 | null
}

export default function LolTeamReadonly({ rows, isRift, winnerTeam = null }: Props) {
  return (
    <section className={`${CARD} p-5 sm:p-6`} aria-label="팀 구성">
      <h2 className={H2}>팀 구성</h2>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {([1, 2] as const).map((teamIndex) => {
          const teamRows = rows
            .filter((t) => t.team_index === teamIndex)
            .sort((a, b) => {
              if (!isRift) return 0
              return LOL_POSITIONS.indexOf(a.position as (typeof LOL_POSITIONS)[number]) -
                LOL_POSITIONS.indexOf(b.position as (typeof LOL_POSITIONS)[number])
            })
          const ts = TEAM_STYLES[teamIndex - 1]
          const isWinner = winnerTeam === teamIndex
          return (
            <div
              key={teamIndex}
              className={`rounded-2xl border p-3 sm:p-4 ${ts.bg}${isWinner ? ' ring-2 ring-ok/40' : ''}`}
            >
              <div className="mb-3 flex items-center gap-2">
                <span className={`h-2.5 w-2.5 rounded-full ${ts.dot}`} aria-hidden="true" />
                <span className={`text-sm font-black ${ts.text}`}>{ts.label}</span>
                <span className="ml-auto font-display text-xs font-bold tabular-nums text-muted">{teamRows.length}명</span>
                {winnerTeam !== null && (
                  <span className={isWinner ? BADGE.ok : BADGE.neutral}>{isWinner ? '승리' : '패배'}</span>
                )}
              </div>
              <div className="flex flex-col gap-2">
                {teamRows.length === 0 && <p className="text-xs text-subtle">미배정</p>}
                {teamRows.map((t, i) => (
                  <div key={`${t.member_id ?? t.name}-${t.position ?? ''}`} className="flex items-center gap-2">
                    <span className={`w-12 shrink-0 rounded-lg py-1 text-center text-[11px] font-bold ${ts.pill}`}>
                      {isRift ? positionLabel(t.position) : `${i + 1}`}
                    </span>
                    <div className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl bg-surface-raised px-2 py-1.5 ring-1 ring-line">
                      {!t.is_guest ? (
                        <MemberAvatar
                          src={t.avatar_url}
                          name={t.name}
                          size={28}
                          className="h-7 w-7 shrink-0 rounded-lg bg-brand/15 text-xs font-black text-brand-ink"
                        />
                      ) : (
                        <span
                          aria-hidden="true"
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-warn/15 text-xs font-black text-warn-ink"
                        >
                          {nameInitial(t.name)}
                        </span>
                      )}
                      <span className="truncate text-sm font-bold text-fg">{t.name}</span>
                      {t.is_guest && (
                        <span className="ml-auto shrink-0 rounded-full bg-warn/15 px-1.5 py-0.5 text-[10px] font-black text-warn-ink">
                          외부인
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
