'use client'

import { useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import {
  createActivityPeriodSelection,
  formatDiscordVoiceDuration,
  getKstTodayDate,
  resolveActivityPeriodSelection,
  type ActivityPeriodPreset,
} from '@/lib/discord/activityHelpers'
import { PILL, PILL_ACTIVE } from '@/lib/ui/styles'
import type { DiscordActivityOverview, DiscordTop5Entry } from '@/types/discordActivity'

export type { DiscordTop5Entry }

type Preset = Extract<ActivityPeriodPreset, 'recent7' | 'thisMonth' | 'lastMonth'>

const PRESETS: { key: Preset; label: string }[] = [
  { key: 'recent7', label: '최근 7일' },
  { key: 'thisMonth', label: '이번 달' },
  { key: 'lastMonth', label: '지난달' },
]

const MEDALS = ['bg-star/25 text-warn-ink', 'bg-surface-2 text-muted', 'bg-warn/15 text-warn-ink']

type Notice = 'login' | 'forbidden' | 'error' | null

function toTop5(overview: DiscordActivityOverview): DiscordTop5Entry[] {
  return overview.members
    .filter((member) => (member.voiceSeconds ?? 0) > 0)
    .sort((a, b) => (b.voiceSeconds ?? 0) - (a.voiceSeconds ?? 0))
    .slice(0, 5)
    .map((member) => ({
      name: member.memberName,
      avatarUrl: member.avatarUrl,
      voiceLabel: formatDiscordVoiceDuration(member.voiceSeconds ?? 0),
    }))
}

/**
 * 대시보드 우측 Discord 음성 TOP5 Island.
 * 초기값은 홈 ISR 이 넘긴 최근 7일 공개 집계(마운트 시 추가 조회 없음).
 * 토글을 바꿀 때만 /api/discord/activity(로그인+승인)를 호출한다 — 홈 page.tsx 는 세션을 읽지 않는다.
 */
export default function DashboardDiscordTop5({ entries: initialEntries }: { entries: DiscordTop5Entry[] }) {
  const [preset, setPreset] = useState<Preset>('recent7')
  const [entries, setEntries] = useState(initialEntries)
  const [label, setLabel] = useState('최근 7일')
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  const seqRef = useRef(0)

  async function choose(next: Preset) {
    if (next === preset && notice === null) return
    const seq = ++seqRef.current
    setPreset(next)
    setNotice(null)
    if (next === 'recent7') {
      setEntries(initialEntries)
      setLabel('최근 7일')
      setLoading(false)
      return
    }
    // KST 고정 계산(브라우저 로컬 타임존 미사용).
    const today = getKstTodayDate()
    const resolved = resolveActivityPeriodSelection(createActivityPeriodSelection(next, today), today)
    if (!resolved.ok) { setNotice('error'); return }
    setLoading(true)
    try {
      const { from, to } = resolved.period
      const res = await fetch(`/api/discord/activity?from=${from}&to=${to}`, { cache: 'no-store' })
      const body = (await res.json().catch(() => null)) as DiscordActivityOverview | null
      if (seq !== seqRef.current) return
      if (res.status === 401) { setNotice('login'); return }
      if (res.status === 403) { setNotice('forbidden'); return }
      if (!res.ok || !body || body.status !== 'ready') { setNotice('error'); return }
      setEntries(toTop5(body))
      setLabel(resolved.label)
    } catch (e) {
      if (seq !== seqRef.current) return
      console.warn('[discord] TOP5 기간 조회 실패', e instanceof Error ? e.message : '오류 발생')
      setNotice('error')
    } finally {
      if (seq === seqRef.current) setLoading(false)
    }
  }

  return (
    <section className="rounded-2xl bg-surface p-5 ring-1 ring-line">
      <div>
        <p className="text-[10px] font-black uppercase tracking-[0.18em] text-brand-ink">{label}</p>
        <h2 className="mt-0.5 text-lg font-black tracking-tight text-fg">Discord 음성 TOP 5</h2>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="TOP5 집계 기간">
        {PRESETS.map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={preset === item.key}
            disabled={loading}
            onClick={() => choose(item.key)}
            className={`${preset === item.key ? PILL_ACTIVE : PILL} min-h-8 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 disabled:opacity-60`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {notice && (
        <p role="status" className="mt-3 text-xs text-muted">
          {notice === 'login' ? (
            <>다른 기간은 로그인한 승인 멤버만 볼 수 있어요. <Link href="/login" className="font-bold text-brand-ink hover:underline">로그인</Link></>
          ) : notice === 'forbidden' ? '다른 기간은 승인된 멤버만 볼 수 있어요.' : '기간별 기록을 불러오지 못했어요.'}
        </p>
      )}

      {loading ? (
        <div aria-busy="true" className="mt-3 animate-pulse space-y-1.5">
          {Array.from({ length: 5 }, (_, index) => <div key={index} className="h-12 rounded-xl bg-surface-2" />)}
        </div>
      ) : entries.length === 0 ? (
        <p className="mt-4 text-sm text-subtle">이 기간 음성 활동 기록이 아직 없어요.</p>
      ) : (
        <ol className="mt-3 space-y-1.5">
          {entries.map((entry, index) => (
            <li key={entry.name + index} className="flex items-center gap-3 rounded-xl border border-line bg-surface-2 px-3 py-2">
              <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-xs font-black tabular-nums ${index < 3 ? MEDALS[index] : 'bg-surface text-subtle'}`}>
                {index + 1}
              </span>
              <div className="relative h-8 w-8 shrink-0 overflow-hidden rounded-full border border-line bg-surface">
                {entry.avatarUrl ? (
                  <Image src={entry.avatarUrl} alt="" fill sizes="32px" className="object-cover" />
                ) : (
                  <span className="flex h-full w-full items-center justify-center text-[11px] font-black text-muted">{entry.name.slice(0, 1)}</span>
                )}
              </div>
              <span className="min-w-0 flex-1 truncate text-sm font-bold text-fg">{entry.name}</span>
              <span className="shrink-0 text-sm font-black tabular-nums text-brand-ink">{entry.voiceLabel}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
