'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabaseClient } from '@/lib/supabase'
import { CHAT_EVENT, CHAT_HISTORY_LIMIT, CHAT_TOPIC } from '@/lib/chat/constants'
import { parseChatMessage, parsePresenceState, type ChatMe, type ChatMessage, type ChatPresence } from '@/lib/chat/types'

/**
 * 사이트 전역 휘발성 채팅 — Realtime **private** 채널 `site-chat` 생명주기.
 *
 * - 수신: broadcast(서버 REST broadcast 만 보낸다) + presence. 인가는 realtime.messages RLS(approved 멤버).
 * - 발송: `POST /api/chat` 만. 클라이언트 broadcast 는 RLS 가 막으므로 시도하지 않는다.
 * - 메시지는 메모리에만 최근 CHAT_HISTORY_LIMIT 개. localStorage·sessionStorage 에 저장하지 않는다.
 * - join 실패 시 realtime-js 가 무한 rejoin 하므로 CHANNEL_ERROR/TIMED_OUT 은 즉시 removeChannel 하고 직접 백오프한다.
 *   권한 거부(SQL 미적용·미승인)는 재시도 없이 'unavailable' — 다시 시도 버튼만.
 * - topic 이 고정이라 leaving 중 채널 재사용(R1)을 막기 위해 useGamePresence 와 같은 모듈 Map 으로 직전 해제를 기다린다.
 */

export type ChatStatus = 'idle' | 'connecting' | 'subscribed' | 'reconnecting' | 'unavailable'

export type SendResult = { ok: true } | { ok: false; message: string; retryAfter?: number }

const SUBSCRIBE_TIMEOUT_MS = 10_000
const RETRY_DELAYS_MS = [5_000, 15_000, 60_000]
const leaving = new Map<string, Promise<unknown>>()

