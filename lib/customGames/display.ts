import type { MouseEvent } from 'react'
import { CREATABLE_GAME_KINDS, QUICK_WINDOW_MS, SCHEDULE_PAST_GRACE_MS, type CreatableGameKind, type GameKind, type GameStatus, type LolMode, type LolPosition } from './constants'

/**
 * 클라이언트 컴포넌트에서도 쓰는 표시 전용 헬퍼.
 * ⚠ server-only 모듈(`./game`)을 import하지 않는다.
 */

/**
 * `<input type="date|time">` 는 우측 아이콘을 눌러야만 피커가 열린다.
 * 입력창 아무 곳이나 클릭해도 열리도록 showPicker() 를 호출한다.
 * showPicker 는 최신 브라우저에만 있고(미지원 시 undefined), 사용자 제스처가 아니거나
 * 숨겨진 입력이면 throw 하므로 옵셔널 호출 + try/catch 로 감싼다.
 * 미지원 브라우저는 기존 아이콘 클릭 동작으로 자연 degrade 된다.
 */
export function openNativePicker(e: MouseEvent<HTMLInputElement>) {
  const input = e.currentTarget
  // ⚠ onMouseDown 으로 연결해야 한다(onClick 아님).
  //   mousedown 은 focus 이전에 발화하므로, 이미 포커스된 입력을 다시 클릭한 경우
  //   (시/분 세그먼트 편집·스피너 조작)에는 activeElement 가 이 입력이라 피커를 재오픈하지 않는다.
  //   매 클릭마다 showPicker() 를 부르면 피커가 닫혔다 다시 열리며 편집을 가로챈다.
  if (document.activeElement === input) return
  try {
    input.showPicker?.()
  } catch {
    // NotAllowedError / InvalidStateError 등은 무시 — 아이콘 클릭으로 폴백
  }
}

/** 'tft'는 레거시 롤체 내전 행 표시용으로만 남는다. */
export const GAME_KIND_LABELS: Record<GameKind, string> = {
  tft: '롤체',
  lol: '롤',
  steam: '스팀',
  etc: '기타',
}

/** 생성 폼 선택지. 롤체(tft)는 더 이상 만들 수 없어 제외한다. */
export const GAME_KIND_OPTIONS: { value: CreatableGameKind; label: string }[] = CREATABLE_GAME_KINDS.map((kind) => ({
  value: kind,
  label: GAME_KIND_LABELS[kind],
}))

/** 롤 모드 한국어 표기 (aram=증바람, rift=협곡) */
export const LOL_MODE_LABELS: Record<LolMode, string> = {
  aram: '증바람',
  rift: '협곡',
}

export function lolModeLabel(mode: string | null | undefined): string {
  return mode && mode in LOL_MODE_LABELS ? LOL_MODE_LABELS[mode as LolMode] : ''
}

/**
 * 롤 내전의 "추가로 보여줄" 모드 배지. 협곡은 롤의 기본 모드라 '롤'과 중복되므로 빈 문자열이다.
 * 기본이 아닌 모드(증바람)만 배지로 노출한다. 배지·칩 렌더는 이 함수가 빈 값이면 생략한다.
 */
export function lolModeBadge(mode: string | null | undefined): string {
  return mode === 'rift' ? '' : lolModeLabel(mode)
}

/** 롤 내전 한 줄 라벨: 협곡(또는 미지정)='롤', 그 외='롤 · 증바람'. 알림·캘린더·상세 정보에서 공용. */
export function lolGameLabel(mode: string | null | undefined): string {
  const badge = lolModeBadge(mode)
  return badge ? `롤 · ${badge}` : '롤'
}

/** 롤 티어별 텍스트 색. /lol 페이지 TIER_STYLES 와 같은 계열을 쓴다. */
// palette: tier — 티어 고유색(화이트리스트). 실버·아이언만 중립 토큰.
const LOL_TIER_TEXT: Record<string, string> = {
  CHALLENGER: 'text-yellow-400',
  GRANDMASTER: 'text-red-400',
  MASTER: 'text-purple-400',
  DIAMOND: 'text-blue-400',
  EMERALD: 'text-emerald-400',
  PLATINUM: 'text-cyan-400',
  GOLD: 'text-amber-400',
  SILVER: 'text-muted',
  BRONZE: 'text-orange-400',
  IRON: 'text-muted',
}

export function lolTierClass(tier: string | null | undefined): string {
  return LOL_TIER_TEXT[(tier ?? '').toUpperCase()] ?? 'text-muted'
}

/** 마스터 이상은 디비전이 없다. */
const LOL_APEX_TIERS = new Set(['CHALLENGER', 'GRANDMASTER', 'MASTER'])

