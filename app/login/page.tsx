'use client'

import { Suspense, useEffect, useState, type FormEvent } from 'react'
import BrandSticker from '@/app/components/ui/BrandSticker'
import { supabaseClient } from '@/lib/supabase'
import { sanitizeNextPath } from '@/lib/auth/discord'
import { BOT_ACCOUNTS_ENABLED, GUILD_GATE_ID } from '@/lib/constants/features'
import { useRouter, useSearchParams } from 'next/navigation'
import { LOGIN_ID_MAX } from '@/lib/botAccounts/rules'
import { ALERT, BTN_PRIMARY, CARD, HERO, INPUT, LABEL } from '@/lib/ui/styles'

function DiscordIcon() {
  return (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
        <path d="M20.317 4.369A19.79 19.79 0 0 0 15.885 3c-.21.375-.45.88-.617 1.284a18.32 18.32 0 0 0-5.53 0A12.66 12.66 0 0 0 9.11 3a19.74 19.74 0 0 0-4.435 1.372C1.878 8.55 1.12 12.62 1.5 16.634a19.93 19.93 0 0 0 6.06 3.058c.49-.67.926-1.382 1.3-2.13a12.9 12.9 0 0 1-2.048-.985c.172-.126.34-.257.502-.392 3.95 1.826 8.227 1.826 12.13 0 .164.135.332.266.503.392-.654.386-1.34.716-2.05.986.375.747.81 1.459 1.3 2.129a19.9 19.9 0 0 0 6.063-3.058c.443-4.65-.762-8.683-3.193-12.265ZM8.35 14.19c-1.183 0-2.157-1.085-2.157-2.418 0-1.332.953-2.418 2.157-2.418 1.213 0 2.18 1.096 2.157 2.418 0 1.333-.953 2.418-2.157 2.418Zm7.3 0c-1.183 0-2.157-1.085-2.157-2.418 0-1.332.953-2.418 2.157-2.418 1.213 0 2.18 1.096 2.157 2.418 0 1.333-.944 2.418-2.157 2.418Z" />
      </svg>
  )
}

/** 서비스가 무엇을 제공하는지 로그인 전에 한눈에 보여주는 소개 항목. */
const LOGIN_FEATURES: { title: string; desc: string; path: string }[] = [
  { title: '롤 랭킹', desc: '솔로랭크 티어 추적', path: 'M8 21h8m-4-4v4M5 3H3a2 2 0 00-2 2v3c0 2.8 2 5 4.5 5.5M19 3h2a2 2 0 012 2v3c0 2.8-2 5-4.5 5.5M5 3h14v5a7 7 0 01-14 0V3z' },
  { title: '내전 모집', desc: '대기열 · 팀 배정', path: 'M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z' },
  { title: '스팀 라운지', desc: '함께할 게임 찾기', path: 'M21 12a9 9 0 11-6.219-8.56M9 12l2 2 4-4' },
  { title: '포인트 · 꾸미기', desc: '출석 · 프레임 · 배경', path: 'M5 3l1.5 4L11 8.5 6.5 10 5 14l-1.5-4L-1 8.5 3.5 7 5 3zm12 5l1 2.5L20.5 12 18 13l-1 2.5L16 13l-2.5-1 2.5-1 1-2.5z' },
]

/**
 * 디스코드 로그인으로 받는 정보 고지. ⚠ 실제 동작과 반드시 일치해야 한다 —
 * OAuth 스코프(email·identify, 게이트 ON 이면 guilds)나 저장 항목을 바꾸면 여기도 함께 고친다.
 * 이메일은 Supabase Auth 가 기본 요청하는 스코프라 앱 코드에서 뺄 수 없다(앱은 읽지 않는다).
 */
const DISCORD_DATA_ITEMS: { label: string; desc: string }[] = [
  { label: '디스코드 ID · 이름 · 프로필 사진', desc: '본인 확인과 프로필 표시에 쓰고, 저장해요.' },
  { label: '이메일', desc: '로그인할 때 함께 전달돼 로그인 계정에 저장돼요. 다른 멤버에게 보여주거나 메일을 보내지 않아요.' },
  ...(GUILD_GATE_ID
    ? [{ label: '참여 중인 서버 목록', desc: '먼종별 서버 멤버인지 한 번 확인만 하고, 저장하지 않아요.' }]
    : []),
]

