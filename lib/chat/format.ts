// 채팅 시각 표시 — KST HH:mm 고정(클라 로컬 타임존 금지). 서버·클라 공용.
const TIME_FMT = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

export function formatChatTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return TIME_FMT.format(d)
}
