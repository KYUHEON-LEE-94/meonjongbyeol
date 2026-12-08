'use client'

import { useState } from 'react'
import SteamThumb from '@/app/steam/SteamThumb'
import SectionHeader from '@/app/components/ui/SectionHeader'
import { formatSteamDealDeadline, formatSteamMoney, type SteamFeaturedDeal } from '@/lib/steam/featuredDealsShared'
import { BTN_NEUTRAL } from '@/lib/ui/styles'

const PAGE_SIZE = 12
const DEALS_HINT = '한국 스팀 상점의 추천·인기 목록에서 수집한 할인 게임이에요.'

export default function SteamDeals({ deals }: { deals: SteamFeaturedDeal[] | null }) {
  const [requestedPage, setRequestedPage] = useState(1)
  const total = deals?.length ?? 0
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const page = Math.min(requestedPage, pageCount)
  const start = (page - 1) * PAGE_SIZE
  const visibleDeals = deals?.slice(start, start + PAGE_SIZE) ?? []
  const pageNumbers = Array.from(new Set([
    1,
    ...Array.from({ length: 5 }, (_, index) => page - 2 + index)
      .filter((number) => number >= 1 && number <= pageCount),
    pageCount,
  ])).sort((a, b) => a - b)

  if (deals === null) {
    return (
      <section>
        <SectionHeader title="스팀 할인" hint={DEALS_HINT} />
        <p className="rounded-2xl border border-line bg-surface px-5 py-4 text-sm text-subtle">
          할인 정보를 잠시 불러올 수 없습니다. 잠시 후 다시 확인해주세요.
        </p>
      </section>
    )
  }
  return <section>
    <SectionHeader title="스팀 할인" hint={DEALS_HINT} />
    {total > 0 && <p aria-live="polite" aria-atomic="true" className="mb-3 text-xs text-subtle">총 {total}개 · {start + 1}–{Math.min(start + PAGE_SIZE, total)}개 표시 · {page}/{pageCount}페이지</p>}
    {deals.length === 0 ? <p className="rounded-2xl border border-line bg-surface px-5 py-4 text-sm text-subtle">현재 표시할 할인 품목이 없습니다.</p> :
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {visibleDeals.map((deal) => <li key={deal.appid} className="overflow-hidden rounded-2xl border border-line bg-surface transition-colors hover:border-line-strong">
          <a href={`https://store.steampowered.com/app/${deal.appid}/?cc=kr&l=koreana`} target="_blank" rel="noreferrer" className="block">
            <div className="relative aspect-[2.35] bg-surface-2"><SteamThumb appid={deal.appid} name={deal.name} headerImageUrl={deal.imageUrl} /></div>
            <div className="p-4"><p className="truncate text-sm font-bold text-fg">{deal.name}</p><div className="mt-2 flex items-center gap-2"><span className="rounded bg-ok/15 px-1.5 py-0.5 text-xs font-black text-ok-ink">-{deal.discountPercent}%</span><span className="text-xs text-subtle line-through">{formatSteamMoney(deal.originalPrice)}</span><span className="text-sm font-black text-fg">{formatSteamMoney(deal.finalPrice)}</span></div>{formatSteamDealDeadline(deal.expiresAt) && <p className="mt-2 text-[11px] text-subtle">~ {formatSteamDealDeadline(deal.expiresAt)} (KST)</p>}</div>
          </a>
        </li>)}
      </ul>}
    {pageCount > 1 && (
      <nav aria-label="스팀 할인 페이지" className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <button type="button" disabled={page === 1} onClick={() => setRequestedPage(page - 1)} className={BTN_NEUTRAL} aria-label="이전 할인 페이지">이전</button>
        {pageNumbers.map((number, index) => (
          <span key={number} className="inline-flex items-center gap-2">
            {index > 0 && number - pageNumbers[index - 1] > 1 && <span aria-hidden="true" className="text-subtle">…</span>}
            <button
              type="button"
              aria-label={`할인 ${number}페이지`}
              aria-current={page === number ? 'page' : undefined}
              onClick={() => setRequestedPage(number)}
              className={`${BTN_NEUTRAL} ${page === number ? 'ring-2 ring-brand' : ''}`}
            >{number}</button>
          </span>
        ))}
        <button type="button" disabled={page === pageCount} onClick={() => setRequestedPage(page + 1)} className={BTN_NEUTRAL} aria-label="다음 할인 페이지">다음</button>
      </nav>
    )}
  </section>
}