function DiscordDataNotice() {
  return (
      <section aria-labelledby="discord-data-title" className="mt-5 rounded-2xl border border-line bg-surface-2 p-4">
        <h3 id="discord-data-title" className="text-sm font-black text-fg">디스코드에서 받는 정보</h3>
        <dl className="mt-3 space-y-2.5">
          {DISCORD_DATA_ITEMS.map((item) => (
              <div key={item.label}>
                <dt className="text-xs font-bold text-fg">{item.label}</dt>
                <dd className="mt-0.5 text-xs leading-relaxed text-muted">{item.desc}</dd>
              </div>
          ))}
        </dl>
        <p className="mt-3 border-t border-line pt-3 text-xs leading-relaxed text-muted">
          <strong className="font-bold text-fg">비밀번호, DM, 친구 목록은 받지 않아요.</strong>{' '}
          서버에서의 음성 참여 시간과 메시지 수는 로그인과 별개로 디스코드 봇이 집계해요.
        </p>
      </section>
  )
}

/** 디스코드 봇이 발급한 아이디/비밀번호 로그인. 디스코드 권한 동의 화면을 거치지 않는다. */
function AccountLoginForm({ nextPath }: { nextPath: string }) {
  const [loginId, setLoginId] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (loading) return
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/auth/account-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login_id: loginId, password, next: nextPath }),
      })
      const body = (await res.json().catch(() => null)) as { ok?: boolean; message?: string; redirect?: string } | null
      if (!res.ok || !body?.ok) throw new Error(body?.message ?? '로그인하지 못했어요.')
      // 서버가 심은 세션 쿠키를 모든 화면이 새로 읽도록 전체 이동한다.
      window.location.assign(sanitizeNextPath(body.redirect))
    } catch (e) {
      setError(e instanceof Error ? e.message : '로그인 중 오류가 발생했어요.')
      setLoading(false)
    }
  }

  return (
      <form onSubmit={handleSubmit} className="mt-5 space-y-3">
        <div className="space-y-1.5">
          <label htmlFor="login-id" className={LABEL}>아이디</label>
          <input id="login-id" className={INPUT} value={loginId} onChange={(e) => setLoginId(e.target.value)} maxLength={LOGIN_ID_MAX} autoComplete="username" autoCapitalize="none" spellCheck={false} required />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="login-password" className={LABEL}>비밀번호</label>
          <input id="login-password" type="password" className={INPUT} value={password} onChange={(e) => setPassword(e.target.value)} maxLength={128} autoComplete="current-password" required />
        </div>
        {error && <div role="alert" className={ALERT.error}>{error}</div>}
        <button type="submit" disabled={loading} className={`${BTN_PRIMARY} w-full`}>
          {loading ? '로그인 중...' : '로그인'}
        </button>
        <p className="text-xs leading-relaxed text-muted">
          디스코드 계정 발급 채널에서 [내 계정 확인]을 누르면 본인에게만 보여요. 잊었다면 [비밀번호 재발급]을 눌러주세요.
        </p>
      </form>
  )
}

function FeatureIcon({ path }: { path: string }) {
  return (
      <svg className="h-4 w-4 text-brand-ink" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <path d={path} />
      </svg>
  )
}

