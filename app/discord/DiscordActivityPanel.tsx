'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import EmptyState from '@/app/components/ui/EmptyState'
import DiscordMemberDetail from '@/app/components/discord/DiscordMemberDetail'
import DiscordPeriodPicker from '@/app/components/discord/DiscordPeriodPicker'
import {
  createActivityPeriodSelection,
  formatDiscordVoiceDuration,
  resolveActivityPeriodSelection,
  type ActivityPeriodSelection,
} from '@/lib/discord/activityHelpers'
import type { DiscordActivityMember, DiscordActivityOverview } from '@/types/discordActivity'

type SortKey = 'voice' | 'days' | 'voiceMessages' | 'messages'

const SORT_LABELS: Record<SortKey, string> = {
  voice: '음성 시간',
  days: '활동일',
  voiceMessages: '음성채팅',
  messages: '메시지',
}

function metric(member: DiscordActivityMember, sortKey: SortKey): number {
  if (!member.hasActivityData) return -1
  if (sortKey === 'voice') return member.voiceSeconds ?? 0
  if (sortKey === 'days') return member.attendanceDays ?? 0
  if (sortKey === 'voiceMessages') return member.voiceMessages ?? 0
  return member.messages ?? 0
}

type FetchNotice = { kind: 'login' | 'forbidden' | 'error'; message?: string } | null

