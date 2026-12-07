'use client'

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import {
  createActivityPeriodSelection,
  formatDiscordVoiceDuration,
  resolveActivityPeriodSelection,
  type ActivityPeriodSelection,
} from '@/lib/discord/activityHelpers'
import EmptyState from '@/app/components/ui/EmptyState'
import DiscordMemberDetail from '@/app/components/discord/DiscordMemberDetail'
import DiscordPeriodPicker from '@/app/components/discord/DiscordPeriodPicker'
import { ALERT, BADGE, CARD, TABLE, TD, TH, TR } from '@/lib/ui/styles'
import AdminPageHeader from '../_components/AdminPageHeader'
import AdminStat from '../_components/AdminStat'

type Row = {
  memberId: string | null
  displayName: string
  avatarUrl: string | null
  linked: boolean
  voiceSeconds: number
  voiceJoins: number
  attendanceDays: number
  voiceMessages: number
  messages: number
  inGuild: boolean | null
  hasRole: boolean | null
}
type ApiResult = {
  status: 'ready' | 'unconfigured' | 'unavailable'
  period: { from: string; to: string }
  rows: Row[]
}

type SortKey = 'voice' | 'days' | 'voiceMessages' | 'messages' | 'joins'
type SortDir = 'asc' | 'desc'

// 표 컬럼 = 정렬 키. 헤더를 클릭하면 그 컬럼 기준으로 정렬한다.
const METRIC_COLUMNS: { key: SortKey; label: string; render: (row: Row) => string }[] = [
  { key: 'voice', label: '음성 시간', render: (row) => formatDiscordVoiceDuration(row.voiceSeconds) },
  { key: 'days', label: '활동일', render: (row) => `${row.attendanceDays}일` },
  { key: 'voiceMessages', label: '음성채팅', render: (row) => (row.voiceMessages ?? 0).toLocaleString('ko-KR') },
  { key: 'messages', label: '메시지', render: (row) => row.messages.toLocaleString('ko-KR') },
  { key: 'joins', label: '음성 참여', render: (row) => `${row.voiceJoins}회` },
]

function metricValue(row: Row, key: SortKey): number {
  return key === 'voice' ? row.voiceSeconds : key === 'days' ? row.attendanceDays : key === 'voiceMessages' ? (row.voiceMessages ?? 0) : key === 'messages' ? row.messages : row.voiceJoins
}

