import 'server-only'

import { getViewerMember, isApprovedMember } from '@/lib/customGames/authorize'

export type DiscordViewerGate = { ok: true } | { ok: false; status: 401 | 403; message: string }

/** 공개 Discord 활동 API(기간 집계·상세) 공용 게이트: 로그인 + 승인 멤버. */
export async function requireApprovedDiscordViewer(): Promise<DiscordViewerGate> {
  const viewer = await getViewerMember()
  if (!viewer) return { ok: false, status: 401, message: '로그인이 필요합니다.' }
  if (!isApprovedMember(viewer)) return { ok: false, status: 403, message: '승인된 멤버만 볼 수 있습니다.' }
  return { ok: true }
}
