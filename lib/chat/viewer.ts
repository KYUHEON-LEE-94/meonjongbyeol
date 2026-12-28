import 'server-only'

import { getCurrentUser } from '@/lib/supabase/route'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { resolveAvatarUrl, withAvatarColumn } from '@/lib/members/avatar'
import { CHAT_NAME_MAX } from '@/lib/chat/constants'
import type { ChatState } from '@/lib/chat/types'

export type ChatViewer =
  | { kind: 'anon' }
  | { kind: 'error'; message: string }
  | { kind: 'ok'; state: ChatState; member: { id: string; name: string; avatar: string | null } | null }

type MemberRow = {
  id: string
  member_name: string | null
  status: string | null
  discord_avatar_url?: string | null
}

/**
 * 채팅 권한 판정. ★ `members.user_id = 세션 user id` 매칭만 한다(discord_id 폴백 없음).
 * realtime.messages RLS 수신 조건(auth.uid() = members.user_id)과 같아야
 * "보낼 수는 있는데 받지 못하는" 불일치가 생기지 않는다.
 */
export async function getChatViewer(): Promise<ChatViewer> {
  const user = await getCurrentUser()
  if (!user) return { kind: 'anon' }

  const { data, error } = await withAvatarColumn((cols) =>
    supabaseAdmin
      .from('members')
      .select(`id,member_name,status${cols}`)
      .eq('user_id', user.id)
      .maybeSingle(),
  )
  if (error) {
    console.error('[chat] member lookup failed', error.code ?? '', error.message ?? '')
    return { kind: 'error', message: '멤버 정보를 불러오지 못했습니다.' }
  }
  const row = data as MemberRow | null
  if (!row) return { kind: 'ok', state: 'not_member', member: null }

  const state: ChatState =
    row.status === 'approved' ? 'ready' : row.status === 'rejected' || row.status === 'withdrawn' ? 'rejected' : 'pending'
  if (state !== 'ready') return { kind: 'ok', state, member: null }

  const name = [...(row.member_name ?? '').trim()].slice(0, CHAT_NAME_MAX).join('') || '멤버'
  return { kind: 'ok', state, member: { id: row.id, name, avatar: resolveAvatarUrl(row) } }
}