export default function DiscordActivityAdminClient({ today }: { today: string }) {
  const [selection, setSelection] = useState<ActivityPeriodSelection>(() => createActivityPeriodSelection('recent7', today))
  const resolved = useMemo(() => resolveActivityPeriodSelection(selection, today), [selection, today])
  const [openKey, setOpenKey] = useState<string | null>(null)
  const seqRef = useRef(0)
  const [sortKey, setSortKey] = useState<SortKey>('voice')
  const [sortDir, setSortDir] = useState<SortDir>('desc')

  function toggleSort(key: SortKey) {
    if (key === sortKey) setSortDir((dir) => (dir === 'desc' ? 'asc' : 'desc'))
    else { setSortKey(key); setSortDir('desc') }
  }

  const [data, setData] = useState<ApiResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const periodFrom = resolved.ok ? resolved.period.from : null
  const periodTo = resolved.ok ? resolved.period.to : null

  const load = useCallback(async () => {
    if (!periodFrom || !periodTo) return
    const seq = ++seqRef.current
    setLoading(true)
    setError(null)
    setOpenKey(null)
    try {
      const res = await fetch(`/api/admin/discord-activity?from=${periodFrom}&to=${periodTo}`, { cache: 'no-store' })
      const body = (await res.json().catch(() => null)) as ApiResult | { error?: string } | null
      if (seq !== seqRef.current) return
      if (!res.ok || !body || !('status' in body)) {
        setError((body && 'error' in body && body.error) || '불러오지 못했습니다.')
        setData(null)
        return
      }
      setData(body)
    } catch (e) {
      if (seq !== seqRef.current) return
      setError(e instanceof Error ? e.message : '오류가 발생했습니다.')
      setData(null)
    } finally {
      if (seq === seqRef.current) setLoading(false)
    }
  }, [periodFrom, periodTo])

  useEffect(() => { load() }, [load])

  const [showInactive, setShowInactive] = useState(false)

  const measured = useMemo(
    () => (data ? data.rows.filter((r) => r.voiceSeconds > 0 || r.attendanceDays > 0 || r.messages > 0 || (r.voiceMessages ?? 0) > 0) : []),
    [data],
  )
  // 서버를 나갔거나 역할이 하나도 없는 유저. 봇이 정보를 안 주면(null) 숨기지 않는다.
  const hiddenCount = useMemo(() => measured.filter(isInactiveMember).length, [measured])

  const rows = useMemo(() => {
    const visible = showInactive ? measured : measured.filter((r) => !isInactiveMember(r))
    return [...visible].sort((a, b) => {
      const diff = metricValue(b, sortKey) - metricValue(a, sortKey)
      const directed = sortDir === 'desc' ? diff : -diff
      return directed || a.displayName.localeCompare(b.displayName, 'ko')
    })
  }, [measured, showInactive, sortKey, sortDir])

  const totals = useMemo(() => rows.reduce(
    (acc, r) => ({ voice: acc.voice + r.voiceSeconds, voiceMessages: acc.voiceMessages + (r.voiceMessages ?? 0), messages: acc.messages + r.messages, active: acc.active + 1 }),
    { voice: 0, voiceMessages: 0, messages: 0, active: 0 },
  ), [rows])

  return (
    <div>
      <AdminPageHeader
        kicker="Discord"
        title="디스코드 활동"
        description="음성 채널 체류 시간·활동일·메시지를 기간별로 집계합니다. (KST 기준)"
      />

      {/* 기간 선택 */}
      <div className={`${CARD} mb-6 space-y-3 p-5`}>
        <DiscordPeriodPicker
          today={today}
          value={selection}
          onChange={setSelection}
          error={resolved.ok ? null : resolved.error}
        />
        {resolved.ok && <p className="text-xs font-bold tabular-nums text-brand-ink">{resolved.label}</p>}
        {hiddenCount > 0 && (
          <label className="flex w-fit cursor-pointer items-center gap-2 text-xs font-bold text-muted">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="h-4 w-4 accent-brand focus-visible:ring-2 focus-visible:ring-brand/40"
            />
            서버를 나갔거나 역할이 없는 유저도 보기 ({hiddenCount}명)
          </label>
        )}
      </div>

      {/* 요약 */}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <AdminStat label="총 음성 시간" value={formatDiscordVoiceDuration(totals.voice)} compact />
        <AdminStat label="활동 멤버" value={`${totals.active}명`} compact />
        <AdminStat label="총 음성채팅" value={`${totals.voiceMessages.toLocaleString('ko-KR')}개`} compact />
        <AdminStat label="총 메시지" value={`${totals.messages.toLocaleString('ko-KR')}개`} compact />
      </div>

      {/* 결과 */}
      {loading ? (
        <EmptyState>불러오는 중…</EmptyState>
      ) : error ? (
        <div role="alert" className={ALERT.error}>{error}</div>
      ) : data && data.status !== 'ready' ? (
        <EmptyState hint="환경변수(DISCORD_ACTIVITY_*) 설정을 확인해 주세요.">Discord 활동 API를 사용할 수 없습니다.</EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState>이 기간에 활동 기록이 없습니다.</EmptyState>
      ) : (
        <div className={`${CARD} overflow-hidden`}>
          <div className="overflow-x-auto">
            <table className={`${TABLE} min-w-[560px]`}>
              <thead>
                <tr className="bg-surface-2/60">
                  <th className={`${TH} w-12 text-center`}>#</th>
                  <th className={TH}>멤버</th>
                  {METRIC_COLUMNS.map((col) => {
                    const activeCol = sortKey === col.key
                    return (
                      <th key={col.key} className={`${TH} text-right`} aria-sort={activeCol ? (sortDir === 'desc' ? 'descending' : 'ascending') : 'none'}>
                        <button
                          type="button"
                          onClick={() => toggleSort(col.key)}
                          className={`ml-auto inline-flex items-center gap-1 rounded-md uppercase tracking-[0.12em] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${activeCol ? 'text-brand-ink' : 'text-subtle hover:text-fg'}`}
                        >
                          {col.label}
                          <span className="text-[9px] leading-none">{activeCol ? (sortDir === 'desc' ? '▼' : '▲') : '↕'}</span>
                        </button>
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const rowKey = row.memberId ?? `unlinked-${index}`
                  const expanded = openKey === rowKey
                  const panelId = `admin-discord-detail-${index}`
                  const toggle = () => setOpenKey(expanded ? null : rowKey)
                  return (
                  <Fragment key={row.memberId ?? row.displayName + index}>
                  <tr className={`${TR} cursor-pointer ${expanded ? 'bg-surface-2' : ''}`} onClick={toggle}>
                    <td className={`${TD} text-center text-xs font-bold tabular-nums text-subtle`}>{index + 1}</td>
                    <td className={TD}>
                      <button
                        type="button"
                        aria-expanded={expanded}
                        aria-controls={panelId}
                        onClick={(event) => { event.stopPropagation(); toggle() }}
                        className="flex w-full min-w-0 items-center gap-2.5 rounded-lg text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
                      >
                        <div className="relative h-8 w-8 shrink-0 overflow-hidden rounded-full bg-surface-2">
                          {row.avatarUrl ? <Image src={row.avatarUrl} alt="" fill sizes="32px" className="object-cover" /> : <span className="flex h-full w-full items-center justify-center text-[11px] font-black text-muted">{row.displayName.slice(0, 1)}</span>}
                        </div>
                        <span className="min-w-0 truncate text-sm font-bold text-fg">{row.displayName}</span>
                        {!row.linked && <span className={`${BADGE.neutral} shrink-0`}>미연결</span>}
                        <span aria-hidden="true" className={`ml-auto shrink-0 text-[10px] text-subtle transition-transform ${expanded ? 'rotate-180' : ''}`}>▼</span>
                      </button>
                    </td>
                    {METRIC_COLUMNS.map((col) => (
                      <td key={col.key} className={`${TD} text-right tabular-nums ${sortKey === col.key ? 'text-sm font-black text-brand-ink' : 'text-xs font-bold text-muted'}`}>
                        {col.render(row)}
                      </td>
                    ))}
                  </tr>
                  {expanded && (
                    <tr>
                      <td colSpan={2 + METRIC_COLUMNS.length} className="p-0">
                        {row.memberId && data ? (
                          <DiscordMemberDetail
                            id={panelId}
                            endpoint={`/api/admin/discord-activity/member?memberId=${row.memberId}`}
                            from={data.period.from}
                            to={data.period.to}
                            showVoiceStates
                          />
                        ) : (
                          <p id={panelId} className="border-t border-line bg-surface-2/40 px-5 py-4 text-sm text-muted">
                            사이트에 연결된 멤버만 상세를 볼 수 있어요.
                          </p>
                        )}
                      </td>
                    </tr>
                  )}
                  </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {data?.status === 'ready' && !loading && !error && (
        <p className="mt-3 text-right text-[11px] tabular-nums text-subtle">집계 기간 {data.period.from} ~ {data.period.to}</p>
      )}
    </div>
  )
}

/** 서버를 나갔거나(in_guild=false) 역할이 하나도 없는 유저. 정보가 없으면(null) false. */
function isInactiveMember(row: Row): boolean {
  return row.inGuild === false || row.hasRole === false
}
