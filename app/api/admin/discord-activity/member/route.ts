import { NextResponse } from 'next/server'
import { requireAdmin } from '@/app/lib/isAdmin'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { UUID_RE } from '@/lib/calendar/events'
import { getKstDateRange, parseActivityPeriod } from '@/lib/discord/activityHelpers'
import { buildDiscordMemberDetailResponse } from '@/lib/discord/memberDetail'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store' }

/**
 * 관리자 Discord 활동 멤버 상세(?memberId&from&to).
 * - 사이트에 연결된 멤버(members.id)만 지원한다. 미연결 Discord 유저는 원본 ID 를 클라이언트로 보내지 않기 위해 지원하지 않는다.
 * - 승인 여부와 무관하게 discord_id 가 있으면 조회한다.
 */
export async function GET(req: Request) {
  const { ok } = await requireAdmin()
  if (!ok) return NextResponse.json({ error: '관리자만 가능합니다.' }, { status: 403, headers: NO_STORE })

  const { searchParams } = new URL(req.url)
  const memberId = searchParams.get('memberId') ?? ''
  if (!UUID_RE.test(memberId)) {
    return NextResponse.json({ error: '멤버를 찾을 수 없습니다.' }, { status: 404, headers: NO_STORE })
  }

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
    .not('discord_id', 'is', null)
    .maybeSingle()
  if (error) {
    console.error('[admin/discord-activity/member] 멤버 조회 실패', error.message)
    return NextResponse.json({ error: '불러오지 못했습니다.' }, { status: 500, headers: NO_STORE })
  }
  if (!member?.discord_id) {
    return NextResponse.json({ error: '멤버를 찾을 수 없습니다.' }, { status: 404, headers: NO_STORE })
  }

  const result = await buildDiscordMemberDetailResponse(member.discord_id, period, { includeVoiceStates: true })
  return NextResponse.json(result, { headers: NO_STORE })
}
