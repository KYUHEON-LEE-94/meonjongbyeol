-- ============================================================================
-- 20261207 사이트 전역 휘발성 채팅 — Realtime private 채널 'site-chat' 인가
-- ============================================================================
-- 실행: Supabase SQL Editor. 순서: SQL 먼저 → 배포 나중.
--   (미적용이어도 앱은 깨지지 않는다: private join 이 거부되어 채팅만 "준비 중"으로 degrade — fail closed)
-- 바꾸는 것: realtime.messages RLS 정책 2개 (topic='site-chat' 한정)
--   1) SELECT — approved 멤버만 broadcast·presence 수신
--   2) INSERT — approved 멤버의 presence track 만. ★ 클라이언트 broadcast 발송 불허.
--      메시지는 서버(/api/chat → service role REST broadcast, RLS 우회)만 보낸다.
-- 바꾸지 않는 것: public 테이블·컬럼·함수·publication 0. 메시지는 어디에도 저장하지 않는다.
-- ⚠ user_id 매칭만. auth.jwt() user_metadata(discord id)는 사용자가 수정 가능 → 신뢰 금지.
-- ⚠ members 의 authenticated select 정책(members_select_all, 20260909)에 의존. 좁히면 이 정책도 재설계.
-- ⚠ 대시보드 Realtime "Allow public access" 는 켜둔다(끄면 기존 공개 채널 custom-game:{id} 가 끊긴다).
-- ⚠ 'site-chat' 은 lib/chat/constants.ts CHAT_TOPIC 과 일치해야 한다.
-- ============================================================================

-- STEP 0. (읽기 전용) 기존 정책 확인 — authenticated 에 넓은 permissive 정책이 있으면 아래 제한이 무력화된다.
-- select policyname, cmd, roles, qual, with_check
--   from pg_policies where schemaname = 'realtime' and tablename = 'messages';

-- STEP 1. 수신
drop policy if exists site_chat_select_approved on realtime.messages;
create policy site_chat_select_approved
  on realtime.messages
  for select
  to authenticated
  using (
    (select realtime.topic()) = 'site-chat'
    and realtime.messages.extension in ('broadcast', 'presence')
    and exists (
      select 1 from public.members m
       where m.user_id = (select auth.uid())
         and m.status = 'approved'
    )
  );

-- STEP 2. 송신 — presence 만 (broadcast INSERT 정책은 만들지 않는다 = 클라 발송 차단)
drop policy if exists site_chat_insert_presence on realtime.messages;
create policy site_chat_insert_presence
  on realtime.messages
  for insert
  to authenticated
  with check (
    (select realtime.topic()) = 'site-chat'
    and realtime.messages.extension = 'presence'
    and exists (
      select 1 from public.members m
       where m.user_id = (select auth.uid())
         and m.status = 'approved'
    )
  );

-- STEP 3. 확인 (2행)
-- select policyname, cmd from pg_policies
--  where schemaname = 'realtime' and tablename = 'messages' and policyname like 'site_chat_%';

-- 롤백:
-- drop policy if exists site_chat_select_approved on realtime.messages;
-- drop policy if exists site_chat_insert_presence on realtime.messages;
