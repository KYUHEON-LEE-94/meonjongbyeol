'use client'

import { useMemo } from 'react'
import {
  ACTIVITY_PRESET_LABELS,
  getKstRecentMonths,
  type ActivityPeriodPreset,
  type ActivityPeriodSelection,
} from '@/lib/discord/activityHelpers'
import { PILL, PILL_ACTIVE } from '@/lib/ui/styles'

const DEFAULT_PRESETS: ActivityPeriodPreset[] = ['recent7', 'recent30', 'thisMonth', 'lastMonth', 'month', 'range']

const FIELD =
  'min-h-10 rounded-xl border border-line bg-surface-2 px-3 text-sm font-bold text-fg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand/40'

type Props = {
  /** KST 오늘(YYYY-MM-DD). 클라이언트 로컬 타임존으로 계산하지 않는다. */
  today: string
  value: ActivityPeriodSelection
  onChange: (next: ActivityPeriodSelection) => void
  presets?: ActivityPeriodPreset[]
  /** 기간 계산 오류(기간 지정 범위 오류 등) */
  error?: string | null
  disabled?: boolean
}

/** Discord 활동 기간 선택(제어 컴포넌트). 기간 환산은 resolveActivityPeriodSelection 이 담당한다. */
export default function DiscordPeriodPicker({ today, value, onChange, presets = DEFAULT_PRESETS, error, disabled }: Props) {
  const months = useMemo(() => getKstRecentMonths(12, today), [today])

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="집계 기간">
        {presets.map((preset) => (
          <button
            key={preset}
            type="button"
            disabled={disabled}
            aria-pressed={value.preset === preset}
            onClick={() => onChange({ ...value, preset })}
            className={`${value.preset === preset ? PILL_ACTIVE : PILL} min-h-9 px-4 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 disabled:opacity-50`}
          >
            {ACTIVITY_PRESET_LABELS[preset]}
          </button>
        ))}
      </div>

      {value.preset === 'month' && (
        <label className="flex items-center gap-2 text-xs font-bold text-muted">
          월
          <select
            value={value.monthKey}
            disabled={disabled}
            onChange={(event) => onChange({ ...value, monthKey: event.target.value })}
            className={FIELD}
          >
            {months.map((month) => (
              <option key={month.key} value={month.key}>{month.label}</option>
            ))}
          </select>
        </label>
      )}

      {value.preset === 'range' && (
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-bold text-muted">
            시작
            <input
              type="date"
              value={value.rangeFrom}
              max={today}
              disabled={disabled}
              onChange={(event) => onChange({ ...value, rangeFrom: event.target.value })}
              className={FIELD}
            />
          </label>
          <label className="flex items-center gap-2 text-xs font-bold text-muted">
            종료
            <input
              type="date"
              value={value.rangeTo}
              max={today}
              disabled={disabled}
              onChange={(event) => onChange({ ...value, rangeTo: event.target.value })}
              className={FIELD}
            />
          </label>
          <span className="text-[11px] text-subtle">최대 366일</span>
        </div>
      )}

      {error && <p role="alert" className="text-xs font-bold text-danger-ink">{error}</p>}
    </div>
  )
}
