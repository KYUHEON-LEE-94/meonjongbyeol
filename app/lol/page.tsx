import type { Metadata } from 'next'
import Image from 'next/image'
import { supabase } from '@/lib/supabase'
import type { Member } from '@/types/supabase'
import { compareRank } from '@/lib/constants/tierOrder'
import { resolveAvatarUrl, withAvatarColumn } from '@/lib/members/avatar'
import { CONTAINER, SHELL } from '@/lib/ui/styles'
import HeroBanner from '@/app/components/ui/HeroBanner'
import EmptyState from '@/app/components/ui/EmptyState'
import { resolveFrameUrl, isSpinningFrame } from '@/lib/cosmetics/frameUrl'
import { rankEffectClass } from '@/lib/cosmetics/rankEffects'
import RankCardBackground from '@/app/components/ranking/RankCardBackground'
import { isMissingColumnError } from '@/lib/db/pgErrors'
import SafeAvatarImage from '@/app/components/SafeAvatarImage'
import TitleBadges from '@/app/components/TitleBadges'
import { getEquippedTitlesByMemberIds } from '@/lib/achievements/publicTitles'
import { fetchLolMemberStats } from '@/lib/customGames/lolResults'
import type { LolMemberStat } from '@/lib/customGames/lolStats'
import LolCustomGameStats from '@/app/components/lol/LolCustomGameStats'

export const revalidate = 60

export const metadata: Metadata = {
  title: '롤 랭킹 · 먼종별',
}

type LolMember = Pick<
  Member,
  | 'id'
  | 'member_name'
  | 'riot_game_name'
  | 'riot_tagline'
  | 'profile_image_path'
  | 'profile_frame_path'
  | 'ranking_card_effect_key'
  | 'ranking_card_bg_image'
  | 'discord_avatar_url'
  | 'lol_tier'
  | 'lol_rank'
  | 'lol_league_points'
  | 'lol_wins'
  | 'lol_losses'
>

