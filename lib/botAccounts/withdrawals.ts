import 'server-only'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { fetchDiscordGuildActivityForPeriod } from '@/lib/discord/activity'
import { getKstDateRange } from '@/lib/discord/activityHelpers'
import { planAccessChanges, resolveAccess, type AccessRecord, type BotAccount } from './rules'

/** 권한이 없는 상태가 이만큼 이어져야 탈퇴시킨다(봇의 일시적 오류 방지). */
const GRACE_MS = 30 * 60 * 1000
/** 약 100년. Supabase 는 무기한 차단 값이 따로 없다. */
const BAN_DURATION = '876000h'

function maxPerRun(): number {
  const value = Number(process.env.BOT_WITHDRAW_MAX_PER_RUN ?? '3')
  return Number.isInteger(value) && value >= 0 ? value : 3
}

type MemberRow = { id: string; member_name: string; discord_id: string; user_id: string | null; status: string }

export type WithdrawalResult =
  | { status: 'unavailable' }
  | { status: 'done' | 'blocked' | 'dry_run'; observed: number; withdrawn: string[]; restored: string[]; failed: number }

async function setBan(userId: string | null, banned: boolean) {
  if (!userId) return
  const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, { ban_duration: banned ? BAN_DURATION : 'none' })
  if (error) throw new Error(`로그인 차단 변경 실패: ${error.message}`)
}

function assertOk(error: { message: string } | null, label: string) {
  if (error) throw new Error(`${label}: ${error.message}`)
}

async function withdraw(member: MemberRow) {
  // 상태를 먼저 바꾼다 — 차단이 실패해도 승인 게이트가 이용을 막는다.
  const { error } = await supabaseAdmin
    .from('members').update({ status: 'withdrawn' }).eq('id', member.id).eq('status', 'approved')
  assertOk(error, '탈퇴 처리 실패')
  const { error: recordError } = await supabaseAdmin
    .from('member_withdrawals').update({ withdrawn_at: new Date().toISOString() }).eq('member_id', member.id)
  assertOk(recordError, '탈퇴 기록 실패')
  await setBan(member.user_id, true)
}

/** 탈퇴를 푼다. 권한이 돌아왔을 때(크론)와 관리자가 다시 승인할 때 쓴다. status 는 호출자가 정한다. */
export async function liftWithdrawal(memberId: string, userId: string | null) {
  await setBan(userId, false)
  const { error } = await supabaseAdmin.from('member_withdrawals').delete().eq('member_id', memberId)
  assertOk(error, '탈퇴 기록 정리 실패')
}

/**
 * 디스코드 권한이 없는 승인 멤버를 탈퇴 처리한다. 기록(포인트·내전)은 지우지 않는다.
 * feed 가 null 이어도 활동 요약의 in_guild/role_ids 만으로 판정한다.
 */
export async function applyRoleWithdrawals(
  feed: BotAccount[] | null,
  admins: { discordIds: Set<string>; userIds: Set<string> },
  dryRun: boolean,
): Promise<WithdrawalResult> {
  // 최근 활동이 없는 사람도 목록에 들어오도록 넓게 조회한다.
  const activity = await fetchDiscordGuildActivityForPeriod(getKstDateRange(new Date(), 365))
  if (activity.status !== 'ready') return { status: 'unavailable' }

  const [{ data: memberRows, error }, { data: recordRows, error: recordError }] = await Promise.all([
    supabaseAdmin.from('members').select('id, member_name, discord_id, user_id, status').not('discord_id', 'is', null),
    supabaseAdmin.from('member_withdrawals').select('member_id, role_missing_since, withdrawn_at'),
  ])
  assertOk(error, '멤버 조회 실패')
  assertOk(recordError, '탈퇴 기록 조회 실패')

  const roles = new Map(activity.members.map((m) => [m.userId, { inGuild: m.inGuild, roleCount: m.roleCount }]))
  const feedStatus = new Map((feed ?? []).map((a) => [a.discordId, a.status]))
  const records = new Map<string, AccessRecord>(
    (recordRows ?? []).map((r) => [r.member_id as string, { roleMissingSince: r.role_missing_since, withdrawnAt: r.withdrawn_at }]),
  )
  const members = ((memberRows ?? []) as MemberRow[]).filter(
    (m) => !admins.discordIds.has(m.discord_id) && !(m.user_id && admins.userIds.has(m.user_id)),
  )
  const byId = new Map(members.map((m) => [m.id, m]))
  const plan = planAccessChanges(
    members.map((m) => ({
      id: m.id,
      status: m.status,
      access: resolveAccess(roles.get(m.discord_id) ?? null, feedStatus.get(m.discord_id) ?? null),
    })),
    records,
    { now: Date.now(), graceMs: GRACE_MS, maxPerRun: maxPerRun() },
  )
  const names = (ids: string[]) => ids.map((id) => byId.get(id)?.member_name ?? id)

  if (dryRun) {
    // 아직 유예 중인 사람까지 보여준다 — 켜기 전에 누가 대상인지 확인하는 용도.
    return { status: 'dry_run', observed: plan.observe.length, withdrawn: names([...plan.withdraw, ...plan.observe]), restored: names(plan.restore), failed: 0 }
  }

  if (plan.observe.length) {
    const { error: observeError } = await supabaseAdmin.from('member_withdrawals').upsert(
      plan.observe.map((id) => ({ member_id: id, role_missing_since: new Date().toISOString(), withdrawn_at: null })),
    )
    assertOk(observeError, '권한 없음 기록 실패')
  }
  if (plan.clear.length) {
    const { error: clearError } = await supabaseAdmin.from('member_withdrawals').delete().in('member_id', plan.clear)
    assertOk(clearError, '권한 기록 정리 실패')
  }

  const withdrawn: string[] = []
  const restored: string[] = []
  let failed = 0
  const run = async (ids: string[], done: string[], action: (m: MemberRow) => Promise<void>) => {
    for (const id of ids) {
      const member = byId.get(id)
      if (!member) continue
      try {
        await action(member)
        done.push(member.member_name)
      } catch (e) {
        failed += 1
        console.error('[bot-accounts] 탈퇴/복구 실패', e instanceof Error ? e.message : '오류 발생')
      }
    }
  }
  await run(plan.restore, restored, async (m) => {
    await liftWithdrawal(m.id, m.user_id)
    const { error: restoreError } = await supabaseAdmin
      .from('members').update({ status: 'approved', approved_at: new Date().toISOString() }).eq('id', m.id).eq('status', 'withdrawn')
    assertOk(restoreError, '복구 실패')
  })
  if (plan.blocked) {
    console.error(`[bot-accounts] 탈퇴 대상 ${plan.withdraw.length}명이 1회 한도를 넘어 중단`)
    return { status: 'blocked', observed: plan.observe.length, withdrawn: [], restored, failed }
  }
  await run(plan.withdraw, withdrawn, withdraw)
  return { status: 'done', observed: plan.observe.length, withdrawn, restored, failed }
}
