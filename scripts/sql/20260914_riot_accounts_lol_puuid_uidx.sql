-- ============================================================================
-- 20260914 riot_accounts.lol_puuid 부분 유니크 인덱스 — 같은 롤 계정 중복 등록 차단
-- ============================================================================
-- 실행 위치: Supabase 대시보드 → SQL Editor
-- 전제: 20260726(riot_accounts) · 20260729(lol_puuid 컬럼) 적용 완료.
-- 순서: 배포 순서 무관. 코드는 23505 를 인덱스명으로 판별할 뿐이라 미적용이면 기존과 동일하게 동작한다.
--   권장: 코드 배포 먼저 → 이 SQL (인덱스가 먼저 생기면 구버전 코드가 위반을 일반 409/500 으로만 보여준다).
--
-- 왜 필요한가:
--   기존 방어는 riot_accounts_riotid_uidx(lower(game_name), lower(tagline)) 뿐이다(riot_puuid 는 레거시 동결).
--   Riot ID 문자열이 바뀐 같은 계정(이름 변경)은 문자열 유니크를 통과해 다른 멤버/슬롯에 또 등록된다.
--
-- 20260729 STEP 2 의 "키 교체 과도기에 23505 로 조용히 실패" 우려에 대한 반박:
--   - PUUID 는 키 종속 암호문이다. 키가 다르면 같은 계정이라도 값이 달라 서로 충돌하지 않는다.
--   - 같은 키에서 같은 값 = 실제로 같은 계정 → 막는 것이 맞다.
--   - 조용한 실패는 없다: 동기화 경로는 SyncError 409(고정 문구, 재시도 없음)로 명시화한다.
--
-- ⚠ 인덱스명은 lib/members/primaryAccount.ts 의 LOL_PUUID_UNIQUE_INDEX 와 반드시 같아야 한다.
-- ⚠ lol_puuid 원문은 외부(채팅·이슈·로그)에 공유하지 않는다. 필요하면 left(lol_puuid, 8) 만.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- STEP 0. (읽기 전용) 기존 중복 확인 — 0행이어야 STEP 2 인덱스가 생성된다.
-- ---------------------------------------------------------------------------
-- select left(r.lol_puuid, 8) as puuid_prefix, count(*) as cnt,
--        array_agg(r.id order by r.created_at, r.id) as account_ids,
--        array_agg(m.member_name order by r.created_at, r.id) as members,
--        array_agg(r.account_no order by r.created_at, r.id) as slots,
--        array_agg(r.is_primary order by r.created_at, r.id) as is_primary
--   from public.riot_accounts r
--   join public.members m on m.id = r.member_id
--  where r.lol_puuid is not null
--  group by r.lol_puuid
-- having count(*) > 1;

-- ---------------------------------------------------------------------------
-- STEP 1. (중복이 있을 때만) 정리 가이드
--   그룹별 최초 등록 1행(created_at, id)만 lol_puuid 를 유지하고, 나머지는 lol_puuid + 랭크 컬럼을 비운다.
--   그룹 전체를 비우지 않는다(다음 동기화에서 다시 소유권 경합이 생긴다).
--   비운 행의 계정은 다음 동기화에서 lol_puuid 를 재발급하려다 SyncError 409 로 드러난다 → 관리자가 계정 정리.
-- ---------------------------------------------------------------------------
-- with ranked as (
--   select id, row_number() over (partition by lol_puuid order by created_at, id) as rn
--     from public.riot_accounts
--    where lol_puuid is not null
-- )
-- update public.riot_accounts r
--    set lol_puuid = null,
--        lol_tier = null, lol_rank = null, lol_league_points = null,
--        lol_wins = null, lol_losses = null, lol_synced_at = null, last_synced_at = null
--   from ranked
--  where r.id = ranked.id and ranked.rn > 1;
--
-- 비운 행이 그 멤버의 (파생) 대표 계정이면 members.lol_* 캐시에 옛 랭크가 남는다. 먼저 확인:
-- select m.id, m.member_name, p.id as account_id
--   from public.members m
--   join public.member_primary_account p on p.member_id = m.id
--  where p.lol_puuid is null and p.lol_tier is null and m.lol_tier is not null;
-- 해당 멤버만 캐시를 비운다(확인한 id 로 한정):
-- update public.members
--    set lol_tier = null, lol_rank = null, lol_league_points = null,
--        lol_wins = null, lol_losses = null, lol_synced_at = null
--  where id in ('<확인한 member id>');
--
-- 정리 후 STEP 0 을 다시 실행해 0행인지 확인한다.

-- ---------------------------------------------------------------------------
-- STEP 2. 부분 유니크 인덱스 (멱등)
--   SQL Editor 는 트랜잭션으로 실행하므로 concurrently 를 쓰지 않는다(테이블이 작다).
-- ---------------------------------------------------------------------------
create unique index if not exists riot_accounts_lol_puuid_uidx
  on public.riot_accounts (lol_puuid)
  where lol_puuid is not null;

comment on column public.riot_accounts.lol_puuid is
  'LoL 키(RIOT_LOL_API_KEY) 기준 PUUID. 키 종속 암호문. 부분 유니크 riot_accounts_lol_puuid_uidx(20260914) — 같은 롤 계정 중복 등록 차단.';

-- ---------------------------------------------------------------------------
-- STEP 3. 검증
-- ---------------------------------------------------------------------------
-- (1) 1행, indexdef 에 WHERE (lol_puuid IS NOT NULL) 포함
-- select indexname, indexdef from pg_indexes
--  where schemaname = 'public' and tablename = 'riot_accounts' and indexname = 'riot_accounts_lol_puuid_uidx';
-- (2) STEP 0 재실행 → 0행

-- ---------------------------------------------------------------------------
-- 롤백
-- ---------------------------------------------------------------------------
-- drop index if exists public.riot_accounts_lol_puuid_uidx;
