// 사이트 전역 휘발성 채팅 상수. 순수 값이라 서버·클라 양쪽에서 import 한다. 'server-only' 금지.

/** ⚠ scripts/sql/20261207_site_chat_realtime_auth.sql 의 정책 topic 과 반드시 일치해야 한다. */
export const CHAT_TOPIC = 'site-chat'
export const CHAT_EVENT = 'message'

/** 메시지 최대 길이(코드포인트). */
export const CHAT_MAX_LEN = 300
/** 클라이언트 메모리에 유지할 최근 메시지 수. 저장하지 않으므로 새로고침하면 사라진다. */
export const CHAT_HISTORY_LIMIT = 100
/** 표시 이름 최대 길이(member_name 상한과 동일). */
export const CHAT_NAME_MAX = 25

/** 같은 멤버의 연속 발송 최소 간격. */
export const CHAT_MIN_INTERVAL_MS = 1000
/** 슬라이딩 윈도 길이와 그 안의 최대 발송 수. */
export const CHAT_RATE_WINDOW_MS = 60_000
export const CHAT_RATE_MAX = 20
