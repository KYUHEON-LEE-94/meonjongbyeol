import { NextResponse } from 'next/server'
import { argon2Verify } from 'hash-wasm'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { createRouteClient } from '@/lib/supabase/route'
import { BOT_ACCOUNTS_ENABLED } from '@/lib/constants/features'
import { sanitizeNextPath } from '@/lib/auth/discord'
import { claimDailyLogin } from '@/lib/points/claims'
import { LOGIN_ID_MAX } from '@/lib/botAccounts/rules'
import { internalEmail } from '@/lib/botAccounts/provision'
import { findMemberNeedingSetup } from '@/lib/botAccounts/member'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** 없는 아이디도 같은 시간이 걸리게 비교하는 더미 해시(원문은 버린 무작위 값). */
const DUMMY_HASH = '$argon2id$v=19$m=65536,t=3,p=4$XgfL7ERRF6fva8h/bsc/aw$b39rssGdiiSOrUAewAwCzE384Thnu14Z70AqL0V3PLQ'
const WRONG = '아이디 또는 비밀번호가 맞지 않아요.'

type Attempt = {
  out_discord_id: string
  out_member_id: string | null
  out_password_hash: string | null
  out_eligible: boolean
  out_allowed: boolean
}

function fail(status: number, message: string) {
  return NextResponse.json({ ok: false, message }, { status, headers: { 'Cache-Control': 'no-store' } })
}

/** 비밀번호를 확인한 뒤 해당 유저의 세션을 연다. 메일은 발송되지 않는다(generateLink 는 토큰만 만든다). */
async function openSession(userId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId)
  if (error || !data.user) return false

  let email = data.user.email
  if (!email) {
    email = internalEmail()
    const { error: emailError } = await supabaseAdmin.auth.admin.updateUserById(userId, { email, email_confirm: true })
    if (emailError) return false
  }
  const { data: link, error: linkError } = await supabaseAdmin.auth.admin.generateLink({ type: 'magiclink', email })
  if (linkError || link.user?.id !== userId) return false

  const supabase = await createRouteClient()
  const { data: session, error: verifyError } = await supabase.auth.verifyOtp({
    type: 'email',
    token_hash: link.properties.hashed_token,
  })
  if (verifyError || !session.session) return false
  if (session.user?.id !== userId) {
    await supabase.auth.signOut()
    return false
  }
  return true
}

export async function POST(request: Request) {
  if (!BOT_ACCOUNTS_ENABLED) return fail(404, '아직 사용할 수 없는 로그인 방식이에요.')
  // JSON 만 받아 다른 사이트의 폼 전송으로 로그인시키는 것을 막는다.
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return fail(415, '잘못된 요청이에요.')

  const body = (await request.json().catch(() => null)) as { login_id?: unknown; password?: unknown; next?: unknown } | null
  const loginId = typeof body?.login_id === 'string' ? body.login_id.trim() : ''
  const password = typeof body?.password === 'string' ? body.password : ''
  if (!loginId || !password) return fail(400, '아이디와 비밀번호를 입력해주세요.')
  if (loginId.length > LOGIN_ID_MAX || password.length > 128) return fail(401, WRONG)

  const { data, error } = await supabaseAdmin.rpc('bot_account_login_attempt', { p_login_id: loginId })
  if (error) {
    console.error('[account-login] 계정 조회 실패', error.message)
    return fail(503, '지금은 로그인할 수 없어요. 잠시 후 다시 시도해주세요.')
  }
  const account = ((data ?? []) as Attempt[])[0]
  if (account && !account.out_allowed) return fail(429, '로그인을 너무 많이 시도했어요. 10분 뒤에 다시 시도해주세요.')

  const matched = await argon2Verify({ password, hash: account?.out_password_hash ?? DUMMY_HASH })
  if (!account || !matched) return fail(401, WRONG)

  const { data: member } = account.out_member_id
    ? await supabaseAdmin.from('members').select('id, user_id, status').eq('id', account.out_member_id).maybeSingle()
    : { data: null }
  if (!account.out_eligible || !member?.user_id || member.status !== 'approved') {
    return fail(403, '이용할 수 없는 계정이에요. 디스코드 권한을 확인하거나 관리자에게 문의해주세요.')
  }

  if (!(await openSession(member.user_id))) {
    console.error('[account-login] 세션 생성 실패')
    return fail(502, '로그인하지 못했어요. 잠시 후 다시 시도해주세요.')
  }

  await supabaseAdmin.from('bot_accounts')
    .update({ failed_attempts: 0, attempt_window_started_at: null, last_login_at: new Date().toISOString() })
    .eq('discord_id', account.out_discord_id)
  try {
    await claimDailyLogin(member.id)
  } catch (e) {
    console.error('[account-login] 출석 처리 실패', e instanceof Error ? e.message : '오류 발생')
  }

  const next = sanitizeNextPath(typeof body?.next === 'string' ? body.next : null)
  const needsSetup = next === '/' && (await findMemberNeedingSetup(member.user_id)) !== null
  return NextResponse.json({ ok: true, redirect: needsSetup ? '/onboarding' : next }, { headers: { 'Cache-Control': 'no-store' } })
}
