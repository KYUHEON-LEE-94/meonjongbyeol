'use client'

import { FormEvent, useState, useEffect, useCallback, useMemo } from 'react'
import type { MemberStatus } from '@/types/supabase'
import {
  MEMBER_NAME_MAX,
  RIOT_GAME_NAME_MAX,
  RIOT_TAGLINE_MAX,
  REJECTED_REASON_MAX,
} from '@/lib/members/memberInput'
import { resolveAvatarUrl } from '@/lib/members/avatar'
import EmptyState from '@/app/components/ui/EmptyState'
import MemberAvatar from '@/app/components/MemberAvatar'
import {
  ALERT, BADGE, BADGE_DOT, BTN_DANGER, BTN_NEUTRAL, BTN_PRIMARY, BTN_SM_PRIMARY, BTN_SM_WARN,
  CARD, HINT, INPUT, LABEL, PILL, PILL_ACTIVE, TABLE, TD, TH, TR,
} from '@/lib/ui/styles'
import AdminPageHeader from '../../_components/AdminPageHeader'
import AdminStat from '../../_components/AdminStat'
import AdminSearchInput from '../../_components/AdminSearchInput'
import AdminPagination, { ADMIN_PAGE_SIZE } from '../../_components/AdminPagination'
import RowMenu, { type RowMenuItem } from '../../_components/RowMenu'
import { formatKst } from '../../_components/adminTime'
import MemberAccountsModal from './MemberAccountsModal'

function Field({
                 label, hint, children,
               }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
      <div className="space-y-1.5">
        <label className={LABEL}>{label}</label>
        {children}
        {hint && <p className="text-[11px] text-subtle">{hint}</p>}
      </div>
  )
}

const inputCls = INPUT

type MemberListItem = {
  id: string
  member_name: string
  /** 스팀만으로 가입한 멤버는 null */
  riot_game_name: string | null
  riot_tagline: string | null
  steam_persona?: string | null
  has_steam?: boolean
  status: MemberStatus
  rejected_reason: string | null
  requested_at: string | null
  approved_at: string | null
  created_at: string
  last_synced_at: string | null
  login_linked: boolean
  discord_registered: boolean
  discord_avatar_url: string | null
  /** 마이그레이션 미적용 환경에서는 빈 배열. 대표 계정이 항상 첫 번째. */
  riot_accounts: {
    id: string
    account_no: number
    is_primary: boolean
    riot_game_name: string
    riot_tagline: string
  }[]
}

type Tab = 'all' | MemberStatus
type SortKey = 'recent' | 'oldest' | 'name'

const STATUS_BADGE: Record<MemberStatus, { label: string; cls: string }> = {
  pending: { label: '대기', cls: BADGE.warn },
  approved: { label: '승인', cls: BADGE.ok },
  rejected: { label: '거절', cls: BADGE.danger },
  withdrawn: { label: '탈퇴', cls: BADGE.neutral },
}

const TABS: [Tab, string][] = [['all', '전체'], ['pending', '대기'], ['approved', '승인'], ['rejected', '거절'], ['withdrawn', '탈퇴']]

const DELETE_WARNING = [
  '랭크 히스토리 그래프',
  '내전 참가·팀·결과 기록',
  '해당 멤버의 매치 참가 데이터',
]

const requestedOf = (m: MemberListItem) => m.requested_at ?? m.created_at

function LoginBadge({ m }: { m: MemberListItem }) {
  if (m.login_linked) return <span className={BADGE.info}>로그인 연결</span>
  if (m.discord_registered) return <span className={BADGE.brand}>Discord 사전등록</span>
  return <span className={BADGE.neutral}>미로그인</span>
}

function SteamIcon() {
  return (
      <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <rect x="2" y="6" width="20" height="12" rx="4" />
        <path d="M7 10v4M5 12h4M15.5 11h.01M17.5 13h.01" />
      </svg>
  )
}

function MemberIdentity({ m }: { m: MemberListItem }) {
  return (
      <div className="flex min-w-0 items-center gap-3">
        <MemberAvatar
            src={m.login_linked ? resolveAvatarUrl(m) : null}
            name={m.member_name}
            size={40}
            className="h-10 w-10 shrink-0 rounded-full bg-surface-2 text-sm font-bold text-subtle"
        />
        <div className="min-w-0">
          <div className="truncate font-bold text-fg">{m.member_name}</div>
          <div className="mt-1"><LoginBadge m={m} /></div>
        </div>
      </div>
  )
}

