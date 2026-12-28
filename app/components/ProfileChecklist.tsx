'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { CARD } from '@/lib/ui/styles'

type ProfileStatus = {
  hasMember: boolean
  status: string | null
  riotAccountCount: number
  hasSteam: boolean
  steamVisibilityOk: boolean
}

type Item = {
  key: string
  label: string
  done: boolean
  hint: string
  href: string
  cta: string
}

function buildItems(s: ProfileStatus): Item[] {
  return [
    {
      key: 'member',
      label: '멤버 등록 신청',
      done: s.hasMember,
      hint: '라이엇 ID 또는 스팀 계정 중 하나로 등록해요.',
      href: '/profile',
      cta: '등록하기',
    },
    {
      key: 'approved',
      label: '관리자 승인',
      done: s.status === 'approved',
      hint:
        s.status === 'rejected'
          ? '신청이 반려됐어요. 사유를 확인하고 다시 신청해주세요.'
          : '승인되면 랭킹과 프로필 설정이 열려요.',
      href: '/profile',
      cta: '상태 보기',
    },
    // 봇이 발급한 계정은 롤·스팀 없이도 승인된다. 둘 다 없을 때만 따로 안내한다.
    ...(s.status === 'approved' && s.riotAccountCount === 0 && !s.hasSteam
      ? [{
          key: 'account',
          label: '롤 또는 스팀 계정 등록',
          done: false,
          hint: '하나만 등록해도 랭킹이나 게임 찾기를 쓸 수 있어요.',
          href: '/onboarding',
          cta: '등록하기',
        }]
      : []),
    {
      key: 'steam',
      label: '스팀 계정 연결',
      done: s.hasSteam,
      hint: '같이 할 게임을 찾아줘요.',
      href: '/steam',
      cta: '연결하기',
    },
  ]
}

export default function ProfileChecklist() {
  const [status, setStatus] = useState<ProfileStatus | null>(null)

  useEffect(() => {
    let alive = true
    fetch('/api/me/profile-status')
      .then((r) => {
        // 401은 비로그인 = 정상 상황이다. 에러로 찍으면 콘솔이 오염되고
        // 진짜 장애가 묻힌다. 체크리스트를 렌더하지 않는 것으로 충분하다.
        if (r.status === 401) return null
        if (!r.ok) return Promise.reject(new Error(`HTTP ${r.status}`))
        return r.json()
      })
      .then((d) => {
        if (alive && d) setStatus(d as ProfileStatus)
      })
      .catch((e) => {
        // 체크리스트는 부가 안내다. 실패해도 화면을 깨뜨리지 않고 조용히 숨긴다.
        console.error('profile-status 조회 실패:', e instanceof Error ? e.message : '오류 발생')
      })
    return () => {
      alive = false
    }
  }, [])

  if (!status) return null

  const items = buildItems(status)
  const doneCount = items.filter((i) => i.done).length
  const pendingItems = items.filter((i) => !i.done)

  // 전부 완료한 사용자에게 체크리스트는 노이즈다.
  if (doneCount === items.length) return null

  return (
    <section className={`${CARD} mb-8 p-4 sm:p-5`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-black text-fg">프로필 완성도</h2>
        <span className="text-xs font-bold text-muted">
          {doneCount} / {items.length}
        </span>
      </div>

      <div
        className="mt-3 h-1.5 w-full rounded-full bg-surface-2 overflow-hidden"
        role="progressbar"
        aria-valuenow={doneCount}
        aria-valuemin={0}
        aria-valuemax={items.length}
      >
        <div
          className="h-full bg-brand transition-all"
          style={{ width: `${(doneCount / items.length) * 100}%` }}
        />
      </div>

      <ul className="mt-4 grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
        {pendingItems.map((item) => (
          <li
            key={item.key}
            className="flex items-start gap-3 rounded-xl border border-line bg-surface-2 px-3 py-2.5"
          >
            <span aria-hidden className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand/10 text-[11px] font-black text-brand-ink">·</span>

            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-fg">{item.label}</p>
              <p className="mt-0.5 text-xs text-subtle">{item.hint}</p>
            </div>

            <Link
                href={item.href}
                className="shrink-0 self-center rounded-lg bg-brand/10 border border-brand/30 px-2.5 py-1.5 text-xs font-bold text-brand-ink hover:bg-brand/20 transition-colors"
              >
                {item.cta}
              </Link>
          </li>
        ))}
      </ul>

      {status.hasSteam && !status.steamVisibilityOk && (
        <p className="mt-3 text-xs text-warn-ink">
          스팀 프로필이 비공개예요. 공개로 바꾸면 보유 게임을 같이 찾아볼 수 있어요.
        </p>
      )}
    </section>
  )
}
