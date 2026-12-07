import { NextResponse } from 'next/server'
import { parseActivityPeriod } from '@/lib/discord/activityHelpers'
import { loadPublicDiscordOverview } from '@/lib/discord/publicOverview'
import { requireApprovedDiscordViewer } from '@/lib/discord/viewerGate'

// ⚠ 세션 의존(로그인+승인 게이트) 응답이라 동적이다. /discord·/ 의 ISR 캐시와 분리한다.
export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store' }

/** 공개 Discord 활동 기간 집계(?from&to). 응답은 DiscordActivityOverview — discord_id/user_id 미포함. */
export async function GET(req: Request) {
  const gate = await requireApprovedDiscordViewer()
  if (!gate.ok) return NextResponse.json({ error: gate.message }, { status: gate.status, headers: NO_STORE })

  const { searchParams } = new URL(req.url)
  const period = parseActivityPeriod(searchParams.get('from'), searchParams.get('to'))
  if (!period) return NextResponse.json({ error: '기간이 올바르지 않습니다.' }, { status: 400, headers: NO_STORE })

  const overview = await loadPublicDiscordOverview(period)
  return NextResponse.json(overview, { headers: NO_STORE })
}
