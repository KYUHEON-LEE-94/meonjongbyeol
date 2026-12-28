import 'server-only'
import { randomUUID } from 'crypto'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { isDiscordAvatarUrl } from '@/lib/members/avatar'
import { MEMBER_NAME_MAX } from '@/lib/members/memberInput'
import type { BotAccount } from './rules'

/**
 * 로그인 세션을 여는 데만 쓰는 내부 주소. `.invalid` 는 실제로 존재할 수 없는 도메인이라 메일이 나가지 않는다.
 * 비밀번호는 Supabase Auth 에 넣지 않는다 — 기존 유저의 password_hash 갱신을 지원하지 않는다(무시된다).
 */
export function internalEmail(): string {
  return `bot-${randomUUID()}@accounts.invalid`
}

type StoredAccount = {
  discord_id: string
  member_id: string | null
  login_id: string
  password_hash: string | null
  password_updated_at: string | null
  eligible: boolean
  issued_at: string
}
type MemberRow = { id: string; user_id: string | null; status: string }

export type ProvisionResult = { created: number; linked: number; updated: number; skipped: number; failed: number }

async function createAuthUser(): Promise<string> {
  const { data, error } = await supabaseAdmin.auth.admin.createUser({
    email: internalEmail(),
    email_confirm: true,
    app_metadata: { account_source: 'discord_bot' },
  })
  if (error || !data.user) throw new Error(`로그인 계정 생성 실패: ${error?.message ?? 'no user'}`)
  return data.user.id
}

/** 새로 만든 auth 유저는 멤버 연결에 실패하면 되돌린다(주인 없는 계정 방지). */
async function withNewAuthUser<T>(run: (userId: string) => Promise<T>): Promise<T> {
  const userId = await createAuthUser()
  try {
    return await run(userId)
  } catch (e) {
    const { error } = await supabaseAdmin.auth.admin.deleteUser(userId)
    if (error) console.error('[bot-accounts] auth 유저 롤백 실패', error.message)
    throw e
  }
}

const approvedColumns = () => ({ status: 'approved', approved_at: new Date().toISOString(), rejected_reason: null })

function memberNameOf(account: BotAccount): string {
  const name = Array.from(account.userName?.trim() ?? '').slice(0, MEMBER_NAME_MAX).join('').trim()
  return name || `멤버-${account.discordId.slice(-4)}`
}

/** 멤버를 찾거나 만들고 로그인 계정까지 연결한다. 이미 연결된 user_id 는 절대 바꾸지 않는다. */
async function ensureMember(account: BotAccount): Promise<{ memberId: string; outcome: 'created' | 'linked' }> {
  const { data, error } = await supabaseAdmin
    .from('members').select('id, user_id, status').eq('discord_id', account.discordId).maybeSingle()
  if (error) throw new Error(`멤버 조회 실패: ${error.message}`)
  const member = data as MemberRow | null

  if (!member) {
    const memberId = await withNewAuthUser(async (userId) => {
      const { data: created, error: insertError } = await supabaseAdmin.from('members').insert({
        member_name: memberNameOf(account),
        discord_id: account.discordId,
        user_id: userId,
        ...(isDiscordAvatarUrl(account.avatarUrl) ? { discord_avatar_url: account.avatarUrl } : {}),
        ...approvedColumns(),
      }).select('id').single()
      if (insertError || !created) throw new Error(`멤버 생성 실패: ${insertError?.message ?? 'no row'}`)
      return created.id as string
    })
    return { memberId, outcome: 'created' }
  }

  if (!member.user_id) {
    await withNewAuthUser(async (userId) => {
      const { data: linked, error: linkError } = await supabaseAdmin
        .from('members').update({ user_id: userId }).eq('id', member.id).is('user_id', null).select('id')
      if (linkError || !linked?.length) throw new Error(`로그인 연결 실패: ${linkError?.message ?? '이미 연결됨'}`)
    })
  }
  // 권한 부여 = 승인. 관리자가 직접 거절한 멤버는 그대로 둔다.
  if (member.status === 'pending') {
    const { error: approveError } = await supabaseAdmin
      .from('members').update(approvedColumns()).eq('id', member.id).eq('status', 'pending')
    if (approveError) throw new Error(`승인 처리 실패: ${approveError.message}`)
  }
  return { memberId: member.id, outcome: 'linked' }
}

