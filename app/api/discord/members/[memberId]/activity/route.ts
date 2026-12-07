import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { UUID_RE } from '@/lib/calendar/events'
import { getKstDateRange, parseActivityPeriod } from '@/lib/discord/activityHelpers'
import { buildDiscordMemberDetailResponse } from '@/lib/discord/memberDetail'
import { requireApprovedDiscordViewer } from '@/lib/discord/viewerGate'

// ⚠ 세션 의존 응답이다. /discord(ISR 300) 캐시와 섞이지 않도록 이 라우트만 동적이다.
export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store' }

/**
 * 공개 Discord 활동 멤버 상세. 로그인 + 승인 멤버만.
 * - path 의 memberId 는 members.id(UUID). discord_id 는 서버에서만 사용하고 응답에 싣지 않는다.
 * - 대상도 approved + discord_id 연결 멤버만(노출 필터). 아니면 404.
 */
export async function GET(req: Request, { params }: { params: Promise<{ memberId: string }> }) {
  const gate = await requireApprovedDiscordViewer()
  if (!gate.ok) return NextResponse.json({ error: gate.message }, { status: gate.status, headers: NO_STORE })

  const { memberId } = await params
  if (!UUID_RE.test(memberId)) {
    return NextResponse.json({ error: '멤버를 찾을 수 없습니다.' }, { status: 404, headers: NO_STORE })
  }

  const { searchParams } = new URL(req.url)
  const fromParam = searchParams.get('from')
  const toParam = searchParams.get('to')
  let period = getKstDateRange(new Date(), 30)
  if (fromParam !== null || toParam !== null) {
    const parsed = parseActivityPeriod(fromParam, toParam)
    if (!parsed) return NextResponse.json({ error: '기간이 올바르지 않습니다.' }, { status: 400, headers: NO_STORE })
    period = parsed
  }

  const { data: member, error } = await supabaseAdmin
    .from('members')
    .select('discord_id')
    .eq('id', memberId)
    .eq('status', 'approved')
    .not('discord_id', 'is', null)
    .maybeSingle()
  if (error) {
    console.error('[discord/member-activity] 멤버 조회 실패', error.message)
    return NextResponse.json({ error: '불러오지 못했습니다.' }, { status: 500, headers: NO_STORE })
  }
  if (!member?.discord_id) {
    return NextResponse.json({ error: '멤버를 찾을 수 없습니다.' }, { status: 404, headers: NO_STORE })
  }

  const result = await buildDiscordMemberDetailResponse(member.discord_id, period, { includeVoiceStates: false })
  return NextResponse.json(result, { headers: NO_STORE })
}
