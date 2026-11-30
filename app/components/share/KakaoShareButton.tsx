'use client'

import { useEffect, useRef, useState } from 'react'
import { BTN_BASE } from '@/lib/ui/styles'
import { KAKAO_JS_KEY, loadKakao } from '@/lib/client/kakao'

type Props = {
  title: string
  description: string
  /** 절대 URL. 카카오는 등록된 사이트 도메인의 링크만 연다. */
  url: string
  /** 절대 URL. 미지정 시 사이트 OG 이미지. */
  imageUrl?: string
  buttonLabel?: string
  /** default = 일반 버튼, compact = 성공 메시지 옆 등 좁은 자리 */
  variant?: 'default' | 'compact'
  /** 버튼 글자. 기본 '카톡 공유' */
  label?: string
  className?: string
}

const NOTICE_MS = 2000

function isAbortError(e: unknown): boolean {
  return e instanceof Error && e.name === 'AbortError'
}

export default function KakaoShareButton({
  title,
  description,
  url,
  imageUrl,
  buttonLabel,
  variant = 'default',
  label = '카톡 공유',
  className = '',
}: Props) {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const timerRef = useRef<number | null>(null)

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
  }, [])

  // 미리 로드: 클릭 후 SDK 다운로드를 기다리면 PC 브라우저가 공유 팝업을
  // 사용자 제스처 밖으로 보고 차단할 수 있다. 실패는 클릭 시 폴백이 처리한다.
  useEffect(() => {
    if (KAKAO_JS_KEY) loadKakao().catch(() => {})
  }, [])

  const showNotice = (text: string) => {
    setNotice(text)
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => setNotice(null), NOTICE_MS)
  }

  const shareWithKakao = async (): Promise<boolean> => {
    if (!KAKAO_JS_KEY) return false
    try {
      const kakao = await loadKakao()
      const link = { mobileWebUrl: url, webUrl: url }
      kakao.Share.sendDefault({
        objectType: 'feed',
        content: {
          title,
          description,
          imageUrl: imageUrl ?? `${window.location.origin}/opengraph-image`,
          link,
        },
        buttons: [{ title: buttonLabel ?? '참가하러 가기', link }],
      })
      return true
    } catch (e) {
      console.warn('[kakao-share]', e instanceof Error ? e.message : '카카오 공유 실패')
      return false
    }
  }

  /** true = 처리 완료(공유됨 또는 사용자가 취소), false = 다음 폴백으로 */
  const shareWithWebShare = async (): Promise<boolean> => {
    if (typeof navigator.share !== 'function') return false
    try {
      await navigator.share({ title, text: description, url })
      return true
    } catch (e) {
      return isAbortError(e)
    }
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url)
      showNotice('링크를 복사했어요')
    } catch (e) {
      console.warn('[kakao-share]', e instanceof Error ? e.message : '복사 실패')
      showNotice('복사하지 못했어요. 주소창의 링크를 공유해 주세요')
    }
  }

  const handleClick = async () => {
    if (busy) return
    setBusy(true)
    try {
      if (await shareWithKakao()) return
      if (await shareWithWebShare()) return
      await copyLink()
    } finally {
      setBusy(false)
    }
  }

  const size = variant === 'compact' ? 'min-h-9 px-3 py-1.5 text-xs' : ''

  return (
    <span className={`relative inline-flex flex-col items-start ${className}`}>
      <button
        type="button"
        onClick={handleClick}
        disabled={busy}
        aria-busy={busy}
        aria-label={busy ? '카카오톡 공유 여는 중' : `${label} (카카오톡으로 링크 공유)`}
        className={`${BTN_BASE} ${size} bg-kakao text-kakao-ink hover:bg-kakao/90 focus-visible:ring-kakao-ink/40`}
      >
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 3C6.48 3 2 6.52 2 10.86c0 2.8 1.86 5.25 4.66 6.64l-.95 3.48c-.08.3.26.54.52.37l4.13-2.74c.54.07 1.08.11 1.64.11 5.52 0 10-3.52 10-7.86S17.52 3 12 3z" />
        </svg>
        {busy ? '여는 중…' : label}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {notice ?? ''}
      </span>
      {notice && (
        <span
          aria-hidden="true"
          className="absolute left-0 top-full z-10 mt-1.5 whitespace-nowrap rounded-xl bg-surface-raised px-3 py-1.5 text-xs font-bold text-fg shadow-lg ring-1 ring-line"
        >
          {notice}
        </span>
      )}
    </span>
  )
}
