import { INPUT } from '@/lib/ui/styles'

/** 돋보기 아이콘이 붙은 검색 입력. 필터링은 호출부가 클라이언트에서 한다. */
export default function AdminSearchInput({
  value,
  onChange,
  placeholder,
  label,
  className = '',
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  label: string
  className?: string
}) {
  return (
    <div className={`relative ${className}`}>
      <input
        type="search"
        placeholder={placeholder}
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${INPUT} pl-10!`}
      />
      <svg className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-subtle" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
      </svg>
    </div>
  )
}
