/**
 * 마이그레이션 미적용 상태를 500이 아니라 안내로 degrade 하기 위한 Postgres/PostgREST
 * 에러코드 판별 헬퍼. 서버·클라이언트 어느 쪽에서도 안전한 순수 함수만 둔다.
 */
export type PgErrorLike = { code?: string | null } | null | undefined

/**
 * 컬럼 부재.
 *
 * ★ 코드가 두 개다. SELECT 는 쿼리가 Postgres 까지 도달해 42703(undefined_column)이 나지만,
 * INSERT/UPDATE 의 **payload 키**는 PostgREST 가 스키마 캐시에서 먼저 걸러 PGRST204 를 돌려준다.
 * 42703 만 보면 쓰기 경로의 degrade 가 통째로 발동하지 않는다(실측 확인).
 * `isMissingFunctionError` 가 PGRST202/42883 둘 다 보는 것과 같은 이유다.
 */
export function isMissingColumnError(error: PgErrorLike): boolean {
  return error?.code === '42703' || error?.code === 'PGRST204'
}

/** 테이블 부재(Postgres 또는 PostgREST schema cache). */
export function isMissingTableError(error: PgErrorLike): boolean {
  return error?.code === '42P01' || error?.code === 'PGRST205'
}

/** 23505 = unique_violation */
export function isUniqueViolation(error: PgErrorLike): boolean {
  return error?.code === '23505'
}

/** message/details 까지 보는 판별용. supabase-js PostgrestError 가 그대로 들어맞는다. */
export type PgErrorDetailLike =
  | { code?: string | null; message?: string | null; details?: string | null }
  | null
  | undefined

/**
 * 특정 유니크 인덱스/제약 위반(23505)인지 이름으로 판별한다.
 *
 * 따옴표까지 포함해 매칭한다 — `riot_accounts_puuid_uidx` 는 `riot_accounts_lol_puuid_uidx` 의
 * 부분 문자열이라 따옴표 없이 찾으면 오매칭된다.
 * ⚠ details 에는 키 원문(예: puuid)이 들어 있다. 판별에만 쓰고 응답·로그에 싣지 않는다.
 */
export function isUniqueViolationOn(error: PgErrorDetailLike, indexName: string): boolean {
  if (!isUniqueViolation(error)) return false
  const needle = `"${indexName}"`
  return (error?.message ?? '').includes(needle) || (error?.details ?? '').includes(needle)
}

/** 23514 = check_violation. DB CHECK가 앱보다 엄격한 구버전 스키마 신호. */
export function isCheckViolation(error: PgErrorLike): boolean {
  return error?.code === '23514'
}

/**
 * RPC 부재. PostgREST는 스키마 캐시에서 함수를 못 찾으면 PGRST202를,
 * Postgres는 42883(undefined_function)을 돌려준다.
 */
export function isMissingFunctionError(error: PgErrorLike): boolean {
  return error?.code === 'PGRST202' || error?.code === '42883'
}

/**
 * 23502 = not_null_violation. 구버전 스키마 신호 — 예: members.riot_game_name 이 아직 NOT NULL 인데
 * 스팀만으로 가입하려는 경우(20261130_member_riot_optional.sql 미적용). 500 대신 503 안내로 degrade.
 */
export function isNotNullViolation(error: PgErrorLike): boolean {
  return error?.code === '23502'
}
