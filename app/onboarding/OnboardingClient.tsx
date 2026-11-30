'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import MemberRegisterForm from '@/app/profile/MemberRegisterForm'
import { ALERT, BTN_PRIMARY, CARD, H2, MUTED } from '@/lib/ui/styles'

/**
 * 첫 로그인 온보딩. 라이엇 ID 또는 스팀 계정 중 최소 1개로 멤버 등록을 마쳐야 한다.
 * "나중에 하기"는 두지 않는다 — 멤버 행 없이 홈으로 보내면 스팀 연결·내전·관리자 승인 목록 어디에도
 * 걸리지 않는 사실상 가입 불가 상태가 되고, 로그인할 때마다 온보딩이 반복됐다.
 */
export default function OnboardingClient() {
    const router = useRouter()
    const [doneMessage, setDoneMessage] = useState<string | null>(null)

    if (doneMessage) {
        return (
            <section className={`${CARD} p-6`}>
                <h2 className={H2}>신청이 접수되었어요</h2>
                <p className={`mt-1 ${MUTED}`}>관리자 승인 후 내전·스팀·랭킹 기능을 이용할 수 있어요.</p>
                <div className={`mt-4 ${ALERT.ok}`}>{doneMessage}</div>
                <button type="button" onClick={() => router.push('/')} className={`${BTN_PRIMARY} mt-6 w-full`}>
                    홈으로 가기
                </button>
            </section>
        )
    }

    return <MemberRegisterForm onRegistered={setDoneMessage} />
}
