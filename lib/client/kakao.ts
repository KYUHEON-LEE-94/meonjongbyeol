// 브라우저 전용 — Kakao JavaScript SDK 동적 로더. ('server-only' 금지: 클라이언트 번들에서 import 한다)

/**
 * 버전을 고정한다. 공식 CDN 은 버전별 경로라 같은 URL 의 내용이 바뀌지 않는다.
 * integrity(SRI) 해시는 공식 문서 값을 이 저장소에서 검증할 수 없어 생략했다 —
 * 잘못된 해시는 로드 자체를 막는다. 버전을 올릴 때 공식 문서의 해시를 확인해 추가할 것.
 */
const KAKAO_SDK_URL = 'https://t1.kakaocdn.net/kakao_js_sdk/2.7.4/kakao.min.js'
const LOAD_TIMEOUT_MS = 5000

type KakaoLink = { mobileWebUrl: string; webUrl: string }

export type KakaoFeedTemplate = {
  objectType: 'feed'
  content: {
    title: string
    description: string
    imageUrl: string
    link: KakaoLink
  }
  buttons?: { title: string; link: KakaoLink }[]
}

type KakaoSdk = {
  init: (key: string) => void
  isInitialized: () => boolean
  Share: { sendDefault: (template: KakaoFeedTemplate) => void }
}

declare global {
  interface Window {
    Kakao?: KakaoSdk
  }
}

export const KAKAO_JS_KEY = process.env.NEXT_PUBLIC_KAKAO_JS_KEY ?? ''

let loading: Promise<KakaoSdk> | null = null

function injectScript(): Promise<KakaoSdk> {
  return new Promise<KakaoSdk>((resolve, reject) => {
    if (window.Kakao) {
      resolve(window.Kakao)
      return
    }
    const script = document.createElement('script')
    script.src = KAKAO_SDK_URL
    script.async = true
    script.crossOrigin = 'anonymous'

    const timer = window.setTimeout(() => {
      script.remove()
      reject(new Error('카카오 SDK 로드 시간 초과'))
    }, LOAD_TIMEOUT_MS)

    script.onload = () => {
      window.clearTimeout(timer)
      if (window.Kakao) resolve(window.Kakao)
      else reject(new Error('카카오 SDK 를 찾을 수 없습니다'))
    }
    script.onerror = () => {
      window.clearTimeout(timer)
      script.remove()
      reject(new Error('카카오 SDK 로드 실패'))
    }
    document.head.appendChild(script)
  })
}

/** SDK 를 1회만 로드·초기화한다. 동시 호출은 같은 Promise 를 공유하고, 실패하면 다음 호출에서 재시도한다. */
export function loadKakao(): Promise<KakaoSdk> {
  if (typeof window === 'undefined') return Promise.reject(new Error('브라우저 전용입니다'))
  if (!KAKAO_JS_KEY) return Promise.reject(new Error('카카오 JavaScript 키가 설정되지 않았습니다'))
  if (!loading) {
    loading = injectScript()
      .then((kakao) => {
        if (!kakao.isInitialized()) kakao.init(KAKAO_JS_KEY)
        return kakao
      })
      .catch((e) => {
        loading = null
        throw e instanceof Error ? e : new Error('카카오 SDK 초기화 실패')
      })
  }
  return loading
}
