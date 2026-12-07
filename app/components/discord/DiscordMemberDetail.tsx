'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { formatActivityShortDate, formatDiscordVoiceDuration } from '@/lib/discord/activityHelpers'
import type { DiscordMemberDailyDto, DiscordMemberDetailResponse, DiscordVoiceStatesDto } from '@/types/discordActivity'

type ReadyDetail = Extract<DiscordMemberDetailResponse, { status: 'ready' }>

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; detail: ReadyDetail }
  | { kind: 'error'; code: 400 | 401 | 403 | 404 | 'unavailable' | 'network'; message?: string }

// 같은 줄을 다시 펼칠 때 재요청하지 않도록 성공 응답만 모듈 스코프에 캐시한다(서버도 5분 fetch cache).
const CACHE_LIMIT = 40
const detailCache = new Map<string, ReadyDetail>()

function cacheSet(key: string, value: ReadyDetail) {
  if (detailCache.size >= CACHE_LIMIT) {
    const oldest = detailCache.keys().next().value
    if (oldest !== undefined) detailCache.delete(oldest)
  }
  detailCache.set(key, value)
}

function buildUrl(endpoint: string, from: string, to: string): string {
  const separator = endpoint.includes('?') ? '&' : '?'
  return `${endpoint}${separator}from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
}

function count(value: number): string {
  return value.toLocaleString('ko-KR')
}

type Props = {
  /** 상세 API 경로(공개: /api/discord/members/{id}/activity, 관리자: /api/admin/discord-activity/member?memberId=…) */
  endpoint: string
  from: string
  to: string
  /** aria-controls 대상 id */
  id?: string
  /** 음성 상태(마이크 끔·방장 뮤트) 카드·열 표시 — 관리자 화면만 true. 공개 API 는 값 자체를 주지 않는다. */
  showVoiceStates?: boolean
}

/** Discord 활동 멤버 상세(펼침 패널 본문). 마운트(=펼침) 시에만 조회한다. */
export default function DiscordMemberDetail({ endpoint, from, to, id, showVoiceStates = false }: Props) {
  const url = buildUrl(endpoint, from, to)
  // 결과를 url 과 함께 보관하고 렌더에서 파생한다(effect 안 동기 setState 금지).
  const [result, setResult] = useState<{ url: string; state: LoadState } | null>(null)
  const seqRef = useRef(0)
  const cached = detailCache.get(url)
  const state: LoadState = cached
    ? { kind: 'ready', detail: cached }
    : result && result.url === url ? result.state : { kind: 'loading' }

  useEffect(() => {
    if (detailCache.has(url)) return
    const seq = ++seqRef.current
    const controller = new AbortController()
    const settle = (next: LoadState) => {
      if (seq === seqRef.current) setResult({ url, state: next })
    }
    ;(async () => {
      try {
        const res = await fetch(url, { cache: 'no-store', signal: controller.signal })
        const body = (await res.json().catch(() => null)) as DiscordMemberDetailResponse | { error?: string } | null
        if (!res.ok) {
          const message = body && 'error' in body && typeof body.error === 'string' ? body.error : undefined
          const code = res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404 ? res.status : 'unavailable'
          settle({ kind: 'error', code, message })
          return
        }
        if (!body || !('status' in body) || body.status !== 'ready') {
          settle({ kind: 'error', code: 'unavailable' })
          return
        }
        cacheSet(url, body)
        settle({ kind: 'ready', detail: body })
      } catch (e) {
        if (e instanceof Error && e.name === 'AbortError') return
        settle({ kind: 'error', code: 'network', message: e instanceof Error ? e.message : undefined })
      }
    })()
    return () => controller.abort()
  }, [url])

  return (
    <div id={id} className="space-y-4 border-t border-line bg-surface-2/40 px-3 py-4 sm:px-5">
      {state.kind === 'loading' && <DetailSkeleton />}
      {state.kind === 'error' && <DetailError code={state.code} message={state.message} />}
      {state.kind === 'ready' && <DetailBody detail={state.detail} showVoiceStates={showVoiceStates} />}
    </div>
  )
}

function DetailError({ code, message }: { code: Extract<LoadState, { kind: 'error' }>['code']; message?: string }) {
  if (code === 401) {
    return (
      <p className="text-sm text-muted">
        로그인한 승인 멤버만 날짜별 기록을 볼 수 있어요.{' '}
        <Link href="/login" className="font-bold text-brand-ink hover:underline">로그인</Link>
      </p>
    )
  }
  const text =
    code === 403 ? (message ?? '승인된 멤버만 볼 수 있어요.')
      : code === 404 ? '디스코드 연결 정보를 찾을 수 없어요.'
        : code === 400 ? '기간이 올바르지 않아요.'
          : 'Discord 활동 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.'
  return <p role="alert" className="text-sm text-muted">{text}</p>
}

function DetailSkeleton() {
  return (
    <div aria-busy="true" aria-label="불러오는 중" className="animate-pulse space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {Array.from({ length: 6 }, (_, index) => <div key={index} className="h-14 rounded-xl bg-surface-2" />)}
      </div>
      <div className="h-20 rounded-xl bg-surface-2" />
      <div className="h-32 rounded-xl bg-surface-2" />
    </div>
  )
}

function DetailBody({ detail, showVoiceStates }: { detail: ReadyDetail; showVoiceStates: boolean }) {
  const { totals, daily } = detail
  const states = showVoiceStates ? detail.states : null
  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <MiniStat label="음성 시간" value={formatDiscordVoiceDuration(totals.voiceSeconds)} strong />
        <MiniStat label="출석일" value={`${totals.attendanceDays}일`} />
        <MiniStat label="유효 출석일" value={`${totals.qualifiedDays}일`} />
        <MiniStat label="입장 횟수" value={`${count(totals.voiceJoins)}회`} />
        <MiniStat label="음성채팅" value={`${count(totals.voiceMessages)}개`} />
        <MiniStat label="메시지" value={`${count(totals.messages)}개`} />
      </div>

      {showVoiceStates && <VoiceStatesCard voiceSeconds={totals.voiceSeconds} states={states} />}
      <DailyBarChart daily={daily} />
      <DailyList daily={daily} stateColumns={states ? presentStateItems(states) : []} />
    </>
  )
}

function MiniStat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-surface px-3 py-2">
      <p className="truncate text-[10px] font-bold text-muted">{label}</p>
      <p className={`mt-0.5 truncate text-sm font-black tabular-nums ${strong ? 'text-brand-ink' : 'text-fg'}`}>{value}</p>
    </div>
  )
}

function stateLabel(value: number | null): string {
  return value === null ? '—' : formatDiscordVoiceDuration(value)
}

/** 봇이 값을 주는 상태만 표시한다(아직 없는 항목은 숨김). */
const STATE_ITEMS: { key: keyof DiscordVoiceStatesDto; label: string; hint: string }[] = [
  { key: 'muted', label: '마이크 끔', hint: '본인이 직접 마이크를 끈 시간' },
  { key: 'serverMuted', label: '방장 뮤트', hint: '방장(관리자)이 서버 뮤트한 시간' },
  { key: 'deafened', label: '헤드셋 끔', hint: '스피커까지 끈 시간' },
  { key: 'afk', label: 'AFK', hint: 'AFK 채널에 있던 시간' },
  { key: 'streaming', label: '화면공유', hint: '화면 공유·방송한 시간' },
]

function presentStateItems(states: DiscordVoiceStatesDto) {
  return STATE_ITEMS.filter((item) => states[item.key] !== null)
}

function VoiceStatesCard({ voiceSeconds, states }: { voiceSeconds: number; states: DiscordVoiceStatesDto | null }) {
  if (!states) {
    return (
      <p className="rounded-xl border border-dashed border-line px-3 py-3 text-xs text-subtle">
        마이크·헤드셋 시간은 봇이 기록한 날부터 표시돼요.
      </p>
    )
  }
  const items = presentStateItems(states)
  const hasActiveBasis = states.deafened !== null || states.afk !== null
  const active = Math.max(0, voiceSeconds - (states.deafened ?? 0) - (states.afk ?? 0))
  return (
    <div className="rounded-xl border border-line bg-surface p-3">
      <p className="text-xs font-bold text-muted">음성 상태</p>
      <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {items.map((item) => (
          <StateItem key={item.key} label={item.label} value={stateLabel(states[item.key])} hint={item.hint} />
        ))}
        {hasActiveBasis && (
          <StateItem label="실제 활동 추정" value={formatDiscordVoiceDuration(active)} hint="음성 시간 − 헤드셋 끔 − AFK" strong />
        )}
      </dl>
    </div>
  )
}

/** 날짜별 행에 붙일 상태 요약. 예: "마이크 끔 1분 · 방장 뮤트 7초" */
function dailyStatesText(states: DiscordVoiceStatesDto | null, columns: typeof STATE_ITEMS): string {
  return columns.map((item) => `${item.label} ${stateLabel(states?.[item.key] ?? null)}`).join(' · ')
}

function StateItem({ label, value, hint, strong }: { label: string; value: string; hint?: string; strong?: boolean }) {
  return (
    <div className="min-w-0 rounded-lg bg-surface-2 px-3 py-2" title={hint}>
      <dt className="truncate text-[10px] font-bold text-muted">{label}</dt>
      <dd className={`mt-0.5 truncate text-sm font-black tabular-nums ${strong ? 'text-brand-ink' : 'text-fg'}`}>{value}</dd>
    </div>
  )
}

function DailyBarChart({ daily }: { daily: DiscordMemberDailyDto[] }) {
  const max = useMemo(() => daily.reduce((m, day) => Math.max(m, day.voiceSeconds), 0), [daily])
  const labelEvery = Math.max(1, Math.ceil(daily.length / 10))
  const focusable = daily.length <= 62
  const wide = daily.length > 62

  return (
    <div className="rounded-xl border border-line bg-surface p-3">
      <p className="text-xs font-bold text-muted">날짜별 음성 시간</p>
      <div className="mt-2 overflow-x-auto">
        <div
          role="img"
          aria-label={`날짜별 음성 시간 막대그래프, ${daily.length}일, 최대 ${formatDiscordVoiceDuration(max)}`}
          className={`flex h-28 items-end gap-px ${wide ? 'min-w-[720px]' : ''}`}
        >
          {daily.map((day) => {
            const ratio = max > 0 ? day.voiceSeconds / max : 0
            const title = `${formatActivityShortDate(day.date)} · ${formatDiscordVoiceDuration(day.voiceSeconds)}`
            return (
              <div
                key={day.date}
                title={title}
                aria-label={focusable ? title : undefined}
                tabIndex={focusable ? 0 : undefined}
                className="flex h-full min-w-0 flex-1 items-end rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
              >
                <div
                  className={`w-full rounded-t-sm ${day.voiceSeconds > 0 ? 'bg-brand' : 'bg-line'}`}
                  style={{ height: day.voiceSeconds > 0 ? `${Math.max(4, ratio * 100)}%` : '2px' }}
                />
              </div>
            )
          })}
        </div>
        <div className={`mt-1 flex gap-px ${wide ? 'min-w-[720px]' : ''}`} aria-hidden="true">
          {daily.map((day, index) => (
            <span key={day.date} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-[9px] tabular-nums text-subtle">
              {index % labelEvery === 0 ? formatActivityShortDate(day.date) : ''}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

function attendanceText(day: DiscordMemberDailyDto): string {
  if (day.qualified) return '유효'
  if (day.attended) return '출석'
  return '—'
}

function DailyList({ daily, stateColumns }: { daily: DiscordMemberDailyDto[]; stateColumns: typeof STATE_ITEMS }) {
  const showStates = stateColumns.length > 0
  const rows = useMemo(() => [...daily].reverse(), [daily])
  const [showEmpty, setShowEmpty] = useState(false)
  const visible = showEmpty
    ? rows
    : rows.filter((day) => day.voiceSeconds > 0 || day.voiceJoins > 0 || day.messages > 0 || day.voiceMessages > 0 || day.attended)
  const hiddenCount = rows.length - visible.length

  return (
    <div className="rounded-xl border border-line bg-surface">
      <div className="flex items-center justify-between gap-2 px-3 pt-3">
        <p className="text-xs font-bold text-muted">일별 기록 (최신순)</p>
        {(hiddenCount > 0 || showEmpty) && (
          <button
            type="button"
            onClick={() => setShowEmpty((v) => !v)}
            className="rounded-md text-[11px] font-bold text-brand-ink hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
          >
            {showEmpty ? '기록 있는 날만' : `기록 없는 날 ${hiddenCount}일 보기`}
          </button>
        )}
      </div>

      {visible.length === 0 ? (
        <p className="px-3 py-4 text-xs text-subtle">이 기간에 기록이 없어요.</p>
      ) : (
        <>
          <div className="hidden overflow-x-auto sm:block">
            <table className="mt-2 w-full border-collapse text-xs">
              <thead>
                <tr className="text-[10px] uppercase tracking-[0.1em] text-subtle">
                  <th className="px-3 py-2 text-left font-bold">날짜</th>
                  <th className="px-3 py-2 text-right font-bold">입장</th>
                  <th className="px-3 py-2 text-right font-bold">음성 시간</th>
                  {showStates && <th className="px-3 py-2 text-right font-bold">{stateColumns.map((item) => item.label).join(' / ')}</th>}
                  <th className="px-3 py-2 text-right font-bold">음성채팅</th>
                  <th className="px-3 py-2 text-right font-bold">메시지</th>
                  <th className="px-3 py-2 text-right font-bold">출석</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((day) => (
                  <tr key={day.date} className="border-t border-line">
                    <td className="px-3 py-2 font-bold tabular-nums text-fg">{day.date}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted">{count(day.voiceJoins)}회</td>
                    <td className="px-3 py-2 text-right font-black tabular-nums text-brand-ink">{formatDiscordVoiceDuration(day.voiceSeconds)}</td>
                    {showStates && (
                      <td className="px-3 py-2 text-right tabular-nums text-muted">
                        {stateColumns.map((item) => stateLabel(day.states?.[item.key] ?? null)).join(' / ')}
                      </td>
                    )}
                    <td className="px-3 py-2 text-right tabular-nums text-muted">{count(day.voiceMessages)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted">{count(day.messages)}</td>
                    <td className={`px-3 py-2 text-right font-bold ${day.qualified ? 'text-ok-ink' : 'text-muted'}`}>{attendanceText(day)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="mt-2 divide-y divide-line sm:hidden">
            {visible.map((day) => (
              <li key={day.date} className="px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold tabular-nums text-fg">{day.date}</span>
                  <span className="text-xs font-black tabular-nums text-brand-ink">{formatDiscordVoiceDuration(day.voiceSeconds)}</span>
                </div>
                <p className="mt-0.5 text-[11px] text-muted">
                  입장 {count(day.voiceJoins)}회 · 음성채팅 {count(day.voiceMessages)} · 메시지 {count(day.messages)} · {attendanceText(day)}
                  {showStates && ` · ${dailyStatesText(day.states, stateColumns)}`}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
