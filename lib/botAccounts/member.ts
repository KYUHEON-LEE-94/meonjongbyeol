import 'server-only'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { BOT_ACCOUNTS_ENABLED } from '@/lib/constants/features'

/** 봇이 계정을 발급한 멤버인가. 권한 부여가 곧 승인이라 첫 라이엇 등록에 재승인을 요구하지 않는다. */
export async function isBotIssuedMember(memberId: string): Promise<boolean> {
  if (!BOT_ACCOUNTS_ENABLED) return false
  const { data, error } = await supabaseAdmin
    .from('bot_accounts').select('discord_id').eq('member_id', memberId).eq('status', 'active').maybeSingle()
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
