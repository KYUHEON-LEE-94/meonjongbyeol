'use client'

import { useEffect, useState, useCallback, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { Spinner } from '@/app/components/Spinner'
import type { MemberStatus } from '@/types/supabase'
import { compareRank } from '@/lib/constants/tierOrder'
import { resolveAvatarUrl } from '@/lib/members/avatar'
import EmptyState from '@/app/components/ui/EmptyState'
import MemberAvatar from '@/app/components/MemberAvatar'
import { ALERT, BADGE, BTN_PRIMARY, BTN_SM_GHOST, CARD, INPUT, PILL, PILL_ACTIVE, TABLE, TD, TH, TR } from '@/lib/ui/styles'
import AdminPageHeader from '../../_components/AdminPageHeader'
import AdminStat from '../../_components/AdminStat'
import AdminSearchInput from '../../_components/AdminSearchInput'
import AdminPagination, { ADMIN_PAGE_SIZE } from '../../_components/AdminPagination'
import { formatKst, timeAgo } from '../../_components/adminTime'

type MemberRow = {
  id: string
  member_name: string
  /** 스팀만으로 가입한 멤버는 null — 동기화 대상 아님(sync-all 선정에서 제외). */
  riot_game_name: string | null
  riot_tagline: string | null
  status: MemberStatus
  lol_tier: string | null
  lol_rank: string | null
  lol_league_points: number | null
  sync_status: string | null
  last_sync_error: string | null
  last_sync_finished_at: string | null
  last_synced_at: string | null
  login_linked: boolean
  discord_registered: boolean
  discord_avatar_url: string | null
}

const MAX_SYNC_ALL_ROUNDS = 50

type Banner = { tone: 'error' | 'success' | 'warn'; msg: string }
type SyncFilter = 'all' | 'failed' | 'running' | 'success' | 'no_riot'
type SortKey = 'stale' | 'tier' | 'name'

const SYNC_FILTERS: [SyncFilter, string][] = [
  ['all', '전체'], ['failed', '실패'], ['running', '진행 중'], ['success', '성공'], ['no_riot', '라이엇 미등록'],
]

// ─── 티어 스타일 (도메인 색 — 로컬 상수 유지) ────────────────────────────────

// palette: tier — 티어 고유색(화이트리스트). 실버·아이언만 중립 토큰.
const TIER_BADGE: Record<string, { text: string; bg: string; dot: string }> = {
  CHALLENGER:  { text: 'text-yellow-300',  bg: 'bg-yellow-500/10 border border-yellow-500/20',  dot: 'bg-yellow-400'  },
  GRANDMASTER: { text: 'text-danger-ink',     bg: 'bg-red-500/10 border border-red-500/20',        dot: 'bg-red-400'     },
  MASTER:      { text: 'text-purple-300',  bg: 'bg-purple-500/10 border border-purple-500/20',  dot: 'bg-purple-400'  },
  DIAMOND:     { text: 'text-blue-300',    bg: 'bg-blue-500/10 border border-blue-500/20',      dot: 'bg-blue-400'    },
  EMERALD:     { text: 'text-ok-ink', bg: 'bg-emerald-500/10 border border-emerald-500/20', dot: 'bg-emerald-400' },
  PLATINUM:    { text: 'text-cyan-300',    bg: 'bg-cyan-500/10 border border-cyan-500/20',      dot: 'bg-cyan-400'    },
  GOLD:        { text: 'text-warn-ink',   bg: 'bg-amber-500/10 border border-amber-500/20',    dot: 'bg-amber-400'   },
  SILVER:      { text: 'text-muted',   bg: 'bg-muted/10 border border-muted/20',    dot: 'bg-muted'   },
  BRONZE:      { text: 'text-orange-300',  bg: 'bg-orange-500/10 border border-orange-500/20',  dot: 'bg-orange-400'  },
  IRON:        { text: 'text-muted',    bg: 'bg-subtle/10 border border-subtle/20',      dot: 'bg-subtle'    },
}

const SYNC_BADGE: Record<string, { label: string; cls: string }> = {
  success: { label: '성공', cls: BADGE.ok },
  failed:  { label: '실패', cls: BADGE.danger },
  running: { label: '진행 중', cls: BADGE.brand },
}

function TierBadge({
                     tier, rank, lp,
                   }: { tier: string | null; rank: string | null; lp: number | null }) {
  if (!tier) return <span className="text-xs italic text-subtle">Unranked</span>
  const s = TIER_BADGE[tier.toUpperCase()] ?? {
    text: 'text-subtle', bg: 'bg-surface-2', dot: 'bg-subtle',
  }
  return (
      <span className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full text-xs font-bold whitespace-nowrap tabular-nums ${s.bg} ${s.text}`}>
        <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${s.dot}`} />
        {tier} {rank ?? ''} · {lp ?? 0} LP
      </span>
  )
}