function LoginInner() {
  const router = useRouter()
  const searchParams = useSearchParams()

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 콜백 실패 메시지는 URL query에서 직접 파생 (effect setState 불필요)
  const displayError = error ?? searchParams.get('error')

  // 오픈 리다이렉트 방지: 외부 URL이면 '/'로 강등된다.
  const nextPath = sanitizeNextPath(searchParams.get('next'))

  // 이미 로그인 되어있으면 원래 가려던 페이지로 보내기
  useEffect(() => {
    ;(async () => {
      const { data } = await supabaseClient.auth.getSession()
      if (data.session) router.replace(nextPath)
    })()
  }, [router, nextPath])

  const handleDiscordLogin = async () => {
    setLoading(true)
    setError(null)

    try {
      const { error: oauthError } = await supabaseClient.auth.signInWithOAuth({
        provider: 'discord',
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
          // 게이트 ON 이면 콜백에서 가입 서버 목록을 읽어야 하므로 guilds 스코프를 요청한다.
          // OFF 면 기존대로 스코프 미지정(기본 identify email).
          ...(GUILD_GATE_ID ? { scopes: 'identify email guilds' } : {}),
        },
      })

      if (oauthError) {
        setError(oauthError.message)
        setLoading(false)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '로그인 중 오류 발생')
      setLoading(false)
    }
  }

  return (
      <div className="relative min-h-dvh overflow-hidden bg-canvas px-4 py-6 sm:px-6 sm:py-10 lg:grid lg:grid-cols-2 lg:gap-8 lg:p-8">
        {/* 배경 장식 — 브랜드 컬러 글로우(테마 토큰 기반, 은은하게) */}
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <div className="absolute -top-24 -left-24 h-72 w-72 rounded-full bg-brand/10 blur-3xl" />
          <div className="absolute -bottom-24 -right-16 h-72 w-72 rounded-full bg-brand/10 blur-3xl" />
        </div>

        {/* 브랜드 히어로 패널 */}
        <section className={`${HERO} mx-auto mb-6 w-full max-w-md px-6 py-8 sm:px-10 sm:py-10 lg:mb-0 lg:flex lg:max-w-none lg:flex-col lg:justify-center lg:px-14`}>
          <span className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-white/10 blur-2xl" aria-hidden />
          <span className="pointer-events-none absolute -bottom-24 left-10 h-56 w-56 rounded-full bg-white/10 blur-2xl" aria-hidden />
          <div className="relative flex items-center gap-5 lg:flex-col lg:items-start lg:gap-8">
            <BrandSticker size="hero-lg" priority />
            <div>
              <p className="font-display text-xs font-semibold uppercase tracking-[0.18em] text-white/80">Welcome</p>
              <h1 className="mt-1 text-3xl font-black tracking-tight text-white lg:text-5xl">먼종별</h1>
              <p className="mt-1 text-sm font-bold text-white/90 lg:text-base">먼가 종겜하는 별난 것들</p>
              <p className="mt-2 text-sm text-white/85">종겜방 멤버 전용 내전 · 스팀 · 롤 랭킹</p>
            </div>
          </div>
        </section>

        <div className="relative mx-auto flex w-full max-w-md flex-col justify-center">
          <div className={`${CARD} p-7 sm:p-8`}>
            <h2 className="text-lg font-black text-fg">로그인하고 시작하기</h2>
            <p className="mt-1 text-sm text-muted">
              {BOT_ACCOUNTS_ENABLED ? '봇이 발급한 아이디로 로그인하세요. 이메일은 받지 않아요.' : 'Discord 계정 하나면 아래 기능을 모두 이용할 수 있어요.'}
            </p>

            {BOT_ACCOUNTS_ENABLED && <AccountLoginForm nextPath={nextPath} />}

            {/* 기능 소개 */}
            <ul className="mt-5 grid grid-cols-2 gap-2">
              {LOGIN_FEATURES.map((feature) => (
                  <li key={feature.title} className="flex items-start gap-2.5 rounded-2xl bg-surface-2 p-3">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand/10">
                      <FeatureIcon path={feature.path} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-black text-fg">{feature.title}</span>
                      <span className="block text-[11px] leading-tight text-muted">{feature.desc}</span>
                    </span>
                  </li>
              ))}
            </ul>

            {BOT_ACCOUNTS_ENABLED && (
                <p className="mt-6 border-t border-line pt-5 text-sm font-bold text-fg">기존처럼 디스코드로 로그인하기</p>
            )}
            <DiscordDataNotice />

            {displayError && (
                <div className={`${ALERT.error} mt-5`}>
                  {displayError}
                </div>
            )}

            <button
                type="button"
                onClick={handleDiscordLogin}
                disabled={loading}
                className="mt-5 w-full min-h-11 flex items-center justify-center gap-2.5 px-4 py-3.5 rounded-2xl font-bold text-white bg-discord hover:bg-discord-hover shadow-lg shadow-discord/25 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 disabled:opacity-60"
            >
              <DiscordIcon />
              {loading ? '디스코드로 이동 중...' : '디스코드로 로그인'}
            </button>

            <p className="mt-3 text-center text-xs text-faint">
              {GUILD_GATE_ID
                ? '먼종별 Discord 서버 멤버만 로그인할 수 있어요.'
                : '로그인하면 자동으로 멤버 프로필이 준비됩니다.'}
            </p>
          </div>

          <p className="mt-6 text-center text-[11px] font-medium text-faint">
            © 2026 먼종별 · LoL 랭크 데이터: Riot Games API
          </p>
        </div>
      </div>
  )
}

export default function LoginPage() {
  return (
      <Suspense fallback={null}>
        <LoginInner />
      </Suspense>
  )
}
