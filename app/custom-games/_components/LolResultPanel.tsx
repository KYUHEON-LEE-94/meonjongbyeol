'use client'

import { Spinner } from '@/app/components/Spinner'
import { TEAM_STYLES } from '@/app/custom-games/_components/LolTeamAssignPanel'
import { formatKstSchedule } from '@/lib/customGames/display'
import type { LolResultView } from '@/lib/customGames/lolStats'
import { BTN_SM_BASE, BTN_SM_DANGER, BTN_SM_NEUTRAL, H3, HINT } from '@/lib/ui/styles'

type Props = {
  status: string
  result: LolResultView | null
  saving: boolean
  onSetWinner: (team: 1 | 2) => void
  onClear: () => void
}

/**
 * 관리 카드의 '경기 결과' 블록(협곡 + 관리 권한 + 마이그레이션 적용 시에만 렌더).
 * 서버(PUT/DELETE /lol-result)가 권한·상태를 강제하므로 이 노출 제어는 UX 목적이다.
 */
export default function LolResultPanel({ status, result, saving, onSetWinner, onClear }: Props) {
  const recordable = status === 'ended' || status === 'in_progress'

  if (!recordable && !result) {
    if (status !== 'recruiting') return null
    return (
      <div className="mt-4 border-t border-line pt-4">
        <h3 className={H3}>경기 결과</h3>
        <p className={`${HINT} mt-1`}>내전 종료 후 승리 팀을 기록할 수 있어요</p>
      </div>
    )
  }

  return (
    <div className="mt-4 border-t border-line pt-4">
      <div className="flex items-center gap-2">
        <h3 className={H3}>경기 결과</h3>
        {saving && <Spinner size={3} />}
      </div>
      {recordable && (
        <div className="mt-3 grid grid-cols-2 gap-2" role="group" aria-label="승리 팀 선택">
          {([1, 2] as const).map((team) => {
            const selected = result?.winner_team === team
            return (
              <button
                key={team}
                type="button"
                aria-pressed={selected}
                disabled={saving}
                onClick={() => onSetWinner(team)}
                className={selected ? `${BTN_SM_BASE} ${TEAM_STYLES[team - 1].pill}` : BTN_SM_NEUTRAL}
              >
                {team}팀 승리
              </button>
            )
          })}
        </div>
      )}
      {result ? (
        <div className="mt-3 flex flex-col gap-2">
          <p className={HINT}>
            기록: {result.recorded_by_name ?? '관리자'} · {formatKstSchedule(result.updated_at)}
          </p>
          <button type="button" onClick={onClear} disabled={saving} className={`${BTN_SM_DANGER} w-full`}>
            결과 취소
          </button>
        </div>
      ) : (
        <p className={`${HINT} mt-2`}>승리 팀을 누르면 현재 팀 구성이 그대로 기록돼요</p>
      )}
    </div>
  )
}
