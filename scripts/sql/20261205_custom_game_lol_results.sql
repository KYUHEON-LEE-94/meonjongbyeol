-- ============================================================================
-- 20261205 롤 협곡 내전 결과(승리 팀) + 팀 구성 스냅샷 + 멤버 내전 전적 집계
-- ============================================================================
-- 실행 위치: Supabase 대시보드 → SQL Editor
-- 순서: ★ SQL 먼저 → 배포 나중. (코드는 미적용이어도 degrade: 결과 UI 숨김 / 쓰기 503 / /lol 섹션 숨김)
-- 전제: 20260731(position) · 20260732(guest_name) · 20260913(lol_slots advisory lock 규약) 적용 완료.
-- 레거시 custom_game_results / custom_game_rounds 는 20261201 에서 DROP 됨 — 재사용하지 않는다(이름도 다르게).
--
-- 바꾸는 것: 새 테이블 2, 인덱스, RLS enable(정책 0개 = B 그룹), RPC 3(service_role 전용)
-- 바꾸지 않는 것: 기존 테이블/컬럼 0, publication 0줄, end_custom_game_and_award_points 무변경.
--
-- ⚠ 확정 판정은 SQL 이 하지 않는다 — 서버 TS getConfirmedMemberIds() 결과를 p_confirmed 로 받는다.
-- ⚠ p_recorded_by 는 서버가 세션에서 해석한 member id(관리자가 members 미연결이면 null).
-- ⚠ 멤버 FK 는 on delete set null — 추방 라우트 CHILD_TABLES 에 이 테이블들을 추가하지 말 것.
-- ⚠ 스냅샷 WHERE 는 lib/customGames/lolSlots.ts filterConfirmedSlots() 와 같은 규칙이다
--   (round 1 + 외부인 라벨 또는 확정 멤버). 한쪽을 바꾸면 양쪽을 같이 바꾼다.
-- ⚠ record_lol_result 의 반환 컬럼은 out_ 접두사다 — 테이블 컬럼(status/winner_team)과의
--   plpgsql 이름 충돌(42702)을 원천 차단한다. TS(lib/customGames/lolResults.ts)도 같은 이름으로 파싱한다.
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- STEP 1. 결과 헤더 (내전당 1행)
-- ---------------------------------------------------------------------------
create table if not exists public.custom_game_lol_results (
  game_id      uuid primary key references public.custom_games(id) on delete cascade,
  winner_team  smallint not null check (winner_team in (1, 2)),
  recorded_by  uuid references public.members(id) on delete set null,
  recorded_at  timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- STEP 2. 기록 시점 팀 구성 스냅샷
--   display_name = 기록 시점 멤버명 또는 외부인 라벨.
--   멤버가 추방되면 member_id 만 null 이 되고(is_guest=false 유지) 행은 남는다.
-- ---------------------------------------------------------------------------
create table if not exists public.custom_game_lol_result_players (
  id            bigint generated always as identity primary key,
  game_id       uuid not null references public.custom_game_lol_results(game_id) on delete cascade,
  team_index    smallint not null check (team_index in (1, 2)),
  position      text check (position is null or position in ('top', 'jungle', 'mid', 'adc', 'support')),
  member_id     uuid references public.members(id) on delete set null,
  guest_name    text,
  display_name  text not null,
  is_guest      boolean not null,
  constraint custom_game_lol_result_players_identity_chk check (
    (is_guest and member_id is null and guest_name is not null)
    or (not is_guest and guest_name is null)
  )
);

create unique index if not exists custom_game_lol_result_players_member_uniq
  on public.custom_game_lol_result_players(game_id, member_id) where member_id is not null;
create unique index if not exists custom_game_lol_result_players_pos_uniq
  on public.custom_game_lol_result_players(game_id, team_index, position) where position is not null;
create index if not exists custom_game_lol_result_players_game_idx
  on public.custom_game_lol_result_players(game_id);
create index if not exists custom_game_lol_result_players_member_idx
  on public.custom_game_lol_result_players(member_id) where member_id is not null;

-- ---------------------------------------------------------------------------
-- STEP 3. RLS — B 그룹(정책 0개). 공개 집계는 서버(service role RPC) 경유.
-- ---------------------------------------------------------------------------
alter table public.custom_game_lol_results enable row level security;
alter table public.custom_game_lol_result_players enable row level security;

-- ---------------------------------------------------------------------------
-- STEP 4. record_lol_result — 기록(최초: 스냅샷 생성) / 수정(승리 팀만 교체)
--   out_status: 'recorded' | 'updated' | 'noop' | 'not_found' | 'not_rift' | 'not_ended'
--               | 'invalid' | 'empty_team' | 'no_members'
--   ★ custom_games for update 금지(참가 INSERT FK 와 충돌) — 슬롯 RPC 와 같은 advisory 키로 직렬화.
-- ---------------------------------------------------------------------------
create or replace function public.record_lol_result(
  p_game_id uuid,
  p_winner_team int,
  p_recorded_by uuid,
  p_confirmed uuid[]
)
returns table(
  out_status text,
  out_winner_team int,
  out_team1_count int,
  out_team2_count int,
  out_member_count int
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
  v_mode text;
  v_status text;
  v_prev smallint;
  v_t1 int := 0;
  v_t2 int := 0;
  v_members int := 0;
begin
  if p_game_id is null or p_winner_team is null or p_winner_team not in (1, 2) then
    return query select 'invalid'::text, null::int, 0, 0, 0;
    return;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('lol_slots:' || p_game_id::text, 0));

  select g.game_kind, g.lol_mode, g.status
    into v_kind, v_mode, v_status
    from public.custom_games g
   where g.id = p_game_id;

  if not found then
    return query select 'not_found'::text, null::int, 0, 0, 0;
    return;
  end if;
  if v_kind is distinct from 'lol' or v_mode is distinct from 'rift' then
    return query select 'not_rift'::text, null::int, 0, 0, 0;
    return;
  end if;
  if v_status is null or v_status not in ('ended', 'in_progress') then
    return query select 'not_ended'::text, null::int, 0, 0, 0;
    return;
  end if;

  -- 이미 기록됨 → 승리 팀만 교체(스냅샷 유지: 이후 추방돼도 전적이 흔들리지 않게)
  select r.winner_team
    into v_prev
    from public.custom_game_lol_results r
   where r.game_id = p_game_id
     for update;

  if found then
    select count(*) filter (where p.team_index = 1)::int,
           count(*) filter (where p.team_index = 2)::int,
           count(*) filter (where not p.is_guest)::int
      into v_t1, v_t2, v_members
      from public.custom_game_lol_result_players p
     where p.game_id = p_game_id;

    if v_prev = p_winner_team then
      return query select 'noop'::text, p_winner_team, v_t1, v_t2, v_members;
      return;
    end if;

    update public.custom_game_lol_results r
       set winner_team = p_winner_team,
           recorded_by = p_recorded_by,
           updated_at = pg_catalog.now()
     where r.game_id = p_game_id;

    return query select 'updated'::text, p_winner_team, v_t1, v_t2, v_members;
    return;
  end if;

  -- 최초 기록: 표시 필터(filterConfirmedSlots)와 같은 규칙으로 집계 후 검증
  select count(*) filter (where t.team_index = 1)::int,
         count(*) filter (where t.team_index = 2)::int,
         count(*) filter (where t.member_id is not null)::int
    into v_t1, v_t2, v_members
    from public.custom_game_teams t
   where t.custom_game_id = p_game_id
     and t.round_number = 1
     and t.team_index in (1, 2)
     and (
       (t.member_id is null and nullif(pg_catalog.btrim(t.guest_name), '') is not null)
       or t.member_id = any(coalesce(p_confirmed, '{}'::uuid[]))
     );

  if v_t1 = 0 or v_t2 = 0 then
    return query select 'empty_team'::text, null::int, v_t1, v_t2, v_members;
    return;
  end if;
  if v_members = 0 then
    return query select 'no_members'::text, null::int, v_t1, v_t2, v_members;
    return;
  end if;

  insert into public.custom_game_lol_results (game_id, winner_team, recorded_by)
  values (p_game_id, p_winner_team, p_recorded_by);

  insert into public.custom_game_lol_result_players
    (game_id, team_index, position, member_id, guest_name, display_name, is_guest)
  select p_game_id,
         t.team_index,
         t.position,
         t.member_id,
         case when t.member_id is null then pg_catalog.btrim(t.guest_name) end,
         coalesce(m.member_name, pg_catalog.btrim(t.guest_name), '알 수 없음'),
         t.member_id is null
    from public.custom_game_teams t
    left join public.members m on m.id = t.member_id
   where t.custom_game_id = p_game_id
     and t.round_number = 1
     and t.team_index in (1, 2)
     and (
       (t.member_id is null and nullif(pg_catalog.btrim(t.guest_name), '') is not null)
       or t.member_id = any(coalesce(p_confirmed, '{}'::uuid[]))
     );

  return query select 'recorded'::text, p_winner_team, v_t1, v_t2, v_members;
end;
$$;

-- ---------------------------------------------------------------------------
-- STEP 5. delete_lol_result — 결과 취소(스냅샷 cascade 삭제). 반환: 'deleted' | 'none'
-- ---------------------------------------------------------------------------
create or replace function public.delete_lol_result(p_game_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_game_id is null then
    return 'none';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('lol_slots:' || p_game_id::text, 0));
  delete from public.custom_game_lol_results r where r.game_id = p_game_id;
  if found then
    return 'deleted';
  end if;
  return 'none';
end;
$$;

-- ---------------------------------------------------------------------------
-- STEP 6. lol_custom_game_member_stats — 승인 멤버 공개 집계
--   PostgREST max_rows(1000) 상한을 피하려고 group by 로 멤버당 1행만 돌려준다.
--   out_recent = 최근 5경기 W/L 문자열(최신이 왼쪽). 경기 시각 = coalesce(ended_at, recorded_at).
--   외부인(is_guest)·추방된 멤버(member_id null)·미승인 멤버는 집계에서 빠진다.
-- ---------------------------------------------------------------------------
create or replace function public.lol_custom_game_member_stats()
returns table(
  out_member_id uuid,
  out_games int,
  out_wins int,
  out_losses int,
  out_last_played_at timestamptz,
  out_recent text
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.member_id,
         count(*)::int,
         (count(*) filter (where p.team_index = r.winner_team))::int,
         (count(*) filter (where p.team_index <> r.winner_team))::int,
         max(coalesce(g.ended_at, r.recorded_at)),
         pg_catalog.left(
           pg_catalog.string_agg(
             case when p.team_index = r.winner_team then 'W' else 'L' end,
             ''
             order by coalesce(g.ended_at, r.recorded_at) desc, r.game_id
           ),
           5
         )
    from public.custom_game_lol_result_players p
    join public.custom_game_lol_results r on r.game_id = p.game_id
    join public.custom_games g on g.id = r.game_id
    join public.members m on m.id = p.member_id and m.status = 'approved'
   where p.member_id is not null
     and not p.is_guest
   group by p.member_id;
$$;

-- ---------------------------------------------------------------------------
-- STEP 7. 권한 — service_role 전용
-- ---------------------------------------------------------------------------
revoke all on function public.record_lol_result(uuid, int, uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.delete_lol_result(uuid) from public, anon, authenticated;
revoke all on function public.lol_custom_game_member_stats() from public, anon, authenticated;
grant execute on function public.record_lol_result(uuid, int, uuid, uuid[]) to service_role;
grant execute on function public.delete_lol_result(uuid) to service_role;
grant execute on function public.lol_custom_game_member_stats() to service_role;

commit;

-- ---------------------------------------------------------------------------
-- 검증:
-- select tablename, rowsecurity from pg_tables where tablename like 'custom_game_lol_result%';
--   → true, true
-- select count(*) from pg_policies where tablename like 'custom_game_lol_result%';
--   → 0
-- select has_function_privilege('authenticated', 'public.record_lol_result(uuid,int,uuid,uuid[])', 'execute');
--   → false
-- select has_function_privilege('anon', 'public.lol_custom_game_member_stats()', 'execute');
--   → false
-- select * from public.lol_custom_game_member_stats();
--   → 에러 없이
-- select * from public.record_lol_result('<ended rift game id>', 1, null, array['<member uuid>']::uuid[]);
--   → out_status = 'recorded' (같은 팀 재호출 'noop', 반대 팀 'updated')
-- select public.delete_lol_result('<game id>');
--   → 'deleted' (다시 부르면 'none')
--
-- 롤백(배포 코드를 먼저 되돌린 뒤. 기록 데이터 소실):
-- drop function if exists public.lol_custom_game_member_stats();
-- drop function if exists public.delete_lol_result(uuid);
-- drop function if exists public.record_lol_result(uuid, int, uuid, uuid[]);
-- drop table if exists public.custom_game_lol_result_players;
-- drop table if exists public.custom_game_lol_results;
