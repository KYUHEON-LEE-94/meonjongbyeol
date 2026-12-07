import 'server-only'

import { CHAT_EVENT, CHAT_TOPIC } from '@/lib/chat/constants'
import type { ChatMessage } from '@/lib/chat/types'

const BROADCAST_TIMEOUT_MS = 5000

/**
 * Realtime REST broadcast 로 채팅 메시지를 보낸다(service role → private 채널 RLS 우회).
 *
 * supabaseAdmin.channel().httpSend() 는 Authorization 헤더가 비어 나가고 요청마다 채널 객체가 쌓이므로 fetch 를 직접 쓴다.
 * ⚠ 로그에는 상태코드만 남긴다(URL·키 금지). private:true 를 빼지 말 것 — 빼면 공개 topic 으로 나가 아무나 받는다.
 */
export async function broadcastChatMessage(message: ChatMessage): Promise<boolean> {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!base || !key) {
    console.error('[chat] broadcast not configured')
    return false
  }
  try {
    const res = await fetch(`${base.replace(/\/+$/, '')}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: key,
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        messages: [{ topic: CHAT_TOPIC, event: CHAT_EVENT, payload: message, private: true }],
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(BROADCAST_TIMEOUT_MS),
    })
    // 문서상 202 Accepted. 다른 2xx 도 수락으로 본다.
    if (!res.ok) {
      console.error('[chat] broadcast failed', res.status)
      return false
    }
    return true
  } catch (e) {
    console.error('[chat] broadcast error', e instanceof Error ? e.name : '오류 발생')
    return false
  }
}
