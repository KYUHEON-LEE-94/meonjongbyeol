'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import MemberRegisterForm from '@/app/profile/MemberRegisterForm'
import { ALERT, BTN_GHOST, BTN_PRIMARY, CARD, H2, MUTED } from '@/lib/ui/styles'

/**
 * 첫 로그인 온보딩. 라이엇 ID 또는 스팀 계정 중 최소 1개로 멤버 등록을 마쳐야 한다.
 * "나중에 하기"는 두지 않는다 — 멤버 행 없이 홈으로 보내면 스팀 연결·내전·관리자 승인 목록 어디에도
 * 걸리지 않는 사실상 가입 불가 상태가 되고, 로그인할 때마다 온보딩이 반복됐다.
 *
 * setupName 이 있으면 봇이 계정을 발급한 승인 멤버다. 멤버 행이 이미 있으므로 '나중에 하기'를 허용한다.
 */
export default function OnboardingClient({ setupName }: { setupName: string | null }) {
    const router = useRouter()
    const [doneMessage, setDoneMessage] = useState<string | null>(null)

    if (doneMessage) {
        return (
            <section className={`${CARD} p-6`}>
                <h2 className={H2}>{setupName ? '계정을 등록했어요' : '신청이 접수되었어요'}</h2>
                <p className={`mt-1 ${MUTED}`}>
                    {setupName ? '이제 모든 기능을 이용할 수 있어요.' : '관리자 승인 후 내전·스팀·랭킹 기능을 이용할 수 있어요.'}
                </p>
                <div className={`mt-4 ${ALERT.ok}`}>{doneMessage}</div>
                <button type="button" onClick={() => router.push('/')} className={`${BTN_PRIMARY} mt-6 w-full`}>
                    홈으로 가기
                </button>
            </section>
        )
    }

    if (setupName) {
        return (
            <>
                <MemberRegisterForm onRegistered={setDoneMessage} setupName={setupName} />
                <button type="button" onClick={() => router.push('/')} className={`${BTN_GHOST} mt-3 w-full`}>
                    나중에 하기
                </button>
            </>
        )
    }

    return <MemberRegisterForm onRegistered={setDoneMessage} />
}
