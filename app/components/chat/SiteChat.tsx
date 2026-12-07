'use client'

import { useEffect, useState } from 'react'
import ChatPanel from '@/app/components/chat/ChatPanel'
import { useSiteChat } from '@/app/components/chat/useSiteChat'
import type { ChatMe, ChatState } from '@/lib/chat/types'

type ChatInfo = { state: ChatState; me: ChatMe | null }

function parseChatInfo(body: unknown): ChatInfo | null {
  if (typeof body !== 'object' || body === null) return null
  const rec = body as Record<string, unknown>
  if (rec.ok !== true) return null
  const state = rec.state
  if (state !== 'ready' && state !== 'pending' && state !== 'rejected' && state !== 'not_member') return null
  const meRaw = rec.me
  let me: ChatMe | null = null
  if (typeof meRaw === 'object' && meRaw !== null) {
    const m = meRaw as Record<string, unknown>
    if (typeof m.name === 'string' && m.name) {
      me = { name: m.name, avatar: typeof m.avatar === 'string' ? m.avatar : null }
    }
  }
  return { state, me }
}

/**
 * 사이트 전역 휘발성 채팅 FAB + 패널. AppShell(NavFrame) 안에서만 렌더되므로 숨김 경로(/admin 등)에는 나오지 않는다.
 * ⚠ useViewer 를 직접 부르지 않는다 — AppShell 이 내려준 로그인 상태만 쓴다.
 * 승인 멤버(state==='ready')가 아니면 아무것도 렌더하지 않는다.
 */
export default function SiteChat({ isLoggedIn, viewerLoading }: { isLoggedIn: boolean; viewerLoading: boolean }) {
  const [info, setInfo] = useState<ChatInfo | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (viewerLoading || !isLoggedIn) return
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch('/api/chat', { cache: 'no-store' })
        const body: unknown = await res.json().catch(() => null)
        if (!cancelled) setInfo(res.ok ? parseChatInfo(body) : null)
      } catch {
        if (!cancelled) setInfo(null)
      }
    })()
    return () => {
      cancelled = true
      setInfo(null)
      setOpen(false)
    }
  }, [isLoggedIn, viewerLoading])

  const ready = isLoggedIn && info?.state === 'ready' && !!info.me
  const me = ready ? info.me : null
  const chat = useSiteChat({ enabled: ready, me, open: ready && open })

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  if (!ready || !me) return null

  const unreadLabel = chat.unread > 99 ? '99+' : String(chat.unread)

  return (
    <>
      {open && (
        <div
          role="dialog"
          aria-modal="false"
          aria-labelledby="site-chat-title"
          className="fixed inset-x-2 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 h-[70dvh] overflow-hidden rounded-3xl bg-panel shadow-[0_24px_64px_-28px_var(--color-shadow)] ring-1 ring-line lg:inset-x-auto lg:bottom-24 lg:right-6 lg:h-[32rem] lg:w-96"
        >
          <ChatPanel
            status={chat.status}
            messages={chat.messages}
            presence={chat.presence}
            me={me}
            onClose={() => setOpen(false)}
            onSend={chat.send}
            onRetry={chat.retry}
          />
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={chat.unread > 0 ? `채팅 열기, 안 읽은 메시지 ${unreadLabel}개` : open ? '채팅 닫기' : '채팅 열기'}
        className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-brand text-white shadow-[0_10px_24px_-10px_var(--color-brand)] transition-colors hover:bg-brand/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 lg:bottom-6 lg:right-6"
      >
        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path
            d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
        {chat.unread > 0 && (
          <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-danger px-1.5 py-0.5 text-center text-[11px] font-bold leading-none text-white">
            {unreadLabel}
          </span>
        )}
      </button>
    </>
  )
}
