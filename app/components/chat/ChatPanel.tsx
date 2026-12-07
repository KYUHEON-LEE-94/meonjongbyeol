'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import MemberAvatar from '@/app/components/MemberAvatar'
import { isDiscordAvatarUrl } from '@/lib/members/avatar'
import { CHAT_MAX_LEN } from '@/lib/chat/constants'
import { formatChatTime } from '@/lib/chat/format'
import type { ChatMe, ChatMessage, ChatPresence } from '@/lib/chat/types'
import type { ChatStatus, SendResult } from '@/app/components/chat/useSiteChat'
import { ALERT, BTN_SM_GHOST, BTN_SM_PRIMARY, HINT, INPUT } from '@/lib/ui/styles'

const AVATAR_STACK_MAX = 5
const NEAR_BOTTOM_PX = 80
const AVATAR_CLS = 'rounded-full bg-brand/15 text-xs font-bold text-brand-ink'

type Props = {
  status: ChatStatus
  messages: ChatMessage[]
  presence: ChatPresence[]
  me: ChatMe
  onClose: () => void
  onSend: (text: string) => Promise<SendResult>
  onRetry: () => void
}

/** 채팅 패널(표시 전용). 본문은 텍스트 노드로만 렌더한다 — HTML 주입·자동 링크 없음. */
export default function ChatPanel({ status, messages, presence, me, onClose, onSend, onRetry }: Props) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [cooldownUntil, setCooldownUntil] = useState(0)
  const [now, setNow] = useState(0)
  const [showNames, setShowNames] = useState(false)
  const [hasNewBelow, setHasNewBelow] = useState(false)

  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const nearBottomRef = useRef(true)
  const lastCountRef = useRef(messages.length)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  // 레이트리밋 쿨다운 동안 1초마다 남은 시간을 갱신한다.
  useEffect(() => {
    if (cooldownUntil === 0) return
    const tick = () => {
      const t = Date.now()
      setNow(t)
      if (t >= cooldownUntil) setCooldownUntil(0)
    }
    const id = setInterval(tick, 1000)
    const first = setTimeout(tick, 0)
    return () => {
      clearInterval(id)
      clearTimeout(first)
    }
  }, [cooldownUntil])

  // 바닥 근처일 때만 자동 스크롤. 위를 읽는 중이면 "새 메시지" 칩만 띄운다.
  useLayoutEffect(() => {
    const el = listRef.current
    const added = messages.length !== lastCountRef.current
    lastCountRef.current = messages.length
    if (!el || !added) return
    if (nearBottomRef.current) {
      el.scrollTop = el.scrollHeight
    } else {
      queueMicrotask(() => setHasNewBelow(true))
    }
  }, [messages])

  useLayoutEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [])

  const onScroll = () => {
    const el = listRef.current
    if (!el) return
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX
    nearBottomRef.current = near
    if (near && hasNewBelow) setHasNewBelow(false)
  }

  const scrollToBottom = () => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
    nearBottomRef.current = true
    setHasNewBelow(false)
  }

  const coolingDown = cooldownUntil > 0
  const cooldownLeft = coolingDown ? Math.max(1, Math.ceil((cooldownUntil - (now || cooldownUntil)) / 1000)) : 0
  const canSend = status === 'subscribed' && !sending && !coolingDown && text.trim().length > 0
  const length = [...text].length

  const submit = async () => {
    if (!canSend) return
    setSending(true)
    setError(null)
    const result = await onSend(text)
    setSending(false)
    if (result.ok) {
      setText('')
      nearBottomRef.current = true
      inputRef.current?.focus()
      return
    }
    setError(result.message)
    if (result.retryAfter) setCooldownUntil(Date.now() + result.retryAfter * 1000)
  }

  const stack = presence.slice(0, AVATAR_STACK_MAX)
  const extra = presence.length - stack.length

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 id="site-chat-title" className="text-sm font-bold text-fg">채팅</h2>
          <p className="text-xs text-muted">{presence.length}명 접속 중</p>
        </div>
        {presence.length > 0 && (
          <button
            type="button"
            onClick={() => setShowNames((v) => !v)}
            aria-expanded={showNames}
            aria-label="접속자 목록 보기"
            className="flex items-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
          >
            <span className="flex -space-x-2">
              {stack.map((p) => (
                <MemberAvatar
                  key={`${p.name}-${p.avatar ?? ''}`}
                  src={isDiscordAvatarUrl(p.avatar) ? p.avatar : null}
                  name={p.name}
                  size={28}
                  className={`h-7 w-7 ring-2 ring-panel ${AVATAR_CLS}`}
                />
              ))}
            </span>
            {extra > 0 && <span className="ml-1 text-xs font-bold text-muted">+{extra}</span>}
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="채팅 닫기"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-surface-2 hover:text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      {showNames && presence.length > 0 && (
        <ul className="max-h-28 overflow-y-auto border-b border-line px-4 py-2 text-xs text-muted">
          {presence.map((p) => (
            <li key={`${p.name}-${p.avatar ?? ''}`} className="truncate py-0.5">{p.name}</li>
          ))}
        </ul>
      )}

      <p className={`${HINT} px-4 pt-2`}>새로고침하면 대화가 사라져요. 지난 대화는 저장되지 않아요.</p>

      {status === 'connecting' && <p className="px-4 pt-2 text-xs font-semibold text-muted">연결 중…</p>}
      {status === 'reconnecting' && <p className="px-4 pt-2 text-xs font-semibold text-warn-ink">재연결 중…</p>}
      {status === 'unavailable' && (
        <div className={`${ALERT.warn} mx-4 mt-2 flex items-center justify-between gap-2`}>
          <span>채팅 준비 중이에요</span>
          <button type="button" onClick={onRetry} className={BTN_SM_GHOST}>다시 시도</button>
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        <div
          ref={listRef}
          onScroll={onScroll}
          aria-live="polite"
          className="h-full space-y-3 overflow-y-auto px-4 py-3"
        >
          {messages.length === 0 ? (
            <p className="py-8 text-center text-sm text-subtle">아직 대화가 없어요. 먼저 인사해 보세요!</p>
          ) : (
            messages.map((m) => {
              const mine = m.name === me.name
              return (
                <div key={m.id} className={`flex gap-2 ${mine ? 'flex-row-reverse' : ''}`}>
                  <MemberAvatar
                    src={isDiscordAvatarUrl(m.avatar) ? m.avatar : null}
                    name={m.name}
                    size={32}
                    className={`h-8 w-8 shrink-0 ${AVATAR_CLS}`}
                  />
                  <div className={`min-w-0 max-w-[80%] ${mine ? 'items-end text-right' : ''} flex flex-col`}>
                    <div className="flex items-baseline gap-1.5 text-xs">
                      <span className="truncate font-bold text-fg">{m.name}</span>
                      <time dateTime={m.at} className="shrink-0 text-subtle tabular-nums">{formatChatTime(m.at)}</time>
                    </div>
                    <p
                      className={`mt-0.5 whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-left text-sm text-fg ${
                        mine ? 'bg-brand/10' : 'bg-surface-2'
                      }`}
                    >
                      {m.text}
                    </p>
                  </div>
                </div>
              )
            })
          )}
        </div>
        {hasNewBelow && (
          <button
            type="button"
            onClick={scrollToBottom}
            className={`${BTN_SM_PRIMARY} absolute bottom-2 left-1/2 -translate-x-1/2 shadow-[0_10px_24px_-10px_var(--color-shadow)]`}
          >
            새 메시지 ↓
          </button>
        )}
      </div>

      <form
        className="border-t border-line px-4 py-3"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        {error && <p role="alert" className="mb-2 text-xs font-semibold text-danger-ink">{error}</p>}
        <div className="flex items-center gap-2">
          <label htmlFor="site-chat-input" className="sr-only">메시지</label>
          <input
            id="site-chat-input"
            ref={inputRef}
            type="text"
            value={text}
            maxLength={CHAT_MAX_LEN}
            autoComplete="off"
            enterKeyHint="send"
            placeholder={status === 'subscribed' ? '메시지를 입력하세요' : '연결을 기다리는 중…'}
            disabled={status !== 'subscribed'}
            onChange={(e) => {
              setText(e.target.value)
              if (error && !coolingDown) setError(null)
            }}
            onKeyDown={(e) => {
              // 한글 IME 조합 중 Enter 는 글자 확정용이라 전송하지 않는다.
              // Safari 는 조합 확정 Enter 에서 isComposing=false·keyCode=229 를 보내므로 함께 막는다.
              if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) e.preventDefault()
            }}
            className={INPUT}
          />
          <button type="submit" disabled={!canSend} className={BTN_SM_PRIMARY}>
            {coolingDown ? `${cooldownLeft}초` : '보내기'}
          </button>
        </div>
        <p className="mt-1 text-right text-[11px] text-subtle tabular-nums">{length}/{CHAT_MAX_LEN}</p>
      </form>
    </div>
  )
}
