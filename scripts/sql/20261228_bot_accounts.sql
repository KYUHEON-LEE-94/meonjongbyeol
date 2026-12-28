-- ============================================================================
-- 20261228 디스코드 봇 발급 계정(아이디/비밀번호) + 권한 회수 시 자동 탈퇴
-- ============================================================================
-- 실행 위치: Supabase 대시보드 → SQL Editor
-- ⚠ 봇의 계정 발급 API 가 준비되기 전에는 실행·배포하지 않는다.
-- 순서: SQL 먼저 → 배포 → NEXT_PUBLIC_BOT_ACCOUNTS_ENABLED=true 로 재배포 → 크론 등록
--
-- 비밀번호 원문은 어디에도 저장하지 않는다(Argon2id 해시만).
-- 두 테이블 모두 B 그룹(RLS enable, 정책 0개) — anon/authenticated 완전 차단.
-- ============================================================================
begin;

-- STEP 1. 탈퇴 상태. 기록은 남기고 이용만 막는다(행 삭제 아님).
alter table public.members drop constraint if exists members_status_check;
alter table public.members add constraint members_status_check
  check (status in ('pending', 'approved', 'rejected', 'withdrawn'));

-- STEP 2. 봇 발급 계정. 멤버를 추방해도 행은 남긴다(set null) —
--         지우면 다음 크론이 추방된 멤버를 되살린다.
create table if not exists public.bot_accounts (
  discord_id       text primary key,
  member_id        uuid references public.members(id) on delete set null,
  login_id         text not null,
  password_hash    text,                      -- 아직 PW 를 받지 않은 사람은 null
  password_updated_at timestamptz,
  eligible         boolean not null,          -- 서버에 있고 역할이 1개 이상
  issued_at        timestamptz not null,
  failed_attempts  int not null default 0,
  attempt_window_started_at timestamptz,
  last_login_at    timestamptz,
  updated_at       timestamptz not null default now()
);
create unique index if not exists bot_accounts_login_id_uidx on public.bot_accounts (lower(login_id));
create unique index if not exists bot_accounts_member_id_uidx on public.bot_accounts (member_id) where member_id is not null;
alter table public.bot_accounts enable row level security;

-- STEP 3. 권한 없음 관측·자동 탈퇴 이력. withdrawn_at 이 있는 행만 자동 복구 대상이다.
create table if not exists public.member_withdrawals (
  member_id           uuid primary key references public.members(id) on delete cascade,
  role_missing_since  timestamptz not null default now(),
  withdrawn_at        timestamptz
);
alter table public.member_withdrawals enable row level security;

-- STEP 4. 로그인 시도 1회를 원자적으로 세고 계정을 돌려준다(10분에 10회).
create or replace function public.bot_account_login_attempt(p_login_id text)
returns table (
  out_discord_id text, out_member_id uuid, out_password_hash text, out_eligible boolean, out_allowed boolean
)
language sql
security definer
set search_path = ''
as $$
  update public.bot_accounts a
     set failed_attempts = case
           when a.attempt_window_started_at is null
             or a.attempt_window_started_at < pg_catalog.now() - interval '10 minutes' then 1
           else least(a.failed_attempts + 1, 1000) end,
         attempt_window_started_at = case
           when a.attempt_window_started_at is null
             or a.attempt_window_started_at < pg_catalog.now() - interval '10 minutes' then pg_catalog.now()
           else a.attempt_window_started_at end
   where pg_catalog.lower(a.login_id) = pg_catalog.lower(p_login_id)
  returning a.discord_id, a.member_id, a.password_hash, a.eligible, a.failed_attempts <= 10;
$$;

-- STEP 5. 비밀번호 재발급 시 기존 로그인 세션을 모두 끊는다.
create or replace function public.revoke_user_sessions(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from auth.sessions where user_id = p_user_id;
$$;

revoke all on function public.bot_account_login_attempt(text) from public, anon, authenticated;
revoke all on function public.revoke_user_sessions(uuid) from public, anon, authenticated;
grant execute on function public.bot_account_login_attempt(text) to service_role;
grant execute on function public.revoke_user_sessions(uuid) to service_role;

commit;

-- 검증:
-- select tablename, rowsecurity from pg_tables where tablename in ('bot_accounts','member_withdrawals'); → true, true
-- select count(*) from pg_policies where tablename in ('bot_accounts','member_withdrawals');            → 0
-- select has_function_privilege('authenticated','public.bot_account_login_attempt(text)','execute');    → false
-- select has_function_privilege('authenticated','public.revoke_user_sessions(uuid)','execute');         → false
--
-- 롤백(코드를 먼저 되돌린 뒤. withdrawn 멤버의 상태를 먼저 정한다):
-- update public.members set status = 'rejected' where status = 'withdrawn';
-- alter table public.members drop constraint members_status_check;
-- alter table public.members add constraint members_status_check check (status in ('pending','approved','rejected'));
-- drop function public.bot_account_login_attempt(text); drop function public.revoke_user_sessions(uuid);
-- drop table public.member_withdrawals; drop table public.bot_accounts;