function newTabKey(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  } catch {
    // 폴백
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function isAuthError(message: string): boolean {
  return /unauthori|permission|denied|forbidden/i.test(message)
}

function releaseChannel(ch: RealtimeChannel) {
  const p = supabaseClient.removeChannel(ch).catch(() => undefined)
  leaving.set(CHAT_TOPIC, p)
  void p.finally(() => {
    if (leaving.get(CHAT_TOPIC) === p) leaving.delete(CHAT_TOPIC)
  })
}

export function useSiteChat({ enabled, me, open }: { enabled: boolean; me: ChatMe | null; open: boolean }) {
  const [status, setStatus] = useState<ChatStatus>('idle')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [presence, setPresence] = useState<ChatPresence[]>([])
  const [unread, setUnread] = useState(0)
  const [nonce, setNonce] = useState(0)

  const seenIdsRef = useRef<Set<string>>(new Set())
  const openRef = useRef(open)
  const statusRef = useRef<ChatStatus>('idle')
  const meNameRef = useRef<string | null>(me?.name ?? null)

  useEffect(() => { openRef.current = open }, [open])
  useEffect(() => { statusRef.current = status }, [status])
  useEffect(() => { meNameRef.current = me?.name ?? null }, [me?.name])

  const addMessage = useCallback((msg: ChatMessage) => {
    const seen = seenIdsRef.current
    if (seen.has(msg.id)) return
    seen.add(msg.id)
    setMessages((prev) => {
      const next = [...prev, msg]
      if (next.length <= CHAT_HISTORY_LIMIT) return next
      const dropped = next.slice(0, next.length - CHAT_HISTORY_LIMIT)
      for (const d of dropped) seen.delete(d.id)
      return next.slice(-CHAT_HISTORY_LIMIT)
    })
    if (!openRef.current && msg.name !== meNameRef.current) setUnread((n) => n + 1)
  }, [])

  const meName = me?.name ?? null
  const meAvatar = me?.avatar ?? null

  useEffect(() => {
    if (!enabled || !meName) return
    let disposed = false
    let channel: RealtimeChannel | null = null
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null
    let retryTimer: ReturnType<typeof setTimeout> | null = null
    let failures = 0

    const clearTimers = () => {
      if (timeoutTimer) { clearTimeout(timeoutTimer); timeoutTimer = null }
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null }
    }

    const handleFailure = (fatal: boolean) => {
      clearTimers()
      const ch = channel
      channel = null
      if (ch) releaseChannel(ch)
      if (disposed) return
      setPresence([])
      if (fatal || failures >= RETRY_DELAYS_MS.length) {
        setStatus('unavailable')
        return
      }
      const delay = RETRY_DELAYS_MS[failures]
      failures += 1
      setStatus('reconnecting')
      retryTimer = setTimeout(() => { void connect() }, delay)
    }

    const connect = async () => {
      const prev = leaving.get(CHAT_TOPIC)
      if (prev) await prev.catch(() => undefined)
      if (disposed) return
      if (failures > 0) {
        // 만료 토큰으로 재시도하지 않도록 세션을 먼저 갱신한다(supabase-js 가 realtime 토큰도 함께 갱신).
        await supabaseClient.auth.getSession().catch(() => undefined)
        if (disposed) return
      } else {
        setStatus('connecting')
      }
      try {
        const ch = supabaseClient.channel(CHAT_TOPIC, {
          config: { private: true, presence: { key: newTabKey() } },
        })
        channel = ch
        // 핸들러는 subscribe 전에 등록해야 한다.
        ch.on('broadcast', { event: CHAT_EVENT }, (event: { payload?: unknown }) => {
          if (disposed || channel !== ch) return
          const msg = parseChatMessage(event.payload)
          if (msg) addMessage(msg)
        })
        ch.on('presence', { event: 'sync' }, () => {
          if (disposed || channel !== ch) return
          setPresence(parsePresenceState(ch.presenceState()))
        })
        timeoutTimer = setTimeout(() => {
          if (!disposed && channel === ch) handleFailure(false)
        }, SUBSCRIBE_TIMEOUT_MS)
        ch.subscribe((state, err) => {
          if (disposed || channel !== ch) return
          if (state === 'SUBSCRIBED') {
            if (timeoutTimer) { clearTimeout(timeoutTimer); timeoutTimer = null }
            failures = 0
            setStatus('subscribed')
            void ch.track({ name: meName, avatar: meAvatar, t: Date.now() }).catch(() => undefined)
          } else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') {
            handleFailure(isAuthError(err?.message ?? ''))
          } else if (state === 'CLOSED') {
            handleFailure(false)
          }
        })
      } catch (e) {
        console.warn('[chat] 구독 실패', e instanceof Error ? e.message : '오류 발생')
        handleFailure(false)
      }
    }
    void connect()

    return () => {
      disposed = true
      clearTimers()
      const ch = channel
      channel = null
      if (ch) releaseChannel(ch)
      setStatus('idle')
      setPresence([])
    }
  }, [enabled, meName, meAvatar, nonce, addMessage])

  // 로그아웃·권한 상실 시 메모리 대화도 비운다(다음 사용자에게 남지 않도록).
  const prevEnabledRef = useRef(enabled)
  useEffect(() => {
    const wasEnabled = prevEnabledRef.current
    prevEnabledRef.current = enabled
    if (wasEnabled && !enabled) {
      seenIdsRef.current = new Set()
      queueMicrotask(() => {
        setMessages([])
        setUnread(0)
      })
    }
  }, [enabled])

  // 패널을 열면 안읽음 0.
  useEffect(() => {
    if (!open) return
    queueMicrotask(() => setUnread(0))
  }, [open])

  // 탭이 다시 보일 때 재연결 대기 중이면 1회 즉시 재시도.
  useEffect(() => {
    if (!enabled) return
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      if (statusRef.current === 'reconnecting') setNonce((n) => n + 1)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [enabled])

  const retry = useCallback(() => setNonce((n) => n + 1), [])

  const send = useCallback(async (text: string): Promise<SendResult> => {
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
        cache: 'no-store',
      })
      const body: unknown = await res.json().catch(() => null)
      const rec = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {}
      if (res.ok && rec.ok === true) {
        const msg = parseChatMessage(rec.message)
        if (msg) addMessage(msg)
        return { ok: true }
      }
      const message = typeof rec.message === 'string' ? rec.message : '메시지를 보내지 못했습니다.'
      const retryAfter = typeof rec.retryAfter === 'number' && rec.retryAfter > 0 ? rec.retryAfter : undefined
      return { ok: false, message, retryAfter }
    } catch (e) {
      console.warn('[chat] 발송 실패', e instanceof Error ? e.message : '오류 발생')
      return { ok: false, message: '네트워크 오류로 보내지 못했습니다.' }
    }
  }, [addMessage])

  return { status, messages, presence, unread, send, retry }
}