function MemberCell({ m }: { m: MemberRow }) {
  return (
      <div className="flex min-w-0 items-center gap-3">
        <MemberAvatar
            src={m.login_linked ? resolveAvatarUrl(m) : null}
            name={m.member_name}
            size={36}
            className="h-9 w-9 shrink-0 rounded-full bg-surface-2 text-sm font-bold text-subtle"
        />
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate font-bold text-fg">{m.member_name}</span>
          {m.status === 'pending' && <span className={BADGE.warn}>대기</span>}
          {m.status === 'rejected' && <span className={BADGE.danger}>거절</span>}
        </div>
      </div>
  )
}

function RiotId({ m }: { m: MemberRow }) {
  if (!m.riot_game_name) return <span className="text-xs text-subtle">라이엇 미등록</span>
  return (
      <span className="block truncate text-sm text-muted">
        {m.riot_game_name}<span className="text-subtle">#{m.riot_tagline}</span>
      </span>
  )
}

function SyncState({ m }: { m: MemberRow }) {
  const badge = m.riot_game_name
      ? SYNC_BADGE[m.sync_status ?? ''] ?? { label: '대기', cls: BADGE.neutral }
      : { label: '대상 아님', cls: BADGE.neutral }
  return (
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={badge.cls}>{badge.label}</span>
        <span className="whitespace-nowrap text-xs tabular-nums text-subtle" title={m.last_synced_at ? `${formatKst(m.last_synced_at)} (KST)` : undefined}>
          {timeAgo(m.last_synced_at)}
        </span>
      </div>
  )
}

function SkeletonRows() {
  return (
      <div className={`${CARD} space-y-1 p-3`} aria-busy="true" aria-label="멤버 목록 불러오는 중">
        {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex items-center gap-3 px-2 py-3">
              <div className="skeleton h-9 w-9 shrink-0 rounded-full" />
              <div className="skeleton h-3 w-1/4 rounded-full" />
              <div className="skeleton hidden h-3 w-1/5 rounded-full sm:block" />
              <div className="skeleton ml-auto h-8 w-20 rounded-xl" />
            </div>
        ))}
      </div>
  )
}

// ─── 메인 컴포넌트 ────────────────────────────────────────────────────────────