/** 롤 랭크 짧은 표기: "Gold III · 24LP" / 티어 없으면 "언랭". */
export function formatLolRankShort(
  tier: string | null | undefined,
  rank: string | null | undefined,
  lp: number | null | undefined,
): string {
  if (!tier) return '언랭'
  const t = tier.toUpperCase()
  const cap = t.charAt(0) + t.slice(1).toLowerCase()
  const div = LOL_APEX_TIERS.has(t) || !rank ? '' : ` ${rank}`
  return `${cap}${div} · ${lp ?? 0}LP`
}

/** 협곡 포지션 한국어 표기 */
export const POSITION_LABELS: Record<LolPosition, string> = {
  top: '탑',
  jungle: '정글',
  mid: '미드',
  adc: '원딜',
  support: '서폿',
}

export function positionLabel(position: string | null | undefined): string {
  return position && position in POSITION_LABELS ? POSITION_LABELS[position as LolPosition] : ''
}

export function gameKindLabel(kind: string | null | undefined, label: string | null | undefined): string {
  if (kind === 'etc') return label?.trim() || '기타'
  // 스팀은 게임명이 선택적이다. 있으면 게임명을, 없으면 '스팀'을 배지에 쓴다.
  if (kind === 'steam') return label?.trim() || GAME_KIND_LABELS.steam
  if (kind && kind in GAME_KIND_LABELS) return GAME_KIND_LABELS[kind as GameKind]
  return '롤체'
}

/** 스팀 스토어 캡슐 이미지. app/steam/page.tsx 와 동일 규격을 쓴다. */
export function steamCapsuleUrl(appid: number): string {
  // header.jpg 는 capsule_231x87.jpg 보다 커버리지가 넓다(신작 다수가 capsule 404).
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`
}

/** 카카오톡 공유 설명 한 줄: "게임 · KST 일정 · 확정/정원명" */
export function gameShareDescription(gameLabel: string, scheduledAt: string | null | undefined, confirmed: number, capacity: number): string {
  return `${gameLabel} · ${formatKstSchedule(scheduledAt)} · ${confirmed}/${capacity}명`
}

/** 카카오톡 공유 이미지(절대 URL). undefined 면 공유 버튼이 사이트 OG 이미지를 쓴다. */
export function gameShareImageUrl(origin: string, kind: string | null | undefined, steamAppId: number | null | undefined): string | undefined {
  if (kind === 'steam' && steamAppId != null) return steamCapsuleUrl(steamAppId)
  if (kind === 'lol') return `${origin}/custom-games/lol.png`
  return undefined
}

export const GAME_KIND_BADGE: Record<GameKind, string> = {
  tft: 'bg-warn/10 border-warn/20 text-warn-ink',
  lol: 'bg-info/10 border-info/20 text-info-ink',
  steam: 'bg-ok/10 border-ok/20 text-ok-ink',
  etc: 'bg-surface-2 border-line text-muted',
}

export function gameKindBadgeClass(kind: string | null | undefined): string {
  if (kind && kind in GAME_KIND_BADGE) return GAME_KIND_BADGE[kind as GameKind]
  return GAME_KIND_BADGE.tft
}

export const STATUS_LABELS: Record<GameStatus, string> = {
  recruiting: '모집 중',
  in_progress: '진행중',
  ended: '종료',
  cancelled: '취소됨',
}

export const STATUS_BADGE: Record<GameStatus, string> = {
  recruiting: 'bg-brand/10 border-brand/20 text-brand-ink',
  in_progress: 'bg-ok/10 border-ok/20 text-ok-ink',
  ended: 'bg-surface-2 border-line text-muted',
  cancelled: 'bg-danger/10 border-danger/20 text-danger-ink',
}

export function statusLabel(status: string): string {
  return status in STATUS_LABELS ? STATUS_LABELS[status as GameStatus] : status
}

export function statusBadgeClass(status: string): string {
  return status in STATUS_BADGE ? STATUS_BADGE[status as GameStatus] : STATUS_BADGE.ended
}

/**
 * 모집 마감 여부(표시·참가 게이팅용 파생값).
 * status 는 예정 시각이 지나도 자동 전환되지 않는다(자동 전환 크론 없음).
 * recruiting 인데 예정 시각이 이미 지났으면 모집이 닫힌 것으로 보고 "마감"으로 표시하고
 * 참가 버튼을 감춘다. DB status 는 recruiting 그대로 둔다(주최자가 수동 종료 가능).
 */
export function isRecruitClosed(
  status: string,
  scheduledAt: string | null | undefined,
  now: number = Date.now(),
): boolean {
  if (status !== 'recruiting') return false
  const d = toDate(scheduledAt)
  return d ? d.getTime() <= now : false
}

export function effectiveStatusLabel(
  status: string,
  scheduledAt: string | null | undefined,
  now: number = Date.now(),
): string {
  return isRecruitClosed(status, scheduledAt, now) ? '마감' : statusLabel(status)
}

export function effectiveStatusBadgeClass(
  status: string,
  scheduledAt: string | null | undefined,
  now: number = Date.now(),
): string {
  // 마감은 종료와 같은 뉴트럴 톤을 쓴다.
  return isRecruitClosed(status, scheduledAt, now) ? STATUS_BADGE.ended : statusBadgeClass(status)
}

// 표시 타임존은 뷰어 브라우저와 무관하게 항상 KST로 고정한다.
const KST = 'Asia/Seoul'

const SCHEDULE_FMT = new Intl.DateTimeFormat('ko-KR', {
  timeZone: KST,
  month: 'long',
  day: 'numeric',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
})

const SHORT_FMT = new Intl.DateTimeFormat('ko-KR', {
  timeZone: KST,
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

const DATE_INPUT_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: KST,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const TIME_INPUT_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: KST,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function toDate(iso: string | null | undefined): Date | null {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d
}

export function formatKstSchedule(iso: string | null | undefined): string {
  const d = toDate(iso)
  return d ? `${SCHEDULE_FMT.format(d)} (KST)` : '일정 미정'
}

export function formatKstShort(iso: string | null | undefined): string {
  const d = toDate(iso)
  return d ? SHORT_FMT.format(d) : '-'
}

/** `<input type="date">` 값 (KST 기준 YYYY-MM-DD) */
export function toKstDateInput(iso: string | null | undefined): string {
  const d = toDate(iso)
  return d ? DATE_INPUT_FMT.format(d) : ''
}

/** `<input type="time">` 값 (KST 기준 HH:mm) */
export function toKstTimeInput(iso: string | null | undefined): string {
  const d = toDate(iso)
  return d ? TIME_INPUT_FMT.format(d) : ''
}

/**
 * 시작까지 남은 시간(표시 전용): "25분 후" / "3시간 후" / "D-2"(KST 달력일 차).
 * 일정이 없거나 이미 지났으면 null.
 */
export function formatTimeUntil(iso: string | null | undefined, now: number = Date.now()): string | null {
  const d = toDate(iso)
  if (!d) return null
  const diffMs = d.getTime() - now
  if (diffMs <= 0) return null
  const minutes = Math.floor(diffMs / 60_000)
  if (minutes < 60) return `${Math.max(1, minutes)}분 후`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}시간 후`
  const days = Math.round(
    (Date.parse(DATE_INPUT_FMT.format(d)) - Date.parse(DATE_INPUT_FMT.format(new Date(now)))) / 86_400_000,
  )
  return days <= 0 ? `${hours}시간 후` : `D-${days}`
}

