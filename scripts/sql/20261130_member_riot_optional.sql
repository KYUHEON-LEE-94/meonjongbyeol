-- 20261130_member_riot_optional.sql
-- 멤버 등록 시 "라이엇 ID 또는 스팀 계정 중 최소 1개"만 필수로 바꾼다.
-- 스팀만으로 가입한 멤버는 members.riot_game_name / riot_tagline 이 null 이다.
--
-- ★ 멱등: 이미 nullable 이어도 drop not null 은 무해하다(재실행 안전).
-- ★ "riot 또는 steam_id64 중 하나는 있어야 한다" CHECK 는 의도적으로 넣지 않는다.
--   기존 데이터·관리자 수동 등록 행이 위반하면 마이그레이션 자체가 실패하고,
--   불변식은 앱(POST /api/me/member, 스팀 해제 409, 라이엇 마지막 계정 삭제 409)이 지킨다.
-- ★ 배포 순서: 이 SQL 먼저 → 배포. 미적용 상태에서 스팀만 가입하면 23502 → API 가 503 "마이그레이션 필요" 로 degrade.

alter table public.members alter column riot_game_name drop not null;
alter table public.members alter column riot_tagline drop not null;