export default function AdminMemberSyncPage() {
  const router = useRouter()
  const [ready,          setReady]          = useState(false)
  const [members,        setMembers]        = useState<MemberRow[]>([])
  const [loading,        setLoading]        = useState(true)
  const [syncingId,      setSyncingId]      = useState<string | null>(null)
  const [syncAllLoading, setSyncAllLoading] = useState(false)
  const [banner,         setBanner]         = useState<Banner | null>(null)

  const [search,     setSearch]     = useState('')
  const [syncFilter, setSyncFilter] = useState<SyncFilter>('all')
  const [sortKey,    setSortKey]    = useState<SortKey>('stale')
  const [page,       setPage]       = useState(1)

  const showMsg = (tone: Banner['tone'], msg: string) => {
    setBanner({ tone, msg })
    setTimeout(() => setBanner(null), 4000)
  }

  const loadMembers = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/admin/members')
      const body = await res.json().catch(() => ({}))
      if (!res.ok || !body.ok) throw new Error(body.message ?? '멤버 목록을 불러오지 못했습니다.')
      setMembers(body.members as MemberRow[])
    } catch (e) {
      showMsg('error', e instanceof Error ? e.message : '멤버 목록을 불러오지 못했습니다.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    ;(async () => {
      const res = await fetch('/api/admin/me', { method: 'GET' })
      if (res.status === 401) { router.replace('/admin/login'); return }
      if (res.status === 403) { router.replace('/'); return }
      setReady(true)
    })()
  }, [router])

  useEffect(() => { if (ready) loadMembers() }, [ready, loadMembers])

  const handleSync = async (id: string) => {
    setSyncingId(id)
    try {
      const res  = await fetch(`/api/members/${id}/sync`, { method: 'POST' })
      const body = await res.json()
      if (!res.ok || body?.ok === false) throw new Error(body?.error)
      if (body?.skipped && body?.reason === 'in_progress') {
        showMsg('warn', '동기화 진행 중입니다. 잠시 후 새로고침하세요.')
      } else if (body?.skipped) {
        const remain = body.nextAllowedInSec ? `${body.nextAllowedInSec}초 후 가능` : '잠시 후 다시 시도하세요'
        showMsg('warn', `이미 최신 상태입니다. (${remain})`)
      } else {
        showMsg('success', '동기화 완료!')
        await loadMembers()
      }
    } catch (e) {
      showMsg('error', e instanceof Error ? e.message : '동기화 실패')
    } finally {
      setSyncingId(null)
    }
  }

  const handleSyncAll = async () => {
    setSyncAllLoading(true)
    try {
      let cursorId: string | null = null
      let totalProcessed = 0

      // 서버는 커서 대신 상태로 진행하므로, 상태 갱신이 실패하는 이상 상황에서 무한 루프를 막는 상한.
      for (let i = 0; i < MAX_SYNC_ALL_ROUNDS; i++) {
        const res: Response = await fetch('/api/admin/sync-all', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cursorId }),
        })
        const body = await res.json().catch(() => ({})) as { processed?: number; batch?: { done: boolean; nextCursorId?: string }; error?: string }

        if (!res.ok) {
          showMsg('error', res.status === 429
              ? '라이엇 API 제한 · 전체 동기화가 중단되었습니다.'
              : `전체 동기화 실패 (${res.status}) ${body.error ?? ''}`)
          return
        }

        totalProcessed += body.processed ?? 0

        if (body.batch?.done !== false) break
        cursorId = body.batch.nextCursorId ?? null
        if (!cursorId) break
      }

      // sync-all 은 "갱신 필요분(stale/stuck)"만 처리하므로 0명도 정상이다.
      showMsg('success', totalProcessed > 0
          ? `갱신 필요 멤버 ${totalProcessed}명을 동기화했습니다.`
          : '갱신이 필요한 멤버가 없습니다. (모두 최신)')
      await loadMembers()
    } catch {
      showMsg('error', '전체 동기화 중 오류가 발생했습니다.')
    } finally {
      setSyncAllLoading(false)
    }
  }

  // ─── 상단 요약 집계 ─────────────────────────────────────────────────────────
  const summary = useMemo(() => {
    return members.reduce(
        (acc, m) => {
          acc.total += 1
          if (!m.riot_game_name) acc.noRiot += 1
          if (m.sync_status === 'failed') acc.failed += 1
          if (m.sync_status === 'success') acc.success += 1
          if (m.sync_status === 'running') acc.running += 1
          if (m.last_sync_finished_at && (!acc.lastSync || m.last_sync_finished_at > acc.lastSync)) {
            acc.lastSync = m.last_sync_finished_at
          }
          return acc
        },
        { total: 0, noRiot: 0, failed: 0, success: 0, running: 0, lastSync: null as string | null },
    )
  }, [members])

  const filterCount: Record<SyncFilter, number> = {
    all: summary.total,
    failed: summary.failed,
    running: summary.running,
    success: summary.success,
    no_riot: summary.noRiot,
  }

  // ─── 검색 / 필터 / 정렬 ──────────────────────────────────────────────────────
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase()
    const list = members.filter((m) => {
      if (syncFilter === 'no_riot' && m.riot_game_name) return false
      if ((syncFilter === 'failed' || syncFilter === 'running' || syncFilter === 'success') && m.sync_status !== syncFilter) return false
      if (term && !(m.member_name.toLowerCase().includes(term) || (m.riot_game_name ?? '').toLowerCase().includes(term))) return false
      return true
    })

    return [...list].sort((a, b) => {
      if (sortKey === 'name') return a.member_name.localeCompare(b.member_name, 'ko')
      if (sortKey === 'stale') {
        // 처리할 대상(오래 동기화 안 된 라이엇 멤버)이 위로. 라이엇 미등록은 동기화 대상이 아니라 맨 아래.
        if (!a.riot_game_name !== !b.riot_game_name) return a.riot_game_name ? -1 : 1
        const diff = (a.last_synced_at ?? '').localeCompare(b.last_synced_at ?? '')
        if (diff !== 0) return diff
        return a.member_name.localeCompare(b.member_name, 'ko')
      }
      // tier: 롤 솔로랭크 내림차순, 동점이면 이름
      const diff = compareRank(
        { tier: a.lol_tier, rank: a.lol_rank, lp: a.lol_league_points },
        { tier: b.lol_tier, rank: b.lol_rank, lp: b.lol_league_points },
      )
      if (diff !== 0) return diff
      return a.member_name.localeCompare(b.member_name, 'ko')
    })
  }, [members, search, syncFilter, sortKey])

  const totalPages = Math.max(1, Math.ceil(visible.length / ADMIN_PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pageRows = visible.slice((safePage - 1) * ADMIN_PAGE_SIZE, safePage * ADMIN_PAGE_SIZE)

  if (!ready)
    return (
        <div className="flex items-center justify-center py-20 gap-2.5 text-subtle">
          <Spinner size={4} />
          <span className="text-sm font-medium tracking-tight">권한 확인 중...</span>
        </div>
    )

  const renderSyncButton = (m: MemberRow) => {
    const isSyncing = syncingId === m.id
    return (
        // 비활성 버튼은 pointer-events 가 꺼져 title 이 안 뜨므로 래퍼에 툴팁을 단다.
        <span className="inline-flex shrink-0" title={m.riot_game_name ? undefined : '라이엇 ID가 없어 동기화할 수 없습니다'}>
          <button
              type="button"
              onClick={() => handleSync(m.id)}
              disabled={!!syncingId || !m.riot_game_name}
              aria-busy={isSyncing}
              aria-label={`${m.member_name} 동기화`}
              className={BTN_SM_GHOST}
          >
            {isSyncing ? (
                <><Spinner size={3} /> 동기화 중</>
            ) : (
                <>
                  <SyncIcon className="h-3 w-3" />
                  동기화
                </>
            )}
          </button>
        </span>
    )
  }

  return (
      <div>
        <AdminPageHeader
            kicker="Sync"
            title="멤버 동기화"
            description="멤버들의 롤 솔로랭크 정보를 조회·동기화합니다."
            action={
              <button
                  type="button"
                  onClick={handleSyncAll}
                  disabled={syncAllLoading || loading}
                  aria-busy={syncAllLoading}
                  className={BTN_PRIMARY}
              >
                {syncAllLoading ? (
                    <><Spinner /> 전체 동기화 중...</>
                ) : (
                    <>
                      <SyncIcon className="h-4 w-4" />
                      전체 동기화
                    </>
                )}
              </button>
            }
        />

        {/* ── 상단 요약 ── */}
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          <AdminStat label="동기화 성공" value={summary.success} tone="ok" hint={`동기화 대상 ${summary.total - summary.noRiot}명`} />
          <AdminStat
              label="동기화 실패"
              value={summary.failed}
              tone={summary.failed > 0 ? 'danger' : undefined}
              className={summary.failed > 0 ? 'ring-1 ring-danger/30' : ''}
          />
          <AdminStat label="진행 중" value={summary.running} tone={summary.running > 0 ? 'brand' : undefined} />
          <AdminStat label="라이엇 미등록" value={summary.noRiot} hint="동기화 제외" />
          <AdminStat
              label="마지막 동기화"
              value={timeAgo(summary.lastSync)}
              hint={summary.lastSync ? `${formatKst(summary.lastSync)} KST` : undefined}
              compact
              className="col-span-2 sm:col-span-1"
          />
        </div>

        {/* ── 알림 배너 ── */}
        {banner && (
            <div
                role={banner.tone === 'error' ? 'alert' : 'status'}
                aria-live={banner.tone === 'error' ? 'assertive' : 'polite'}
                className={`mb-4 ${banner.tone === 'error' ? ALERT.error : banner.tone === 'warn' ? ALERT.warn : ALERT.ok}`}
            >
              {banner.msg}
            </div>
        )}

        {/* ── 툴바 ── */}
        <section className={`${CARD} mb-4 flex flex-col gap-3 p-4 lg:flex-row lg:items-center`} aria-label="멤버 검색·필터">
          <AdminSearchInput
              value={search}
              onChange={(v) => { setSearch(v); setPage(1) }}
              placeholder="이름 · 라이엇 ID"
              label="멤버 검색"
              className="lg:w-64"
          />
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="동기화 상태 필터">
            {SYNC_FILTERS.map(([key, label]) => (
                <button
                    key={key}
                    type="button"
                    aria-pressed={syncFilter === key}
                    onClick={() => { setSyncFilter(key); setPage(1) }}
                    className={`${syncFilter === key ? PILL_ACTIVE : PILL} min-h-9 gap-1.5 px-3.5 text-sm`}
                >
                  {label}
                  <span className="tabular-nums opacity-80">{filterCount[key]}</span>
                </button>
            ))}
          </div>
          <select
              value={sortKey}
              onChange={(e) => { setSortKey(e.target.value as SortKey); setPage(1) }}
              aria-label="정렬 기준"
              className={`${INPUT} w-auto! py-2! lg:ml-auto`}
          >
            <option value="stale">오래된 동기화순</option>
            <option value="tier">티어순</option>
            <option value="name">이름순</option>
          </select>
        </section>

        {/* ── 목록 ── */}
        {loading && members.length === 0 ? (
            <SkeletonRows />
        ) : visible.length === 0 ? (
            <EmptyState hint="검색어·필터를 조정하거나 [멤버 관리]에서 추가하세요">표시할 멤버가 없습니다</EmptyState>
        ) : (
            <div className={`transition-opacity ${loading ? 'opacity-60' : ''}`} aria-busy={loading}>
              {/* lg+: 테이블 */}
              <div className={`hidden lg:block ${CARD} overflow-hidden`}>
                <table className={TABLE}>
                  <thead>
                  <tr className="bg-surface-2/60">
                    <th className={TH}>멤버</th>
                    <th className={TH}>라이엇 ID</th>
                    <th className={TH}>롤 솔로랭크</th>
                    <th className={TH}>동기화</th>
                    <th className={TH}>오류</th>
                    <th className={`${TH} text-right`}><span className="sr-only">작업</span></th>
                  </tr>
                  </thead>
                  <tbody>
                  {pageRows.map((m) => (
                      <tr key={m.id} className={TR}>
                        <td className={`${TD} max-w-[200px]`}><MemberCell m={m} /></td>
                        <td className={`${TD} max-w-[200px]`}><RiotId m={m} /></td>
                        <td className={TD}><TierBadge tier={m.lol_tier} rank={m.lol_rank} lp={m.lol_league_points} /></td>
                        <td className={TD}><SyncState m={m} /></td>
                        <td className={`${TD} max-w-[220px]`}>
                          {m.sync_status === 'failed' && m.last_sync_error ? (
                              <span className="block truncate text-xs text-danger-ink" title={m.last_sync_error}>
                                {m.last_sync_error}
                              </span>
                          ) : (
                              <span className="text-xs text-faint" aria-hidden>—</span>
                          )}
                        </td>
                        <td className={`${TD} text-right`}>{renderSyncButton(m)}</td>
                      </tr>
                  ))}
                  </tbody>
                </table>
                <div className="border-t border-line px-5 py-3 text-xs font-medium tabular-nums text-subtle">
                  총 {visible.length}명
                </div>
              </div>

              {/* lg 미만: 카드 리스트 */}
              <ul className="grid gap-3 lg:hidden">
                {pageRows.map((m) => (
                    <li key={m.id} className={`${CARD} space-y-3 p-4`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <MemberCell m={m} />
                          <div className="pl-12"><RiotId m={m} /></div>
                        </div>
                        {renderSyncButton(m)}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                        <TierBadge tier={m.lol_tier} rank={m.lol_rank} lp={m.lol_league_points} />
                        <SyncState m={m} />
                      </div>
                      {m.sync_status === 'failed' && m.last_sync_error && (
                          <div className="break-words text-[11px] text-danger-ink">{m.last_sync_error}</div>
                      )}
                    </li>
                ))}
                <li className="px-1 text-xs font-medium tabular-nums text-subtle">총 {visible.length}명</li>
              </ul>

              <AdminPagination page={safePage} totalPages={totalPages} onChange={setPage} label="멤버 목록 페이지" />
            </div>
        )}
      </div>
  )
}

function SyncIcon({ className }: { className: string }) {
  return (
      <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2.5} strokeLinecap="round" aria-hidden>
        <path d="M4 4v5h5M20 20v-5h-5M4.582 9a8 8 0 0115.356 4M19.418 15a8 8 0 01-15.356-4" />
      </svg>
  )
}