// palette: tier — 티어 고유색은 토큰화하지 않는다(화이트리스트). 실버·아이언·언랭만 중립 토큰.
const TIER_STYLES: Record<string, { text: string; badge: string; icon: string }> = {
  CHALLENGER:  { text: 'text-yellow-400',  badge: 'bg-yellow-400/10 text-yellow-300 border-yellow-500/20',    icon: '👑' },
  GRANDMASTER: { text: 'text-danger-ink',     badge: 'bg-red-500/10 text-danger-ink border-red-500/20',             icon: '♦' },
  MASTER:      { text: 'text-purple-400',  badge: 'bg-purple-500/10 text-purple-300 border-purple-500/20',    icon: '◆' },
  DIAMOND:     { text: 'text-blue-400',    badge: 'bg-blue-500/10 text-blue-300 border-blue-500/20',          icon: '◇' },
  EMERALD:     { text: 'text-ok-ink', badge: 'bg-emerald-500/10 text-ok-ink border-emerald-500/20', icon: '◈' },
  PLATINUM:    { text: 'text-cyan-400',    badge: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/20',          icon: '◉' },
  GOLD:        { text: 'text-warn-ink',   badge: 'bg-amber-500/10 text-warn-ink border-amber-500/20',       icon: '○' },
  SILVER:      { text: 'text-muted',   badge: 'bg-muted/10 text-muted border-muted/20',       icon: '○' },
  BRONZE:      { text: 'text-orange-400',  badge: 'bg-orange-500/10 text-orange-300 border-orange-500/20',    icon: '○' },
  IRON:        { text: 'text-subtle',    badge: 'bg-subtle/10 text-muted border-subtle/20',          icon: '◌' },
}

const FALLBACK_STYLE = {
  text: 'text-muted',
  badge: 'bg-surface-2 text-muted border-line',
  icon: '?',
}

function getTierStyle(tier: string | null) {
  const key = tier?.toUpperCase() ?? ''
  return TIER_STYLES[key] ?? FALLBACK_STYLE
}

/** 마스터 이상은 디비전이 없으므로 티어명만 노출한다. */
const APEX_TIERS = new Set(['CHALLENGER', 'GRANDMASTER', 'MASTER'])

function formatTier(tier: string | null, rank: string | null) {
  if (!tier) return '언랭'
  const upper = tier.toUpperCase()
  const label = upper.charAt(0) + upper.slice(1).toLowerCase()
  if (APEX_TIERS.has(upper) || !rank) return label
  return `${label} ${rank}`
}

function formatRecord(wins: number | null, losses: number | null) {
  const w = wins ?? 0
  const l = losses ?? 0
  const total = w + l
  if (total === 0) return null
  return `${w}승 ${l}패 · ${Math.round((w / total) * 100)}%`
}

export default async function LolPage() {
  let result = await withAvatarColumn((cols) =>
    supabase
      .from('members')
      .select(
        `id,member_name,riot_game_name,riot_tagline,profile_image_path,profile_frame_path,ranking_card_effect_key,ranking_card_bg_image,lol_tier,lol_rank,lol_league_points,lol_wins,lol_losses${cols}`,
      )
      // 승인 대기/거절 상태의 자가 등록 멤버는 랭킹에 노출하지 않는다.
      .eq('status', 'approved')
      .order('member_name', { ascending: true }),
  )
  if (result.error && isMissingColumnError(result.error)) {
    const legacy = await withAvatarColumn((cols) => supabase.from('members').select(`id,member_name,riot_game_name,riot_tagline,profile_image_path,lol_tier,lol_rank,lol_league_points,lol_wins,lol_losses${cols}`).eq('status','approved').order('member_name',{ascending:true}))
    result = legacy.error ? legacy : { ...legacy, data:((legacy.data??[]) as unknown as Record<string,unknown>[]).map(row=>({...row,profile_frame_path:null,ranking_card_effect_key:null,ranking_card_bg_image:null})) }
  }
  const { data, error } = result

  if (error) console.error('Supabase error:', error)

  const approvedMembers = (data ?? []) as LolMember[]
  // 스팀만으로 가입한 멤버(라이엇 미등록)는 롤 랭킹 대상이 아니다.
  const members = approvedMembers.filter((m) => m.riot_game_name)
  // ★ ISR 공유 캐시 — 세션·쿠키를 읽지 않는 service_role 공개 집계만 쓴다.
  const [titlesByMember, customGameStats] = await Promise.all([
    getEquippedTitlesByMemberIds(members.map((m) => m.id)),
    fetchLolMemberStats(),
  ])
  // 내전 전적은 라이엇 등록 여부와 무관하게 승인 멤버 전체로 매칭한다. 집계 실패·미적용이면 섹션을 숨긴다.
  const approvedById = new Map(approvedMembers.map((m) => [m.id, m]))
  const lolStats: LolMemberStat[] | null = customGameStats.ok && !error
    ? customGameStats.rows.flatMap((r) => {
        const m = approvedById.get(r.member_id)
        if (!m) return []
        return [{ ...r, member_name: m.member_name, avatar_url: resolveAvatarUrl(m) }]
      })
    : null
  // 언랭(데이터 없음)은 compareRank 가 999 로 취급해 자동으로 최하단에 정렬된다.
  const sorted = [...members].sort((a, b) =>
    compareRank(
      { tier: a.lol_tier, rank: a.lol_rank, lp: a.lol_league_points },
      { tier: b.lol_tier, rank: b.lol_rank, lp: b.lol_league_points },
    ),
  )
  const rankedCount = sorted.filter((m) => m.lol_tier).length

  return (
    <main className={SHELL}>
      <div className={CONTAINER}>
        <HeroBanner
          kicker="League of Legends"
          title="롤 랭킹"
          description="등록된 라이엇 계정의 솔로랭크 기록입니다. 별도 입력은 필요하지 않습니다."
          stats={[{ label: '랭크 인원', value: `${rankedCount}명` }]}
        />

        {rankedCount === 0 ? (
          <EmptyState>아직 동기화된 롤 랭크 정보가 없습니다.</EmptyState>
        ) : (
          <ol className="space-y-2">
            {sorted.map((m, idx) => {
              const style = getTierStyle(m.lol_tier)
              const imageUrl = resolveAvatarUrl(m)
              const record = formatRecord(m.lol_wins, m.lol_losses)
              const unranked = !m.lol_tier

              return (
                <li
                  key={m.id}
                  className={`relative isolate overflow-hidden flex min-h-[76px] items-center gap-3 rounded-2xl border border-line px-4 py-4 transition-colors hover:border-line-strong ${rankEffectClass(m.ranking_card_effect_key)} ${
                    unranked ? 'bg-surface opacity-70' : 'bg-surface'
                  }`}
                >
                  <RankCardBackground imagePath={m.ranking_card_bg_image} />
                  <div className="flex w-8 shrink-0 items-center justify-center text-xs font-bold text-subtle">
                    {unranked ? '-' : `#${idx + 1}`}
                  </div>

                  <div className="relative h-10 w-10 shrink-0">
                    {m.profile_frame_path && (
                      <div className="pointer-events-none absolute -inset-[34%] z-20">
                        <Image
                          src={resolveFrameUrl(m.profile_frame_path, (path) => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/profile-frames/${path}`)}
                          alt=""
                          fill
                          sizes="54px"
                          className={`object-contain ${isSpinningFrame(m.profile_frame_path) ? 'frame-spin' : ''}`}
                        />
                      </div>
                    )}
                    <div className="relative z-10 h-full w-full overflow-hidden rounded-full border border-line bg-surface-2">
                      <SafeAvatarImage src={imageUrl} name={m.member_name} size={40} />
                    </div>
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-fg">{m.member_name}</p>
                    <p className="truncate text-[11px] text-subtle">
                      {m.riot_game_name}#{m.riot_tagline}
                    </p>
                    <TitleBadges titles={titlesByMember.get(m.id)} compact className="mt-1" />
                  </div>

                  <div className="shrink-0 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      {!unranked && <span className="text-sm leading-none">{style.icon}</span>}
                      <span
                        className={`text-sm font-black ${unranked ? 'text-subtle' : style.text}`}
                      >
                        {formatTier(m.lol_tier, m.lol_rank)}
                      </span>
                      {!unranked && (
                        <span
                          className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${style.badge}`}
                        >
                          {m.lol_league_points ?? 0} LP
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-subtle">{record ?? '전적 없음'}</p>
                  </div>
                </li>
              )
            })}
          </ol>
        )}

        {lolStats && <LolCustomGameStats stats={lolStats} />}
      </div>
    </main>
  )
}