export function todayKstDate(): string {
  return DATE_INPUT_FMT.format(new Date())
}

/**
 * '지금 바로'(번개) 파생 판정 — 새 컬럼이 없다.
 * scheduled_at - created_at 이 [-유예, 30분 + 60초] 안이면 번개로 본다.
 * 트레이드오프: 일반 폼으로 30분 이내 일정을 잡아도 번개로 표시되고, 일정 수정 시 분류가 바뀐다(수용).
 */
export function isQuickGame(game: { created_at?: string | null; scheduled_at?: string | null }): boolean {
  const created = toDate(game.created_at)
  const scheduled = toDate(game.scheduled_at)
  if (!created || !scheduled) return false
  const gap = scheduled.getTime() - created.getTime()
  return gap >= -SCHEDULE_PAST_GRACE_MS && gap <= QUICK_WINDOW_MS + 60_000
}

export type QuickGameState = 'live' | 'expired' | null

/**
 * 번개 표시 상태(파생 전용, status UPDATE 없음).
 * live = 모집 중 + 시작 전 / expired = 모집 중 + 시작 시각 경과 + 정원 미달(정원이 찼으면 기존 '마감').
 */
export function quickGameState(
  game: { status: string; created_at?: string | null; scheduled_at?: string | null },
  taken: number,
  capacity: number,
  now: number,
): QuickGameState {
  if (game.status !== 'recruiting' || !isQuickGame(game)) return null
  const scheduled = toDate(game.scheduled_at)
  if (!scheduled) return null
  if (now < scheduled.getTime()) return 'live'
  return taken < capacity ? 'expired' : null
}

/** 번개 카운트다운: "M분 후 시작" / 1분 미만 "S초 후 시작" / 지났으면 null. */
export function formatQuickCountdown(iso: string | null | undefined, now: number): string | null {
  const d = toDate(iso)
  if (!d) return null
  const diff = d.getTime() - now
  if (diff <= 0) return null
  // 59.x초는 ceil 이 60 이 되므로 '1분'으로 보인다("60초 후 시작" 방지).
  const sec = Math.ceil(diff / 1000)
  if (sec < 60) return `${sec}초 후 시작`
  return `${Math.ceil(diff / 60_000)}분 후 시작`
}
