// 채팅 메시지·접속자 타입과 런타임 가드. 서버·클라 공용(순수 함수). 'server-only' 금지.
import { isDiscordAvatarUrl } from '@/lib/members/avatar'
import { CHAT_MAX_LEN, CHAT_NAME_MAX } from '@/lib/chat/constants'

export type ChatMessage = {
  id: string
  name: string
  avatar: string | null
  text: string
  /** ISO 시각(서버가 정한 값). */
  at: string
}

export type ChatPresence = { name: string; avatar: string | null }

export type ChatState = 'ready' | 'pending' | 'rejected' | 'not_member'

export type ChatMe = { name: string; avatar: string | null }

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function clipName(raw: string): string {
  return [...raw.trim()].slice(0, CHAT_NAME_MAX).join('')
}

/** broadcast payload 검증. 형식이 하나라도 어긋나면 null(무시). */
export function parseChatMessage(raw: unknown): ChatMessage | null {
  if (!isRecord(raw)) return null
  const { id, name, avatar, text, at } = raw
  if (typeof id !== 'string' || id.length === 0 || id.length > 64) return null
  if (typeof name !== 'string' || name.trim().length === 0) return null
  if (typeof text !== 'string' || text.length === 0 || [...text].length > CHAT_MAX_LEN) return null
  if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) return null
  return {
    id,
    name: clipName(name),
    avatar: isDiscordAvatarUrl(avatar) ? avatar : null,
    text,
    at,
  }
}

/**
 * presenceState() 결과 → 고유 접속자 목록.
 * ⚠ presence payload 는 클라이언트가 보낸 값이라 위조될 수 있다. 이름 절단·아바타 도메인 검증만 하고 표시 전용으로 쓴다.
 * 같은 사람이 탭 여러 개면 (name, avatar) 기준으로 1명으로 합친다.
 */
export function parsePresenceState(raw: unknown): ChatPresence[] {
  if (!isRecord(raw)) return []
  const seen = new Set<string>()
  const out: ChatPresence[] = []
  for (const metas of Object.values(raw)) {
    if (!Array.isArray(metas)) continue
    for (const meta of metas) {
      if (!isRecord(meta) || typeof meta.name !== 'string') continue
      const name = clipName(meta.name)
      if (!name) continue
      const avatar = isDiscordAvatarUrl(meta.avatar) ? meta.avatar : null
      const key = `${name}\u0000${avatar ?? ''}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ name, avatar })
    }
  }
  return out
}