export default function DiscordActivityPanel({ overview: initialOverview }: { overview: DiscordActivityOverview }) {
  // ISR 초기값(최근 30일)의 끝 날짜 = 서버가 계산한 KST 오늘. 클라 로컬 타임존으로 다시 계산하지 않는다.
  const today = initialOverview.to
  const [selection, setSelection] = useState<ActivityPeriodSelection>(() => createActivityPeriodSelection('recent30', today))
  const resolved = useMemo(() => resolveActivityPeriodSelection(selection, today), [selection, today])
  const [overview, setOverview] = useState<DiscordActivityOverview>(initialOverview)
  const [fetching, setFetching] = useState(false)
  const [notice, setNotice] = useState<FetchNotice>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const seqRef = useRef(0)
  const [sortKey, setSortKey] = useState<SortKey>('voice')

  const periodFrom = resolved.ok ? resolved.period.from : null
  const periodTo = resolved.ok ? resolved.period.to : null

  useEffect(() => {
    if (!periodFrom || !periodTo) return
    const seq = ++seqRef.current
    if (periodFrom === initialOverview.from && periodTo === initialOverview.to) {
      setOverview(initialOverview)
      setNotice(null)
      setFetching(false)
      return
    }
    setFetching(true)
    setNotice(null)
    ;(async () => {
      try {
        const res = await fetch(`/api/discord/activity?from=${periodFrom}&to=${periodTo}`, { cache: 'no-store' })
        const body = (await res.json().catch(() => null)) as DiscordActivityOverview | { error?: string } | null
        if (seq !== seqRef.current) return
        if (res.status === 401) { setNotice({ kind: 'login' }); return }
        if (res.status === 403) { setNotice({ kind: 'forbidden' }); return }
        if (!res.ok || !body || !('status' in body)) {
          setNotice({ kind: 'error', message: body && 'error' in body ? body.error : undefined })
          return
        }
        setOverview(body)
        setOpenId(null)
      } catch (e) {
        if (seq !== seqRef.current) return
        setNotice({ kind: 'error', message: e instanceof Error ? e.message : undefined })
      } finally {
        if (seq === seqRef.current) setFetching(false)
      }
    })()
  }, [periodFrom, periodTo, initialOverview])

  // 표시 중인 데이터의 기간(요청 실패 시 이전 기간 데이터가 남아 있을 수 있다).
  const shownDays = Math.round((Date.parse(`${overview.to}T00:00:00Z`) - Date.parse(`${overview.from}T00:00:00Z`)) / 86_400_000) + 1
  const shownIsSelected = resolved.ok && resolved.period.from === overview.from && resolved.period.to === overview.to
  const measuredMembers = overview.members.filter((member) => member.hasActivityData)
  const totalVoiceSeconds = measuredMembers.reduce((sum, member) => sum + (member.voiceSeconds ?? 0), 0)
  const totalMessages = measuredMembers.reduce((sum, member) => sum + (member.messages ?? 0), 0)
  const totalVoiceMessages = measuredMembers.reduce((sum, member) => sum + (member.voiceMessages ?? 0), 0)
  const activeMembers = measuredMembers.filter((member) =>
    (member.voiceSeconds ?? 0) > 0 || (member.attendanceDays ?? 0) > 0 || (member.messages ?? 0) > 0 || (member.voiceMessages ?? 0) > 0,
  ).length

  const sortedMembers = useMemo(() => [...overview.members].sort((a, b) => {
    const difference = metric(b, sortKey) - metric(a, sortKey)
    return difference || a.memberName.localeCompare(b.memberName, 'ko')
  }), [overview.members, sortKey])

  const headerLabel = resolved.ok ? resolved.label : `${overview.from} – ${overview.to}`

  let body: ReactNode
  if (overview.status !== 'ready') {
    body = (
      <EmptyState>
        <span className="block font-bold text-fg">Discord 활동 정보를 불러오지 못했습니다.</span>
        <span className="mt-1 block text-xs">잠시 후 다시 확인해 주세요. 다른 기능은 정상적으로 이용할 수 있습니다.</span>
      </EmptyState>
    )
  } else if (overview.members.length === 0 || measuredMembers.length === 0) {
    body = <EmptyState>이 기간에 승인 멤버와 연결된 Discord 활동 데이터가 없습니다.</EmptyState>
  } else {
    body = (
      <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        <SummaryCard label="총 음성 시간" value={formatDiscordVoiceDuration(totalVoiceSeconds)} />
        <SummaryCard label="활동 멤버" value={`${activeMembers}명`} />
        <SummaryCard label="총 음성채팅" value={`${totalVoiceMessages.toLocaleString('ko-KR')}개`} />
        <SummaryCard label="총 메시지" value={`${totalMessages.toLocaleString('ko-KR')}개`} />
      </div>

      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_18px_52px_-34px_var(--color-shadow)] divide-y divide-line">
        {sortedMembers.map((member, index) => {
          const expanded = openId === member.memberId
          const panelId = `discord-member-detail-${member.memberId}`
          return (
          <div key={member.memberId}>
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={panelId}
            onClick={() => setOpenId(expanded ? null : member.memberId)}
            className={`grid min-h-[72px] w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-surface-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/40 sm:grid-cols-[auto_minmax(0,1fr)_120px_80px_96px_80px] sm:px-4 ${expanded ? 'bg-surface-2' : ''}`}
          >
            <span className="w-6 text-center text-xs font-black tabular-nums text-subtle">{index + 1}</span>
            <div className="flex min-w-0 items-center gap-3">
              <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-full border border-line bg-surface-2">
                {member.avatarUrl ? (
                  <Image src={member.avatarUrl} alt="" fill sizes="36px" className="object-cover" />
                ) : (
                  <span className="flex h-full w-full items-center justify-center text-xs font-black text-muted">{member.memberName.slice(0, 1)}</span>
                )}
              </div>
              <p className="truncate text-sm font-bold text-fg">{member.memberName}</p>
              <span aria-hidden="true" className={`shrink-0 text-[10px] text-subtle transition-transform ${expanded ? 'rotate-180' : ''}`}>▼</span>
            </div>
            {member.hasActivityData ? (
              <>
                <p className="text-right text-sm font-black tabular-nums text-brand-ink">{formatDiscordVoiceDuration(member.voiceSeconds ?? 0)}</p>
                <p className="hidden text-right text-xs font-bold tabular-nums text-muted sm:block">{member.attendanceDays ?? 0}/{shownDays}일</p>
                <p className="hidden text-right text-xs font-bold tabular-nums text-muted sm:block" title="음성채팅">🎙 {(member.voiceMessages ?? 0).toLocaleString('ko-KR')}</p>
                <p className="hidden text-right text-xs font-bold tabular-nums text-muted sm:block" title="메시지">💬 {(member.messages ?? 0).toLocaleString('ko-KR')}</p>
                <p className="col-start-2 col-end-4 text-xs text-muted sm:hidden">활동 {member.attendanceDays ?? 0}/{shownDays}일 · 음성채팅 {(member.voiceMessages ?? 0).toLocaleString('ko-KR')}개 · 메시지 {(member.messages ?? 0).toLocaleString('ko-KR')}개</p>
              </>
            ) : (
              <p className="text-right text-xs font-bold text-faint sm:col-span-4">측정 정보 없음</p>
            )}
          </button>
          {expanded && (
            <DiscordMemberDetail
              id={panelId}
              endpoint={`/api/discord/members/${member.memberId}/activity`}
              from={overview.from}
              to={overview.to}
            />
          )}
          </div>
          )
        })}
      </div>
      </>
    )
  }

  return (
    <section aria-labelledby="discord-activity-heading" className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.18em] text-brand-ink">{headerLabel}</p>
          <h2 id="discord-activity-heading" className="mt-1 text-xl font-black text-fg">Discord 활동</h2>
          <p className="mt-1 text-xs text-muted">
            {overview.from} – {overview.to} · 음성 채널 체류·음성채팅·메시지 기준 · 멤버를 누르면 날짜별 기록
            {fetching && <span className="ml-1 text-subtle">· 불러오는 중…</span>}
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs font-bold text-muted">
          정렬
          <select
            value={sortKey}
            onChange={(event) => setSortKey(event.target.value as SortKey)}
            className="min-h-10 rounded-xl border border-line bg-surface px-3 text-sm font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
          >
            {(Object.keys(SORT_LABELS) as SortKey[]).map((key) => (
              <option key={key} value={key}>{SORT_LABELS[key]}</option>
            ))}
          </select>
        </label>
      </div>

      <DiscordPeriodPicker
        today={today}
        value={selection}
        onChange={setSelection}
        error={resolved.ok ? null : resolved.error}
        disabled={fetching}
      />

      {notice && (
        <p role="status" className="rounded-xl border border-line bg-surface px-3 py-2 text-xs text-muted">
          {notice.kind === 'login' ? (
            <>다른 기간은 로그인한 승인 멤버만 볼 수 있어요. <Link href="/login" className="font-bold text-brand-ink hover:underline">로그인</Link></>
          ) : notice.kind === 'forbidden' ? (
            '다른 기간은 승인된 멤버만 볼 수 있어요.'
          ) : (
            notice.message ?? '선택한 기간을 불러오지 못했어요.'
          )}
          {!shownIsSelected && <span className="ml-1 text-subtle">(현재 {overview.from} – {overview.to} 표시 중)</span>}
        </p>
      )}

      {body}
    </section>
  )
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-line bg-surface px-3 py-3 sm:px-5 sm:py-4">
      <p className="truncate text-[10px] font-bold text-muted sm:text-xs">{label}</p>
      <p className="mt-1 truncate text-sm font-black tabular-nums text-fg sm:text-xl">{value}</p>
    </div>
  )
}