function AccountSummary({ m }: { m: MemberListItem }) {
  const primary = m.riot_accounts[0]
  const riotName = primary?.riot_game_name ?? m.riot_game_name
  const riotTag = primary?.riot_tagline ?? m.riot_tagline
  const subs = m.riot_accounts.slice(1)
  return (
      <div className="min-w-0 space-y-1 text-xs">
        <div className="flex min-w-0 items-center gap-1.5">
          {riotName ? (
              <span className="truncate font-semibold text-fg">
                {riotName}<span className="text-subtle">#{riotTag}</span>
              </span>
          ) : (
              <span className="text-subtle">라이엇 미등록</span>
          )}
          {subs.length > 0 && (
              <span
                  className={BADGE.neutral}
                  title={subs.map((a) => `${a.riot_game_name}#${a.riot_tagline}`).join(', ')}
              >
                +{subs.length}
              </span>
          )}
        </div>
        {m.has_steam && (
            <div className="flex min-w-0 items-center gap-1.5 text-muted" title="스팀 연결됨">
              <SteamIcon />
              <span className="truncate">{m.steam_persona ?? '연결됨'}</span>
            </div>
        )}
      </div>
  )
}

function StatusCell({ m }: { m: MemberListItem }) {
  return (
      <div className="min-w-0">
        <span className={STATUS_BADGE[m.status].cls}>{STATUS_BADGE[m.status].label}</span>
        {m.status === 'rejected' && m.rejected_reason && (
            <div className="mt-1 max-w-[180px] truncate text-[11px] text-danger-ink" title={m.rejected_reason}>
              {m.rejected_reason}
            </div>
        )}
      </div>
  )
}

function DateCell({ m }: { m: MemberListItem }) {
  return (
      <div className="space-y-0.5 whitespace-nowrap text-xs tabular-nums text-muted">
        <div title={formatKst(requestedOf(m))}><span className="text-subtle">요청</span> {formatKst(requestedOf(m), false)}</div>
        {m.approved_at && (
            <div title={formatKst(m.approved_at)}><span className="text-subtle">승인</span> {formatKst(m.approved_at, false)}</div>
        )}
      </div>
  )
}

function SkeletonRows() {
  return (
      <div className={`${CARD} space-y-1 p-3`} aria-busy="true" aria-label="멤버 목록 불러오는 중">
        {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex items-center gap-3 px-2 py-3">
              <div className="skeleton h-10 w-10 shrink-0 rounded-full" />
              <div className="flex-1 space-y-2">
                <div className="skeleton h-3 w-1/3 rounded-full" />
                <div className="skeleton h-3 w-1/2 rounded-full" />
              </div>
              <div className="skeleton hidden h-8 w-24 rounded-xl sm:block" />
            </div>
        ))}
      </div>
  )
}