/** 봇 목록을 DB 에 반영한다. 몇 번을 다시 돌려도 결과가 같다. 관리자는 제외(디스코드 로그인 유지). */
export async function provisionBotAccounts(accounts: BotAccount[], adminDiscordIds: Set<string>): Promise<ProvisionResult> {
  const result: ProvisionResult = { created: 0, linked: 0, updated: 0, skipped: 0, failed: 0 }
  const { data, error } = await supabaseAdmin
    .from('bot_accounts').select('discord_id, member_id, login_id, password_hash, password_updated_at, eligible, issued_at')
  if (error) throw new Error(`bot_accounts 조회 실패: ${error.message}`)
  const stored = new Map((data as StoredAccount[]).map((row) => [row.discord_id, row]))

  for (const account of accounts) {
    const prev = stored.get(account.discordId)
    const reissued = prev ? Date.parse(account.issuedAt) > Date.parse(prev.issued_at) : false
    const passwordChanged = Boolean(prev && (
      prev.password_hash !== account.passwordHash ||
      (prev.password_updated_at ? Date.parse(prev.password_updated_at) : null) !==
        (account.passwordUpdatedAt ? Date.parse(account.passwordUpdatedAt) : null)
    ))
    // 추방된 멤버는 새로 발급됐거나 권한을 뺐다가 다시 받았을 때만 되살린다.
    const expelled = Boolean(prev && !prev.member_id && !(account.eligible && (reissued || !prev.eligible)))
    const same = prev && !passwordChanged && !reissued && prev.login_id === account.loginId && prev.eligible === account.eligible
    if (
      adminDiscordIds.has(account.discordId) ||
      (!prev && !account.eligible) ||
      expelled ||
      (same && prev.member_id)
    ) {
      if (expelled && prev?.eligible && !account.eligible) {
        const { error: eligibleError } = await supabaseAdmin
          .from('bot_accounts').update({ eligible: false }).eq('discord_id', account.discordId)
        if (eligibleError) console.error('[bot-accounts] 권한 상태 저장 실패', eligibleError.message)
      }
      result.skipped += 1
      continue
    }

    try {
      const ensured = prev?.member_id
        ? { memberId: prev.member_id, outcome: 'updated' as const }
        : await ensureMember(account)
      // 저장보다 먼저 끊는다 — 실패하면 다음 크론이 다시 시도한다. 첫 비밀번호 수령은 끊을 이유가 없다.
      if (passwordChanged && prev?.password_hash) await revokeSessions(ensured.memberId)
      const { error: upsertError } = await supabaseAdmin.from('bot_accounts').upsert({
        discord_id: account.discordId,
        member_id: ensured.memberId,
        login_id: account.loginId,
        password_hash: account.passwordHash,
        password_updated_at: account.passwordUpdatedAt,
        eligible: account.eligible,
        issued_at: account.issuedAt,
        ...(passwordChanged ? { failed_attempts: 0, attempt_window_started_at: null } : {}),
        updated_at: new Date().toISOString(),
      })
      if (upsertError) throw new Error(`계정 저장 실패: ${upsertError.message}`)
      result[ensured.outcome] += 1
    } catch (e) {
      result.failed += 1
      console.error('[bot-accounts] 계정 반영 실패', e instanceof Error ? e.message : '오류 발생')
    }
  }
  return result
}

async function revokeSessions(memberId: string) {
  const { data, error: memberError } = await supabaseAdmin.from('members').select('user_id').eq('id', memberId).maybeSingle()
  if (memberError) throw new Error(`멤버 조회 실패: ${memberError.message}`)
  if (!data?.user_id) return
  const { error } = await supabaseAdmin.rpc('revoke_user_sessions', { p_user_id: data.user_id })
  if (error) throw new Error(`기존 세션 종료 실패: ${error.message}`)
}
