/** 관리자 화면 시각 표시 헬퍼. 표시 기준은 항상 KST. */

export function formatKst(iso: string | null, withTime = true): string {
  if (!iso) return '-'
  try {
    return new Intl.DateTimeFormat('ko-KR', {
      year: withTime ? undefined : 'numeric',
      month: '2-digit',
      day: '2-digit',
      ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
      timeZone: 'Asia/Seoul',
    }).format(new Date(iso))
  } catch {
    return '-'
  }
}

export function timeAgo(iso: string | null): string {
  if (!iso) return '기록 없음'
  const sec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000))
  if (sec < 60) return '방금 전'
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min}분 전`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}시간 전`
  const day = Math.floor(hr / 24)
  if (day < 30) return `${day}일 전`
  return `${Math.floor(day / 30)}개월 전`
}
