import { NextResponse } from 'next/server'
import { getChatViewer } from '@/lib/chat/viewer'
import { sanitizeChatText } from '@/lib/chat/sanitize'
import { checkChatRate } from '@/lib/chat/rateLimit'
import { broadcastChatMessage } from '@/lib/chat/broadcast'
import type { ChatMessage } from '@/lib/chat/types'

// 세션 의존 + 저장 없는 휘발성 채팅. 응답은 캐시하지 않는다.
export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store' }

function fail(status: number, message: string, headers: Record<string, string> = {}) {
  return NextResponse.json({ ok: false, message }, { status, headers: { ...NO_STORE, ...headers } })
}

/** 채팅 이용 상태. 응답에 member_id·discord_id·user_id 를 싣지 않는다. */
export async function GET() {
  const viewer = await getChatViewer()
  if (viewer.kind === 'anon') return fail(401, '로그인이 필요합니다.')
  if (viewer.kind === 'error') return fail(500, viewer.message)
  const me = viewer.member ? { name: viewer.member.name, avatar: viewer.member.avatar } : null
  return NextResponse.json({ ok: true, state: viewer.state, me }, { headers: NO_STORE })
}

/**
 * 메시지 발송. body 에서는 `text` 만 읽는다 — 이름·아바타·시각·id 는 전부 서버 값.
 * 메시지는 저장하지 않고 Realtime REST broadcast 로만 흘려보낸다.
 */
export async function POST(req: Request) {
  const contentType = req.headers.get('content-type') ?? ''
  if (!contentType.toLowerCase().includes('application/json')) return fail(415, 'JSON 요청만 허용됩니다.')

  const viewer = await getChatViewer()
  if (viewer.kind === 'anon') return fail(401, '로그인이 필요합니다.')
  if (viewer.kind === 'error') return fail(500, viewer.message)
  if (viewer.state !== 'ready' || !viewer.member) return fail(403, '승인된 멤버만 채팅할 수 있습니다.')

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return fail(400, '요청 형식이 올바르지 않습니다.')
  }
  const rawText = typeof body === 'object' && body !== null ? (body as { text?: unknown }).text : undefined
  const sanitized = sanitizeChatText(rawText)
  if (!sanitized.ok) return fail(400, sanitized.message)

  const rate = checkChatRate(viewer.member.id)
  if (!rate.ok) {
    return NextResponse.json(
      { ok: false, message: '잠시 후 다시 보내 주세요.', retryAfter: rate.retryAfterSec },
      { status: 429, headers: { ...NO_STORE, 'Retry-After': String(rate.retryAfterSec) } },
    )
  }

  const message: ChatMessage = {
    id: crypto.randomUUID(),
    name: viewer.member.name,
    avatar: viewer.member.avatar,
    text: sanitized.text,
    at: new Date().toISOString(),
  }
  const sent = await broadcastChatMessage(message)
  if (!sent) return fail(502, '메시지를 보내지 못했습니다.')

  return NextResponse.json({ ok: true, message }, { headers: NO_STORE })
}
