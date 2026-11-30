import { BTN_SM_NEUTRAL, PILL, PILL_ACTIVE } from '@/lib/ui/styles'

export const ADMIN_PAGE_SIZE = 20

/** 현재 페이지 주변 번호(최대 5개)만 보여준다. */
function pageWindow(page: number, totalPages: number): number[] {
  const start = Math.max(1, Math.min(page - 2, totalPages - 4))
  const end = Math.min(totalPages, start + 4)
  return Array.from({ length: end - start + 1 }, (_, i) => start + i)
}

/** 클라이언트 페이지네이션 버튼 줄. 1페이지뿐이면 렌더하지 않는다. */
export default function AdminPagination({
  page,
  totalPages,
  onChange,
  label,
}: {
  page: number
  totalPages: number
  onChange: (page: number) => void
  label: string
}) {
  if (totalPages <= 1) return null
  const go = (n: number) => {
    if (n !== page) onChange(n)
  }
  return (
    <nav aria-label={label} className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
      <button type="button" onClick={() => go(1)} disabled={page <= 1} className={`${BTN_SM_NEUTRAL} disabled:opacity-40`} aria-label="첫 페이지">
        «
      </button>
      <button type="button" onClick={() => go(Math.max(1, page - 1))} disabled={page <= 1} className={`${BTN_SM_NEUTRAL} disabled:opacity-40`}>
        이전
      </button>
      {pageWindow(page, totalPages).map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => go(n)}
          aria-current={n === page ? 'page' : undefined}
          className={`${n === page ? PILL_ACTIVE : PILL} min-h-9 min-w-9 justify-center tabular-nums`}
        >
          {n}
        </button>
      ))}
      <button type="button" onClick={() => go(Math.min(totalPages, page + 1))} disabled={page >= totalPages} className={`${BTN_SM_NEUTRAL} disabled:opacity-40`}>
        다음
      </button>
      <button type="button" onClick={() => go(totalPages)} disabled={page >= totalPages} className={`${BTN_SM_NEUTRAL} disabled:opacity-40`} aria-label="마지막 페이지">
        »
      </button>
      <span className="ml-2 text-xs tabular-nums text-subtle">
        {page} / {totalPages}
      </span>
    </nav>
  )
}
