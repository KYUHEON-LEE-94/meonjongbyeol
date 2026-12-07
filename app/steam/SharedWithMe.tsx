'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { STEAM_LINK_CHANGED_EVENT } from '@/lib/client/steamLinkEvents'
import Image from 'next/image'
import Link from 'next/link'
import { steamRecruitHref } from '@/lib/customGames/createLink'
import SteamThumb from '@/app/steam/SteamThumb'
import { resolveAvatarUrl } from '@/lib/members/avatar'
import SectionHeader from '@/app/components/ui/SectionHeader'
import { CARD, PILL, PILL_ACTIVE } from '@/lib/ui/styles'

/**
 * ⚠ 이 섹션은 세션에 의존한다. /steam 페이지는 ISR(revalidate=300) 공유 캐시이므로
 *   서버 컴포넌트에서 세션을 읽으면 A가 만든 HTML이 B에게 서빙된다.
 *   개인화는 반드시 이 클라이언트 컴포넌트 → force-dynamic API 경로로만 흐른다.
 */

type SharedMember = {
  member_id: string
  member_name: string
  steam_avatar_url: string | null
  profile_image_path: string | null
  discord_avatar_url: string | null
  shared_count: number
  preview_names: string[]
}

type SharedGame = {
  appid: number
  name: string
  is_multiplayer: boolean | null
  my_playtime_forever: number
  their_playtime_forever: number
}

type ViewerState = 'ok' | 'no_member' | 'no_steam' | 'private'

type LoadState =
  | { kind: 'loading' }
  | { kind: 'anonymous' }
  | { kind: 'forbidden'; message: string }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; state: ViewerState; members: SharedMember[]; migrationRequired: boolean }

