import SafeAvatarImage from '@/app/components/SafeAvatarImage'
import EmptyState from '@/app/components/ui/EmptyState'
import {
  LOL_STATS_MIN_GAMES,
  formatRecentLabel,
  parseRecent,
  sortLolStats,
  winRate,
  type LolMemberStat,
} from '@/lib/customGames/lolStats'
import { H2, HINT } from '@/lib/ui/styles'

/**
 * /lol '내전 전적' 섹션. ★ ISR(revalidate 60) 페이지에서 렌더되므로 순수 컴포넌트로 둔다
 * ('use client'·훅·세션 접근 금지). 공개 집계(승인 멤버)만 props 로 받는다.
 */
export default function LolCustomGameStats({ stats }: { stats: LolMemberStat[] }) {
  const { ranked, provisional } = sortLolStats(stats)

  return (
    <section aria-label="내전 전적" className="mt-8">
      <h2 className={H2}>내전 전적</h2>
      <p className={`${HINT} mb-3 mt-1`}>협곡 내전 결과 기준 · {LOL_STATS_MIN_GAMES}경기 이상부터 순위</p>

      {stats.length === 0 ? (
        <EmptyState>아직 기록된 내전 결과가 없습니다.</EmptyState>
      ) : (
        <>
          {ranked.length > 0 && (
            <ol className="space-y-2">
              {ranked.map((s, idx) => (
                <StatRow key={s.member_id} stat={s} rankLabel={`#${idx + 1}`} />
              ))}
            </ol>
          )}
          {provisional.length > 0 && (
            <>
              <p className={`${HINT} mb-2 ${ranked.length > 0 ? 'mt-5' : ''}`}>{LOL_STATS_MIN_GAMES}경기 미만</p>
              <ul className="space-y-2 opacity-70">
                {provisional.map((s) => (
                  <StatRow key={s.member_id} stat={s} rankLabel="-" />
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  )
}

function StatRow({ stat, rankLabel }: { stat: LolMemberStat; rankLabel: string }) {
  const marks = parseRecent(stat.recent)
  return (
    <li className="flex min-h-16 items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 transition-colors hover:border-line-strong">
      <div className="flex w-8 shrink-0 items-center justify-center text-xs font-bold text-subtle">{rankLabel}</div>
      <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-full border border-line bg-surface-2">
        <SafeAvatarImage src={stat.avatar_url} name={stat.member_name} size={36} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold text-fg">{stat.member_name}</p>
        <p className="text-[11px] text-subtle">
          <span className="font-display tabular-nums">
            {stat.wins}승 {stat.losses}패 · {winRate(stat.wins, stat.games)}%
          </span>
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1" role="img" aria-label={formatRecentLabel(stat.recent)}>
        {marks.map((c, i) => (
          <span
            key={i}
            aria-hidden="true"
            className={`h-2.5 w-2.5 rounded-full ${c === 'W' ? 'bg-ok' : 'bg-danger/60'}`}
          />
        ))}
      </div>
    </li>
  )
}
