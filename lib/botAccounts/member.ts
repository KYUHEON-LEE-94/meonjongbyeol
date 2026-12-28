import 'server-only'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { BOT_ACCOUNTS_ENABLED } from '@/lib/constants/features'

/** 봇이 계정을 발급한 멤버인가. 권한 부여가 곧 승인이라 첫 라이엇 등록에 재승인을 요구하지 않는다. */
export async function isBotIssuedMember(memberId: string): Promise<boolean> {
  if (!BOT_ACCOUNTS_ENABLED) return false
  const { data, error } = await supabaseAdmin
    .from('bot_accounts').select('discord_id').eq('member_id', memberId).eq('eligible', true).maybeSingle()
  if (error) console.error('[bot-accounts] 발급 여부 조회 실패', error.message)
  return Boolean(data)
}

/** 승인됐지만 롤·스팀을 아직 하나도 등록하지 않은 멤버. 로그인 직후 등록 화면으로 안내한다. */
export async function findMemberNeedingSetup(userId: string): Promise<{ memberName: string } | null> {
  if (!BOT_ACCOUNTS_ENABLED) return null
  const { data } = await supabaseAdmin
    .from('members').select('member_name, riot_game_name, steam_id64').eq('user_id', userId).eq('status', 'approved').maybeSingle()
  if (!data || data.riot_game_name || data.steam_id64) return null
  return { memberName: data.member_name }
}

/**
 * 봇 아이디로 쓰던 멤버가 디스코드 버튼으로 로그인했을 때, 멤버를 디스코드 로그인 유저로 옮겨 한 계정으로 합친다.
 * 봇 아이디 로그인은 항상 `members.user_id` 의 세션을 열므로, 옮긴 뒤에도 두 방법이 같은 계정으로 들어간다.
 *
 * ⚠ discordId 는 OAuth 로 방금 확인된 값이어야 한다(getDiscordId). 옮기는 대상은 봇이 만든 로그인 유저뿐이다 —
 *   다른 디스코드 로그인에 연결된 행은 계정 탈취를 막기 위해 바꾸지 않는다.
 */
export async function adoptDiscordLogin(
  discordId: string,
  userId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const retry = { ok: false as const, message: '로그인 처리 중 문제가 생겼어요. 잠시 후 다시 시도해주세요.' }
  const { data: member, error } = await supabaseAdmin
    .from('members').select('id, user_id, status').eq('discord_id', discordId).maybeSingle()
  if (error) {
    console.error('[bot-accounts] 디스코드 로그인 연결 조회 실패', error.message)
    return retry
  }
  if (!member) return { ok: true }
  // 새 디스코드 로그인에는 차단이 걸려 있지 않으므로 여기서 막는다.
  if (member.status === 'withdrawn') {
    return { ok: false, message: '디스코드 권한이 없어 탈퇴 처리된 계정이에요. 관리자에게 문의해주세요.' }
  }
  if (!member.user_id || member.user_id === userId) return { ok: true }

  const previousId = member.user_id as string
  const { data: previous, error: userError } = await supabaseAdmin.auth.admin.getUserById(previousId)
  if (userError || !previous.user) {
    console.error('[bot-accounts] 기존 로그인 유저 조회 실패', userError?.message ?? 'no user')
    return retry
  }
  if (previous.user.app_metadata?.account_source !== 'discord_bot') {
    return { ok: false, message: '이미 다른 로그인에 연결된 멤버예요. 관리자에게 문의해주세요.' }
  }

  const { data: moved, error: moveError } = await supabaseAdmin
    .from('members').update({ user_id: userId }).eq('id', member.id).eq('user_id', previousId).neq('status', 'withdrawn').select('id')
  if (moveError || !moved?.length) {
    console.error('[bot-accounts] 디스코드 로그인 연결 실패', moveError?.message ?? '동시 변경')
    return retry
  }
  // 봇이 만든 빈 로그인 유저만 지운다. 멤버·기록은 members 행에 그대로 있다.
  const { error: deleteError } = await supabaseAdmin.auth.admin.deleteUser(previousId)
  if (deleteError) console.error('[bot-accounts] 이전 로그인 유저 정리 실패', deleteError.message)
  return { ok: true }
}