export default function AdminMemberControlPage() {
  const [members, setMembers] = useState<MemberListItem[]>([])
  const [listLoaded, setListLoaded] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [tab, setTab] = useState<Tab>('pending')
  const [sortKey, setSortKey] = useState<SortKey>('recent')
  const [page, setPage] = useState(1)

  const [editingId, setEditingId] = useState<string | null>(null)
  // 수정 대상이 라이엇 미등록(스팀만 가입)이면 라이엇 입력은 선택이다. 서버 update 라우트와 같은 기준(members 캐시).
  const [riotOptional, setRiotOptional] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)

  const [memberName, setMemberName] = useState('')
  const [riotGameName, setRiotGameName] = useState('')
  const [riotTagline, setRiotTagline] = useState('')

  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // 삭제 확인 모달
  const [deleteTarget, setDeleteTarget] = useState<MemberListItem | null>(null)
  const [confirmName, setConfirmName] = useState('')

  // 라이엇 계정·스팀 관리 모달
  const [accountsTarget, setAccountsTarget] = useState<MemberListItem | null>(null)

  const loadMembers = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/members')
      const body = await res.json().catch(() => ({}))
      if (!res.ok || !body.ok) throw new Error(body.message ?? '목록을 불러오지 못했습니다.')
      setMembers(body.members as MemberListItem[])
    } catch (e) {
      setError(e instanceof Error ? e.message : '목록을 불러오지 못했습니다.')
    } finally {
      setListLoaded(true)
    }
  }, [])

  useEffect(() => { loadMembers() }, [loadMembers])

  const resetForm = () => {
    setEditingId(null)
    setRiotOptional(false)
    setMemberName('')
    setRiotGameName('')
    setRiotTagline('')
  }

  const openCreateForm = () => {
    resetForm()
    setFormOpen(true)
  }

  const closeForm = () => {
    if (loading) return
    setFormOpen(false)
    resetForm()
  }

  const handleEditStart = (m: MemberListItem) => {
    setEditingId(m.id)
    setRiotOptional(!m.riot_game_name || !m.riot_tagline)
    setMemberName(m.member_name)
    setRiotGameName(m.riot_game_name ?? '')
    setRiotTagline(m.riot_tagline ?? '')
    setFormOpen(true)
  }

  const runAction = async (id: string, fn: () => Promise<Response>, successMsg: string) => {
    setBusyId(id)
    setMessage(null)
    setError(null)
    try {
      const res = await fn()
      const body = await res.json().catch(() => ({}))
      if (!res.ok || !body.ok) throw new Error(body.message ?? '작업에 실패했습니다.')
      setMessage(body.message ?? successMsg)
      await loadMembers()
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : '작업에 실패했습니다.')
      return false
    } finally {
      setBusyId(null)
    }
  }

  const handleApprove = (m: MemberListItem) =>
      runAction(
          m.id,
          () => fetch(`/api/admin/members/${m.id}/approve`, { method: 'POST' }),
          '승인했습니다.',
      )

  const handleReject = (m: MemberListItem) => {
    const reason = window.prompt(`"${m.member_name}" 신청을 거절합니다. 사유를 입력해주세요.`, '')
    if (reason === null) return
    if (reason.length > REJECTED_REASON_MAX) {
      setError(`거절 사유는 ${REJECTED_REASON_MAX}자 이하여야 합니다.`)
      return
    }
    return runAction(
        m.id,
        () =>
            fetch(`/api/admin/members/${m.id}/reject`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ reason }),
            }),
        '거절했습니다.',
    )
  }

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return
    const target = deleteTarget
    const success = await runAction(
        target.id,
        () =>
            fetch(`/api/admin/members/${target.id}`, {
              method: 'DELETE',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ confirmName }),
            }),
        '삭제했습니다.',
    )
    if (success) {
      if (editingId === target.id) resetForm()
      setDeleteTarget(null)
      setConfirmName('')
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setMessage(null)
    setError(null)

    try {
      const endpoint = editingId ? `/api/admin/members/update` : `/api/admin/members/create`
      const payload = editingId
          ? { id: editingId, member_name: memberName, riot_game_name: riotGameName, riot_tagline: riotTagline }
          : { member_name: memberName, riot_game_name: riotGameName, riot_tagline: riotTagline }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      const body = await res.json().catch(() => ({}))
      if (!res.ok || !body.ok) throw new Error(body.message ?? '작업에 실패했습니다.')

      // Riot ID가 바뀌었을 수 있으므로 동기화 시도 (실패해도 등록/수정은 유효).
      // 라이엇 없이 이름만 바꾼 경우(스팀만 가입 멤버)는 동기화 대상이 아니다.
      const riotFilled = riotGameName.trim() !== '' || riotTagline.trim() !== ''
      const targetId = editingId || body.memberId
      if (riotFilled) {
        await fetch(`/api/members/${targetId}/sync`, { method: 'POST' }).catch(() => null)
      }

      setMessage(editingId ? '정보가 수정되었습니다.' : '멤버가 등록되었습니다.')
      resetForm()
      setFormOpen(false)
      await loadMembers()
    } catch (e) {
      setError(e instanceof Error ? e.message : '작업에 실패했습니다.')
    } finally {
      setLoading(false)
    }
  }

  // 등록/수정 모달 Esc 닫기
  useEffect(() => {
    if (!formOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        setFormOpen(false)
        setEditingId(null)
        setRiotOptional(false)
        setMemberName('')
        setRiotGameName('')
        setRiotTagline('')
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [formOpen, loading])

  const pendingCount = useMemo(() => members.filter((m) => m.status === 'pending').length, [members])
  const statusCounts = useMemo(
      () => ({
        approved: members.filter((m) => m.status === 'approved').length,
        rejected: members.filter((m) => m.status === 'rejected').length,
        withdrawn: members.filter((m) => m.status === 'withdrawn').length,
      }),
      [members],
  )
  const tabCount: Record<Tab, number> = {
    all: members.length,
    pending: pendingCount,
    approved: statusCounts.approved,
    rejected: statusCounts.rejected,
    withdrawn: statusCounts.withdrawn,
  }

  const visibleMembers = useMemo(() => {
    const base = tab === 'all' ? members : members.filter((m) => m.status === tab)
    const term = searchTerm.trim().toLowerCase()
    const filtered = term
        ? base.filter((m) =>
            m.member_name.toLowerCase().includes(term)
            || (m.riot_game_name ?? '').toLowerCase().includes(term)
            || m.riot_accounts.some((a) => a.riot_game_name.toLowerCase().includes(term))
            || (m.steam_persona ?? '').toLowerCase().includes(term))
        : base
    return [...filtered].sort((a, b) => {
      if (sortKey === 'name') return a.member_name.localeCompare(b.member_name, 'ko')
      const diff = requestedOf(b).localeCompare(requestedOf(a))
      return sortKey === 'recent' ? diff : -diff
    })
  }, [members, tab, searchTerm, sortKey])

  const totalPages = Math.max(1, Math.ceil(visibleMembers.length / ADMIN_PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pageMembers = visibleMembers.slice((safePage - 1) * ADMIN_PAGE_SIZE, safePage * ADMIN_PAGE_SIZE)

  const menuItems = (m: MemberListItem): RowMenuItem[] => [
    ...(m.status === 'rejected' || m.status === 'withdrawn'
        ? [{ label: '다시 승인', onSelect: () => { handleApprove(m) }, disabled: busyId === m.id }]
        : []),
    { label: '계정 관리', onSelect: () => setAccountsTarget(m) },
    { label: '정보 수정', onSelect: () => handleEditStart(m) },
    { label: '추방', tone: 'danger', onSelect: () => { setDeleteTarget(m); setConfirmName('') }, disabled: busyId === m.id },
  ]

  const renderActions = (m: MemberListItem) => (
      <div className="flex shrink-0 items-center justify-end gap-1.5">
        {m.status === 'pending' && (
            <>
              <button
                  type="button"
                  onClick={() => handleApprove(m)}
                  disabled={busyId === m.id}
                  className={BTN_SM_PRIMARY}
              >
                승인
              </button>
              <button
                  type="button"
                  onClick={() => handleReject(m)}
                  disabled={busyId === m.id}
                  className={BTN_SM_WARN}
              >
                거절
              </button>
            </>
        )}
        <RowMenu label={`${m.member_name} 더보기`} items={menuItems(m)} />
      </div>
  )

  const emptyText = searchTerm.trim()
      ? `'${searchTerm.trim()}'에 맞는 멤버가 없습니다.`
      : tab === 'pending' ? '대기 중인 신청이 없습니다.' : '표시할 멤버가 없습니다.'

  return (
      <div>
        <AdminPageHeader
            kicker="Members"
            title="멤버 관리"
            description="가입 신청을 승인·거절하고, 멤버를 직접 등록·수정·추방합니다."
            action={
              <button type="button" onClick={openCreateForm} className={BTN_PRIMARY}>
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2.5} strokeLinecap="round" aria-hidden>
                  <path d="M12 5v14M5 12h14" />
                </svg>
                멤버 추가
              </button>
            }
        />

        {/* ── 요약 ── */}
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <AdminStat label="전체 멤버" value={members.length} />
          <AdminStat
              label="승인 대기"
              value={pendingCount}
              tone={pendingCount > 0 ? 'warn' : undefined}
              hint={pendingCount > 0 ? '확인이 필요한 신청이 있습니다' : undefined}
              className={pendingCount > 0 ? 'ring-1 ring-warn/30' : ''}
          />
          <AdminStat label="승인" value={statusCounts.approved} tone="ok" />
          <AdminStat label="거절" value={statusCounts.rejected} tone={statusCounts.rejected > 0 ? 'danger' : undefined} />
        </div>

        {(message || error) && (
            <div className="mb-4 space-y-2">
              {message && <div role="status" className={ALERT.ok}>{message}</div>}
              {error && !formOpen && <div role="alert" className={ALERT.error}>{error}</div>}
            </div>
        )}

        {/* ── 툴바 ── */}
        <section className={`${CARD} mb-4 flex flex-col gap-3 p-4 lg:flex-row lg:items-center`} aria-label="멤버 검색·필터">
          <AdminSearchInput
              value={searchTerm}
              onChange={(v) => { setSearchTerm(v); setPage(1) }}
              placeholder="이름 · 라이엇 ID · 스팀 페르소나"
              label="멤버 검색"
              className="lg:w-72"
          />
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="멤버 상태">
            {TABS.map(([key, label]) => (
                <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={tab === key}
                    onClick={() => { setTab(key); setPage(1) }}
                    className={`${tab === key ? PILL_ACTIVE : PILL} min-h-9 gap-1.5 px-3.5 text-sm`}
                >
                  {key === 'pending' && pendingCount > 0 && tab !== key && <span className={BADGE_DOT} aria-hidden />}
                  {label}
                  <span className="tabular-nums opacity-80">{tabCount[key]}</span>
                </button>
            ))}
          </div>
          <select
              value={sortKey}
              onChange={(e) => { setSortKey(e.target.value as SortKey); setPage(1) }}
              aria-label="정렬 기준"
              className={`${INPUT} w-auto! py-2! lg:ml-auto`}
          >
            <option value="recent">최근 요청순</option>
            <option value="oldest">오래된 요청순</option>
            <option value="name">이름순</option>
          </select>
        </section>

        {/* ── 목록 ── */}
        {!listLoaded ? (
            <SkeletonRows />
        ) : visibleMembers.length === 0 ? (
            <EmptyState
                hint={tab === 'pending' && !searchTerm.trim() ? '새 가입 신청이 오면 여기에 표시됩니다' : undefined}
            >
              {emptyText}
            </EmptyState>
        ) : (
            <>
              {/* lg+: 테이블 */}
              <div className={`hidden lg:block ${CARD} overflow-hidden`}>
                <table className={TABLE}>
                  <thead>
                  <tr className="bg-surface-2/60">
                    <th className={TH}>멤버</th>
                    <th className={TH}>계정</th>
                    <th className={TH}>상태</th>
                    <th className={TH}>요청 · 승인</th>
                    <th className={`${TH} text-right`}><span className="sr-only">작업</span></th>
                  </tr>
                  </thead>
                  <tbody>
                  {pageMembers.map((m) => (
                      <tr key={m.id} className={TR}>
                        <td className={`${TD} max-w-[220px]`}><MemberIdentity m={m} /></td>
                        <td className={`${TD} max-w-[240px]`}><AccountSummary m={m} /></td>
                        <td className={TD}><StatusCell m={m} /></td>
                        <td className={TD}><DateCell m={m} /></td>
                        <td className={TD}>{renderActions(m)}</td>
                      </tr>
                  ))}
                  </tbody>
                </table>
                <div className="border-t border-line px-5 py-3 text-xs font-medium tabular-nums text-subtle">
                  총 {visibleMembers.length}명
                </div>
              </div>

              {/* lg 미만: 카드 리스트 */}
              <ul className="grid gap-3 lg:hidden">
                {pageMembers.map((m) => (
                    <li key={m.id} className={`${CARD} space-y-3 p-4`}>
                      <div className="flex items-start justify-between gap-3">
                        <MemberIdentity m={m} />
                        <StatusCell m={m} />
                      </div>
                      <AccountSummary m={m} />
                      <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
                        <DateCell m={m} />
                        {renderActions(m)}
                      </div>
                    </li>
                ))}
                <li className="px-1 text-xs font-medium tabular-nums text-subtle">총 {visibleMembers.length}명</li>
              </ul>

              <AdminPagination page={safePage} totalPages={totalPages} onChange={setPage} label="멤버 목록 페이지" />
            </>
        )}

        {/* ── 등록/수정 모달 ── */}
        {formOpen && (
            <div
                className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
                role="dialog"
                aria-modal="true"
                aria-labelledby="member-form-title"
                onClick={(e) => { if (e.target === e.currentTarget) closeForm() }}
            >
              <form
                  onSubmit={handleSubmit}
                  className="max-h-[90dvh] w-full max-w-md space-y-5 overflow-y-auto rounded-3xl bg-panel p-6 shadow-[0_24px_64px_-28px_var(--color-shadow)]"
              >
                <div>
                  <h3 id="member-form-title" className="text-lg font-black text-fg">
                    {editingId ? '멤버 정보 수정' : '새 멤버 등록'}
                  </h3>
                  <p className={`mt-1 ${HINT}`}>
                    {editingId
                        ? riotOptional
                            ? '라이엇 미등록 멤버입니다. 라이엇 ID를 비워 두면 이름만 변경됩니다. 스팀은 더보기 메뉴의 \'계정 관리\'에서 관리하세요'
                            : '대표 라이엇 계정과 이름을 변경합니다. 부계정과 스팀은 더보기 메뉴의 \'계정 관리\'에서 관리하세요'
                        : '관리자가 등록한 멤버는 즉시 승인 상태가 됩니다'}
                  </p>
                </div>
                {error && <div role="alert" className={ALERT.error}>{error}</div>}
                <Field label="단톡방 아이디">
                  <input type="text" value={memberName} maxLength={MEMBER_NAME_MAX} autoFocus
                         onChange={(e) => setMemberName(e.target.value)} className={inputCls} required />
                </Field>
                <Field label={riotOptional ? '라이엇 게임명 (선택)' : '라이엇 게임명'}>
                  <input type="text" value={riotGameName} maxLength={RIOT_GAME_NAME_MAX}
                         onChange={(e) => setRiotGameName(e.target.value)} className={inputCls}
                         required={!riotOptional || riotTagline.trim() !== ''} />
                </Field>
                <Field label={riotOptional ? '태그라인 (선택)' : '태그라인'} hint="영문/숫자 2~10자">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-subtle">#</span>
                    <input type="text" value={riotTagline} maxLength={RIOT_TAGLINE_MAX}
                           onChange={(e) => setRiotTagline(e.target.value)} className={inputCls}
                           required={!riotOptional || riotGameName.trim() !== ''} />
                  </div>
                </Field>

                <div className="flex gap-2 pt-1">
                  <button type="button" onClick={closeForm} disabled={loading} className={`${BTN_NEUTRAL} flex-1`}>
                    취소
                  </button>
                  <button type="submit" disabled={loading} className={`${BTN_PRIMARY} flex-1`}>
                    {loading ? '처리 중...' : editingId ? '정보 수정하기' : '멤버 등록하기'}
                  </button>
                </div>
              </form>
            </div>
        )}

        {accountsTarget && (
            <MemberAccountsModal
                memberId={accountsTarget.id}
                memberName={accountsTarget.member_name}
                onClose={(changed) => {
                  setAccountsTarget(null)
                  if (changed) loadMembers()
                }}
            />
        )}

        {/* ── 추방 확인 모달 ── */}
        {deleteTarget && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="delete-member-title">
              <div className="w-full max-w-md rounded-3xl bg-panel p-6 shadow-[0_24px_64px_-28px_var(--color-shadow)]">
                <h3 id="delete-member-title" className="text-lg font-black text-fg">멤버 추방</h3>
                <p className="mt-2 text-sm text-muted">
                  <span className="font-bold text-fg">{deleteTarget.member_name}</span> 멤버를 완전히 삭제합니다.
                  이 작업은 <span className="font-bold text-danger-ink">되돌릴 수 없습니다.</span>
                </p>

                <div className="mt-4 rounded-2xl bg-danger/8 p-4">
                  <div className="text-xs font-bold text-danger-ink">함께 삭제되는 데이터</div>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-danger-ink">
                    {DELETE_WARNING.map((w) => <li key={w}>{w}</li>)}
                  </ul>
                  <div className="mt-3 text-[11px] text-muted">
                    명예의 전당 시즌 기록은 이름 스냅샷으로 보존됩니다.
                  </div>
                </div>

                <div className="mt-5 space-y-1.5">
                  <label className={LABEL}>
                    확인을 위해 멤버명을 입력하세요
                  </label>
                  <input
                      type="text"
                      value={confirmName}
                      onChange={(e) => setConfirmName(e.target.value)}
                      placeholder={deleteTarget.member_name}
                      className={inputCls}
                  />
                </div>

                <div className="mt-5 flex gap-2">
                  <button
                      type="button"
                      onClick={() => { setDeleteTarget(null); setConfirmName('') }}
                      className={`${BTN_NEUTRAL} flex-1`}
                  >
                    취소
                  </button>
                  <button
                      type="button"
                      onClick={handleDeleteConfirm}
                      disabled={confirmName !== deleteTarget.member_name || busyId === deleteTarget.id}
                      className={`${BTN_DANGER} flex-1`}
                  >
                    {busyId === deleteTarget.id ? '삭제 중...' : '영구 삭제'}
                  </button>
                </div>
              </div>
            </div>
        )}

      </div>
  )
}
