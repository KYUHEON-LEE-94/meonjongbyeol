import { NextResponse } from 'next/server'
import { requireAdmin } from '@/app/lib/isAdmin'
import { revalidatePath } from 'next/cache'
import { isSameRiotId, parseSelfRegistrationInput } from '@/lib/members/memberInput'
import { ensurePrimaryAccount, mirrorPrimaryToMember } from '@/lib/members/primaryAccount'
import { RIOT_ID_NOT_FOUND_MESSAGE, isRiotIdNotFound } from '@/lib/riot/verifyRiotId'

export async function POST(req: Request) {
    const { ok, supabase } = await requireAdmin()

    if (!ok) {
        return NextResponse.json(
            { ok: false, message: '관리자만 가능합니다.' },
            { status: 403 }
        )
    }

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
    const id = String(body?.id ?? '').trim()

    if (!id) {
        return NextResponse.json({ ok: false, message: 'id가 필요합니다.' }, { status: 400 })
    }

    // 화이트리스트 3키만 넘긴다(steam 등 다른 키는 이 라우트에서 받지 않는다).
    // 라이엇은 둘 다 비면 null, 반쪽 입력이면 400.
    const parsed = parseSelfRegistrationInput({
        member_name: body?.member_name,
        riot_game_name: body?.riot_game_name,
        riot_tagline: body?.riot_tagline,
    })
    if (!parsed.ok) {
        return NextResponse.json({ ok: false, message: parsed.message }, { status: 400 })
    }
    const { member_name, riot } = parsed.value

    const { data: current, error: currentError } = await supabase
        .schema('public')
        .from('members')
        .select('riot_game_name, riot_tagline')
        .eq('id', id)
        .maybeSingle()
    if (currentError) {
        return NextResponse.json({ ok: false, message: currentError.message }, { status: 400 })
    }
    if (!current) {
        return NextResponse.json({ ok: false, message: '멤버를 찾을 수 없습니다.' }, { status: 404 })
    }

    // 라이엇이 있는 멤버는 계속 필수다 — 빈 값으로 대표 계정을 지우는 경로는 열지 않는다
    // (대표 계정 삭제는 riot-accounts 경로 담당). 스팀만 가입한 멤버는 비워 두면 이름만 바뀐다.
    const hasRiot = Boolean(current.riot_game_name && current.riot_tagline)
    if (!riot) {
        if (hasRiot) {
            return NextResponse.json(
                { ok: false, message: '라이엇 게임명과 태그라인을 모두 입력해주세요.' },
                { status: 400 },
            )
        }

        // 관리자 수정은 status를 건드리지 않는다(승인 상태 유지).
        const { error } = await supabase
            .schema('public')
            .from('members')
            .update({ member_name })
            .eq('id', id)
        if (error) {
            return NextResponse.json(
                { ok: false, message: error.message ?? 'update failed' },
                { status: 400 },
            )
        }

        revalidatePath('/')
        revalidatePath('/admin/members/control')
        return NextResponse.json({ ok: true, riotUpdated: false })
    }

    // Riot ID가 실제로 바뀔 때만 존재 여부를 확인한다(이름만 수정할 때 Riot 호출 0회).
    if (
        !isSameRiotId(riot, current) &&
        (await isRiotIdNotFound(riot.riot_game_name, riot.riot_tagline))
    ) {
        return NextResponse.json({ ok: false, message: RIOT_ID_NOT_FOUND_MESSAGE }, { status: 400 })
    }

    const value = { member_name, ...riot }

    // 관리자 수정은 status를 건드리지 않는다(승인 상태 유지).
    const { error } = await supabase
        .schema('public')
        .from('members')
        .update(value)
        .eq('id', id)

    if (error) {
        return NextResponse.json(
            { ok: false, message: error.message ?? 'update failed' },
            { status: 400 }
        )
    }

    // 관리자 수정도 대표 계정(riot_accounts)을 함께 갱신한다.
    // 갱신하지 않으면 다음 동기화에서 계정 축의 옛 Riot ID가 members 캐시를 되돌린다.
    const ensured = await ensurePrimaryAccount(id, value)
    if (!ensured.ok) {
        return NextResponse.json(
            {
                ok: false,
                message: ensured.conflict
                    ? '이미 다른 멤버가 등록한 라이엇 ID입니다.'
                    : ensured.message,
            },
            { status: ensured.conflict ? 409 : 400 },
        )
    }
    await mirrorPrimaryToMember(id)

    revalidatePath('/lol')
    revalidatePath('/')
    revalidatePath('/admin/members/control')

    return NextResponse.json({ ok: true, riotUpdated: true })
}