function formatHours(minutes: number) {
  const hours = minutes / 60
  if (hours >= 100) return `${Math.round(hours).toLocaleString('ko-KR')}시간`
  if (hours >= 10) return `${hours.toFixed(0)}시간`
  if (hours >= 1) return `${hours.toFixed(1)}시간`
  return `${minutes}분`
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${CARD} px-6 py-10 text-center text-sm text-muted`}>
      {children}
    </div>
  )
}

export default function SharedWithMe() {
  const [multiplayerOnly, setMultiplayerOnly] = useState(true)
  const [state, setState] = useState<LoadState>({ kind: 'loading' })
  const [openId, setOpenId] = useState<string | null>(null)
  const [details, setDetails] = useState<Record<string, SharedGame[] | 'loading' | 'error'>>({})

  // 토글·연결 변경 이벤트로 요청이 겹치면 마지막 요청의 응답만 반영한다.
  const reqSeqRef = useRef(0)

  const load = useCallback(async () => {
    const seq = ++reqSeqRef.current
    setState({ kind: 'loading' })
    setDetails({})
    setOpenId(null)
    try {
      const res = await fetch(
        `/api/steam/shared-with-me?multiplayer_only=${multiplayerOnly ? '1' : '0'}`,
        { cache: 'no-store' },
      )
      if (seq !== reqSeqRef.current) return
      if (res.status === 401) {
        setState({ kind: 'anonymous' })
        return
      }
      const body = await res.json().catch(() => ({}))
      if (seq !== reqSeqRef.current) return
      if (res.status === 403) {
        setState({ kind: 'forbidden', message: body.message ?? '승인된 멤버만 이용할 수 있습니다.' })
        return
      }
      if (!res.ok || !body.ok) throw new Error(body.message ?? '목록을 불러오지 못했습니다.')

      setState({
        kind: 'ready',
        state: (body.state as ViewerState) ?? 'ok',
        members: (body.members as SharedMember[]) ?? [],
        migrationRequired: Boolean(body.migration_required),
      })
    } catch (e) {
      if (seq !== reqSeqRef.current) return
      setState({ kind: 'error', message: e instanceof Error ? e.message : '오류가 발생했습니다.' })
    }
  }, [multiplayerOnly])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const onLinkChanged = () => { void load() }
    window.addEventListener(STEAM_LINK_CHANGED_EVENT, onLinkChanged)
    return () => window.removeEventListener(STEAM_LINK_CHANGED_EVENT, onLinkChanged)
  }, [load])

  const toggle = async (memberId: string) => {
    if (openId === memberId) {
      setOpenId(null)
      return
    }
    setOpenId(memberId)
    if (details[memberId] && details[memberId] !== 'error') return

    setDetails((prev) => ({ ...prev, [memberId]: 'loading' }))
    try {
      const res = await fetch(
        `/api/steam/shared-with-me/${memberId}?multiplayer_only=${multiplayerOnly ? '1' : '0'}`,
        { cache: 'no-store' },
      )
      const body = await res.json().catch(() => ({}))
      if (!res.ok || !body.ok) throw new Error(body.message ?? '불러오지 못했습니다.')
      setDetails((prev) => ({ ...prev, [memberId]: (body.games as SharedGame[]) ?? [] }))
    } catch {
      setDetails((prev) => ({ ...prev, [memberId]: 'error' }))
    }
  }

  return (
    <section>
      <SectionHeader
        title="나와 같은 게임을 가진 사람들"
        hint="이름을 누르면 겹치는 게임을 모두 볼 수 있어요."
        action={
          <button
            type="button"
            onClick={() => setMultiplayerOnly((v) => !v)}
            aria-pressed={multiplayerOnly}
            className={`${multiplayerOnly ? PILL_ACTIVE : PILL} shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40`}
          >
            멀티플레이만 {multiplayerOnly ? 'ON' : 'OFF'}
          </button>
        }
      />

      <Body
        state={state}
        openId={openId}
        details={details}
        onToggle={toggle}
      />
    </section>
  )
}

function Body({
  state,
  openId,
  details,
  onToggle,
}: {
  state: LoadState
  openId: string | null
  details: Record<string, SharedGame[] | 'loading' | 'error'>
  onToggle: (memberId: string) => void
}) {
  if (state.kind === 'loading') return <Notice>불러오는 중...</Notice>
  if (state.kind === 'anonymous') {
    return (
      <Notice>
        로그인하면 나와 겹치는 게임을 가진 멤버를 볼 수 있습니다.{' '}
        <Link href="/login" className="font-bold text-ok-ink hover:underline">
          로그인
        </Link>
      </Notice>
    )
  }
  if (state.kind === 'forbidden') return <Notice>{state.message}</Notice>
  if (state.kind === 'error') return <Notice>{state.message}</Notice>

  if (state.state === 'no_member') {
    return (
      <Notice>
        멤버 등록 후 이용할 수 있습니다.{' '}
        <Link href="/profile" className="font-bold text-ok-ink hover:underline">
          프로필로 이동
        </Link>
      </Notice>
    )
  }
  if (state.state === 'no_steam') {
    return <Notice>스팀 ID를 먼저 등록해주세요. (&ldquo;내 스팀&rdquo; 카드에서 등록할 수 있어요)</Notice>
  }
  if (state.state === 'private') {
    return (
      <Notice>
        스팀 프로필이 비공개라 보유 게임을 불러올 수 없습니다. 프로필 설정에서 &ldquo;게임 상세
        정보&rdquo;를 공개로 바꿔주세요.
      </Notice>
    )
  }
  if (state.migrationRequired) {
    return <Notice>이 기능은 아직 준비 중입니다. 관리자에게 문의해주세요.</Notice>
  }
  if (state.members.length === 0) {
    return <Notice>아직 같은 게임을 가진 멤버가 없습니다.</Notice>
  }

  return (
    <ul className="space-y-2">
      {state.members.map((m) => {
        const detail = details[m.member_id]
        const open = openId === m.member_id
        const imageUrl = m.steam_avatar_url ?? resolveAvatarUrl(m)

        return (
          <li
            key={m.member_id}
            className={`${CARD} overflow-hidden`}
          >
            <button
              type="button"
              onClick={() => onToggle(m.member_id)}
              className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-raised focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/40"
            >
              <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-line bg-surface-2">
                {imageUrl ? (
                  <Image src={imageUrl} alt="" fill sizes="40px" className="object-cover" unoptimized />
                ) : (
                  <span className="flex h-full w-full items-center justify-center text-sm text-subtle">
                    {m.member_name.slice(0, 1)}
                  </span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-fg">{m.member_name}</p>
                <p className="truncate text-[11px] text-subtle">
                  {m.preview_names.length > 0 ? m.preview_names.join(' · ') : '겹치는 게임'}
                </p>
              </div>
              <span className="shrink-0 text-sm font-bold text-brand-ink tabular-nums">
                {m.shared_count.toLocaleString('ko-KR')}개
              </span>
              <span className={`shrink-0 text-xs text-subtle transition-transform ${open ? 'rotate-180' : ''}`}>
                ▾
              </span>
            </button>

            {open && (
              <div className="border-t border-line px-4 py-3">
                {detail === 'loading' || detail === undefined ? (
                  <p className="text-xs text-subtle">불러오는 중...</p>
                ) : detail === 'error' ? (
                  <p className="text-xs text-danger-ink">목록을 불러오지 못했습니다.</p>
                ) : detail.length === 0 ? (
                  <p className="text-xs text-subtle">겹치는 게임이 없습니다.</p>
                ) : (
                  <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {detail.map((g) => (
                      <li key={g.appid} className="flex flex-wrap items-center gap-3">
                        <div className="relative h-[32px] w-[84px] shrink-0 overflow-hidden rounded-md border border-line bg-surface-2">
                          <SteamThumb appid={g.appid} name={g.name} />
                        </div>
                        <div className="min-w-24 flex-1">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-xs font-bold text-fg">{g.name}</p>
                            {g.is_multiplayer === null && (
                              <span className="shrink-0 rounded border border-line bg-surface-2 px-1 py-0.5 text-[9px] font-bold text-muted">
                                분류 미확인
                              </span>
                            )}
                          </div>
                          <p className="truncate text-[10px] text-subtle">
                            나 {formatHours(g.my_playtime_forever)} · 상대{' '}
                            {formatHours(g.their_playtime_forever)}
                          </p>
                        </div>
                        <Link
                          href={steamRecruitHref(g.appid, g.name)}
                          aria-label={`${g.name} 내전 모집하기`}
                          className="inline-flex min-h-11 shrink-0 items-center rounded-lg px-2 text-xs font-bold text-brand-ink hover:bg-surface-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
                        >
                          모집하기
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
