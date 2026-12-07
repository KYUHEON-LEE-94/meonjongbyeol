import 'server-only'

import { CHAT_MIN_INTERVAL_MS, CHAT_RATE_MAX, CHAT_RATE_WINDOW_MS } from '@/lib/chat/constants'

/**
 * 멤버별 인메모리 슬라이딩 윈도.
 * ⚠ 서버리스 다중 인스턴스에서는 인스턴스마다 따로 센다 — best-effort 남용 완화일 뿐 엄격한 상한이 아니다.
 */
const hits = new Map<string, number[]>()
const PRUNE_THRESHOLD = 1000

export type RateResult = { ok: true } | { ok: false; retryAfterSec: number }

function prune(now: number) {
  for (const [key, list] of hits) {
    const last = list[list.length - 1]
    if (last === undefined || now - last > CHAT_RATE_WINDOW_MS) hits.delete(key)
  }
}

export function checkChatRate(memberId: string, now: number = Date.now()): RateResult {
  if (hits.size > PRUNE_THRESHOLD) prune(now)

  const recent = (hits.get(memberId) ?? []).filter((t) => now - t < CHAT_RATE_WINDOW_MS)
  const last = recent[recent.length - 1]
  if (last !== undefined && now - last < CHAT_MIN_INTERVAL_MS) {
    hits.set(memberId, recent)
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((CHAT_MIN_INTERVAL_MS - (now - last)) / 1000)) }
  }
  if (recent.length >= CHAT_RATE_MAX) {
    hits.set(memberId, recent)
    const oldest = recent[0]
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((CHAT_RATE_WINDOW_MS - (now - oldest)) / 1000)) }
  }
  recent.push(now)
  hits.set(memberId, recent)
  return { ok: true }
}
