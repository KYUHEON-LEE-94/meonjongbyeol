-- ============================================================================
-- 20261201_drop_legacy_tft.sql
--   TFT(롤체) 시절 레거시 테이블·컬럼·함수를 DROP 한다 (2026-11-25 리모델링 후속 정리).
--   실행 위치: Supabase 대시보드 -> SQL Editor
--
--   ⚠⚠ 되돌릴 수 없다. 실행 전에 Supabase 백업(Database → Backups / PITR)을 확인한다.
--   ⚠⚠ 이번만 순서가 반대다: **이 SQL 을 추가한 커밋이 배포된 뒤에** 실행한다.
--       배포된 코드는 아래 테이블·컬럼을 읽지 않으며, 추방(DELETE /api/admin/members/[id])은
--       레거시 테이블이 있으면 정리하고 없으면(42P01/PGRST205) 무시한다 → SQL 실행 전후 모두 동작.
--       반대로 옛 코드가 떠 있는 상태에서 실행하면 추방이 hall_of_fame update 에서 500 이 된다.
--
--   전제: 20260726_riot_accounts.sql, 20260729_lol_puuid.sql, 20260816_achievements_and_profile_themes.sql 적용 완료.
--   멱등: 전부 if exists / 카탈로그 조회 기반이라 재실행해도 안전하다.
--   트랜잭션: 하나라도 실패하면 전부 롤백된다(STEP 1 의존성 점검이 raise exception 하면 아무것도 바뀌지 않는다).
--
--   cascade 는 쓰지 않는다 — 예상 못 한 뷰·FK 가 있으면 조용히 함께 지우는 대신 에러로 멈춘다.
--   supabase_realtime publication 에 테이블이 들어 있어도 drop table 이 자동으로 빠진다(별도 조치 불필요).
--
--   유지(DROP 하지 않음):
--     · custom_game_guests          — 정원 계산(effectiveMemberCapacity)에 사용 중
--     · riot_accounts.riot_puuid    — synced 판정 폴백 + unique(riot_puuid) 선점 방어
--     · members.profile_image_path  — steam_shared_with_member RPC 의 returns table 에 포함돼 있다.
--                                     DROP 하려면 RPC 재정의(시그니처 변경)가 필요해 이번 범위에서 뺐다.
--     · calendar_system_events 의 source='tft_patch_note' 과거 행 — FK 없음, 표시용 이력
--     · point_ledger reason='hall_of_fame' 과거 행, achievement_titles 의 'N시즌 챌린저'(영구 칭호, 보유 이력 보존)
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- STEP 0. 살아 있는 칭호 RPC 에서 TFT 참조 제거 (DROP 대상 테이블을 읽고 있었다)
--   refresh_member_title_achievements / list_my_title_achievements 는 /api/me/titles·동기화가 계속 호출한다.
--   20260816 원본에서 'tft_win_streak_3'(tft_matches/tft_match_participants)와
--   '시즌 챌린저' 소급(member_rank_history/seasons) 부분만 뺐다. 나머지(출석왕·운영자·스팀왕·종겜왕)는 동일.
--   이미 보유한 '시즌 챌린저' 영구 칭호는 member_title_inventory 에 그대로 남는다.
-- ---------------------------------------------------------------------------
create or replace function public.refresh_member_title_achievements(p_member_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare v_day date; v_i integer; v_steam_minutes integer := 0;
begin
  -- 10일 연속 로그인(원장의 KST 날짜)을 확인해 영구 칭호만 보유 처리한다.
  for v_i in 0..9 loop
    v_day := (now() at time zone 'Asia/Seoul')::date - v_i;
    if not exists (select 1 from public.point_ledger p where p.member_id=p_member_id and p.reason='daily_login' and (p.created_at at time zone 'Asia/Seoul')::date=v_day) then exit; end if;
    if v_i=9 then insert into public.member_title_inventory(member_id,title_id)
      select p_member_id,id from public.achievement_titles where key='attendance_king' on conflict do nothing; end if;
  end loop;
  -- 조건형 상태가 바뀌면 기존 장착도 즉시 정리한다(조건이 사라진 칭호는 여기서 자동 해제된다).
  select coalesce(sum(o.playtime_2weeks),0) into v_steam_minutes from public.steam_owned_games o where o.member_id=p_member_id;
  delete from public.member_equipped_titles e using public.achievement_titles t where e.member_id=p_member_id and e.title_id=t.id and t.kind='conditional' and not (
    -- 관리자 페이지 방문 전에는 admins.user_id가 아직 비어 있을 수 있으므로
    -- Discord 사전등록(admins.discord_id)도 같은 운영자 권한으로 판정한다.
    (t.condition_key='operator' and exists(select 1 from public.members m join public.admins a on a.user_id=m.user_id or (a.discord_id is not null and a.discord_id=m.discord_id) where m.id=p_member_id)) or
    (t.condition_key='steam_king' and v_steam_minutes>=3000) or
    (t.condition_key='variety_game_king' and v_steam_minutes>=6000)
  );
end $$;

create or replace function public.list_my_title_achievements(p_member_id uuid) returns table(id uuid,key text,label text,description text,kind text,available boolean,equipped_slot smallint) language sql security definer set search_path='' as $$
 select t.id,t.key,t.label,t.description,t.kind,
   (i.title_id is not null or (t.condition_key='operator' and exists(select 1 from public.members m join public.admins a on a.user_id=m.user_id or (a.discord_id is not null and a.discord_id=m.discord_id) where m.id=p_member_id)) or (t.condition_key='steam_king' and coalesce((select sum(playtime_2weeks) from public.steam_owned_games where member_id=p_member_id),0)>=3000) or (t.condition_key='variety_game_king' and coalesce((select sum(playtime_2weeks) from public.steam_owned_games where member_id=p_member_id),0)>=6000)) as available,
   e.slot from public.achievement_titles t left join public.member_title_inventory i on i.title_id=t.id and i.member_id=p_member_id left join public.member_equipped_titles e on e.title_id=t.id and e.member_id=p_member_id where t.is_active order by t.sort_order,t.label;
$$;

revoke all on function public.refresh_member_title_achievements(uuid), public.list_my_title_achievements(uuid) from public, anon, authenticated;
grant execute on function public.refresh_member_title_achievements(uuid), public.list_my_title_achievements(uuid) to service_role;

-- 조건(TFT 매치)이 사라진 조건형 칭호는 목록·공개 카드에서 숨긴다. 장착분은 refresh 가 해제한다.
update public.achievement_titles set is_active = false where key = 'tft_win_streak_3' and is_active;

-- ---------------------------------------------------------------------------
-- STEP 1. 의존성 점검 — DROP 대상 테이블·컬럼을 참조하는 함수/뷰가 남아 있으면 중단
--   plpgsql/sql 함수 본문은 의존성 추적이 안 돼 DROP 이 막지 못하고, 호출 시점에 런타임 에러가 난다.
--   그래서 prosrc 를 직접 검색한다. 이번에 함께 DROP 하는 레거시 함수는 제외한다.
--   member_primary_account 뷰는 `select *` 라 tft_* 를 포함하지만 STEP 3/6 에서 drop → 재생성하므로 제외한다.
--   ⚠ riot_puuid 는 riot_accounts(유지)·custom_game_guests(유지)에도 있어 오탐일 수 있다.
--     걸리면 함수 본문이 members.riot_puuid 를 읽는지 확인하고, 아니라면 이 패턴에서 riot_puuid 를 빼고 다시 실행한다.
-- ---------------------------------------------------------------------------
do $$
declare
  v_pattern constant text :=
    '\m(seasons|hall_of_fame|tft_matches|tft_match_participants|member_rank_history|custom_game_rounds|custom_game_results|custom_game_guest_results|tft_patch_notes|tft_patch_note_sync_state|weekly_rank_report_state|riot_puuid|tft_[a-z0-9_]+)\M';
  v_legacy_funcs constant text[] := array[
    'rollover_tft_season',
    'claim_tft_patch_note_sync',
    'finish_tft_patch_note_sync',
    'record_tft_patch_note_calendar_event',
    'claim_weekly_rank_report',
    'release_weekly_rank_report'
  ];
  v_hits text;
  v_view_hits text;
begin
  select string_agg(format('function %I.%I', n.nspname, p.proname), ', ' order by n.nspname, p.proname)
    into v_hits
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.prosrc ~ v_pattern
     and not (p.proname = any(v_legacy_funcs))
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e'); -- 확장 소유 함수 제외

  select string_agg(format('view %I.%I', v.schemaname, v.viewname), ', ' order by v.viewname)
    into v_view_hits
    from pg_views v
   where v.schemaname = 'public'
     and v.definition ~ v_pattern
     and v.viewname <> 'member_primary_account';

  if v_hits is not null or v_view_hits is not null then
    raise exception '[20261201] 레거시 테이블·컬럼을 참조하는 객체가 남아 있어 중단합니다: %',
      concat_ws(', ', v_hits, v_view_hits)
      using hint = '해당 함수/뷰를 재정의하거나 이 SQL 의 DROP 대상에서 빼고 다시 실행하세요. (트랜잭션 전체 롤백)';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- STEP 2. 레거시 함수·트리거 DROP
--   rollover_tft_season(시즌 마감·명예의 전당), claim/finish_tft_patch_note_sync(TFT 패치노트 동기화),
--   record_tft_patch_note_calendar_event(+ tft_patch_notes 트리거), claim/release_weekly_rank_report(주간 리포트 CAS)
--   오버로드까지 전부 지우도록 카탈로그에서 시그니처를 찾아 DROP 한다.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.tft_patch_notes') is not null then
    drop trigger if exists tft_patch_notes_calendar_system_event on public.tft_patch_notes;
  end if;
end $$;

do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname = any(array[
         'rollover_tft_season',
         'claim_tft_patch_note_sync',
         'finish_tft_patch_note_sync',
         'record_tft_patch_note_calendar_event',
         'claim_weekly_rank_report',
         'release_weekly_rank_report'
       ])
  loop
    execute format('drop function %s', r.sig);
    raise notice '[20261201] dropped function %', r.sig;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- STEP 3. 대표 계정 뷰를 잠시 내린다 (select * 라 riot_accounts.tft_* 컬럼 DROP 을 막는다)
--   앱 코드는 이 뷰를 읽지 않는다(검증 쿼리용). STEP 6 에서 같은 정의로 재생성한다.
-- ---------------------------------------------------------------------------
drop view if exists public.member_primary_account;

-- ---------------------------------------------------------------------------
-- STEP 4. 레거시 테이블 DROP — 자식 → 부모 순서 (cascade 금지)
-- ---------------------------------------------------------------------------
drop table if exists public.custom_game_guest_results;
drop table if exists public.custom_game_results;
drop table if exists public.custom_game_rounds;
drop table if exists public.tft_match_participants;
drop table if exists public.tft_matches;
drop table if exists public.member_rank_history;
drop table if exists public.hall_of_fame;
drop table if exists public.tft_patch_notes;
drop table if exists public.tft_patch_note_sync_state;
drop table if exists public.weekly_rank_report_state;
drop table if exists public.seasons;

-- ---------------------------------------------------------------------------
-- STEP 5. 레거시 컬럼 DROP
--   members: tft_* 전부(tft_summoner_id·tft_recent5·솔로/더블업·*_prev 포함) + riot_puuid(TFT 키 PUUID, 미러링 중단된 동결 값)
--   riot_accounts: tft_* 전부 (riot_puuid 는 유지)
-- ---------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select c.table_name, c.column_name
      from information_schema.columns c
     where c.table_schema = 'public'
       and (
         (c.table_name in ('members', 'riot_accounts') and c.column_name like 'tft\_%')
         or (c.table_name = 'members' and c.column_name = 'riot_puuid')
       )
     order by c.table_name, c.column_name
  loop
    execute format('alter table public.%I drop column if exists %I', r.table_name, r.column_name);
    raise notice '[20261201] dropped column %.%', r.table_name, r.column_name;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- STEP 6. 대표 계정 뷰 재생성 (20260726 STEP 4 와 동일한 정의)
-- ---------------------------------------------------------------------------
create or replace view public.member_primary_account as
select distinct on (member_id) *
  from public.riot_accounts
 order by member_id, is_primary desc, account_no asc;

commit;

-- ---------------------------------------------------------------------------
-- 검증 (실행 후)
-- ---------------------------------------------------------------------------
-- select table_name from information_schema.tables
--  where table_schema='public' and table_name in ('seasons','hall_of_fame','tft_matches','tft_match_participants',
--    'member_rank_history','custom_game_rounds','custom_game_results','custom_game_guest_results',
--    'tft_patch_notes','tft_patch_note_sync_state','weekly_rank_report_state');            -- 0 rows
-- select table_name, column_name from information_schema.columns
--  where table_schema='public' and table_name in ('members','riot_accounts')
--    and (column_name like 'tft\_%' or (table_name='members' and column_name='riot_puuid')); -- 0 rows
-- select proname from pg_proc where proname in ('rollover_tft_season','claim_tft_patch_note_sync',
--    'finish_tft_patch_note_sync','record_tft_patch_note_calendar_event','claim_weekly_rank_report',
--    'release_weekly_rank_report');                                                          -- 0 rows
-- select * from public.list_my_title_achievements('<member-uuid>');                          -- 에러 없이 반환
-- select public.refresh_member_title_achievements('<member-uuid>');                          -- 에러 없이 반환
--
-- 롤백: 불가(데이터 삭제). 백업에서 복원한다.
