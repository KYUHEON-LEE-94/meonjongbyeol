// 채팅 본문 정규화. 순수 함수(서버 검증용, 클라 미리보기에도 쓸 수 있다).
import { CHAT_MAX_LEN } from '@/lib/chat/constants'

export type SanitizeResult = { ok: true; text: string } | { ok: false; message: string }

// 제어문자(C0·DEL·C1)
const CONTROL_RE = /[\u0000-\u001F\u007F-\u009F]/g
// zero-width·방향 제어(bidi override 로 문장 뒤집기·숨김 방지)·BOM
const INVISIBLE_RE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g

export function sanitizeChatText(raw: unknown): SanitizeResult {
  if (typeof raw !== 'string') return { ok: false, message: '메시지를 입력해 주세요.' }
  const text = raw
    .normalize('NFC')
    .replace(/[\r\n\t]/g, ' ')
    .replace(CONTROL_RE, '')
    .replace(INVISIBLE_RE, '')
    .replace(/\s+/g, ' ')
    .trim()
  const len = [...text].length
  if (len === 0) return { ok: false, message: '메시지를 입력해 주세요.' }
  if (len > CHAT_MAX_LEN) return { ok: false, message: `메시지는 ${CHAT_MAX_LEN}자까지 보낼 수 있어요.` }
  return { ok: true, text }
}
