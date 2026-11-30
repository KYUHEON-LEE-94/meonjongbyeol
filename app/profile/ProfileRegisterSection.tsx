'use client'

import { useRouter } from 'next/navigation'
import MemberRegisterForm from './MemberRegisterForm'

/** /profile 에서 멤버 행이 없을 때의 첫 등록. 성공하면 서버 컴포넌트를 다시 그려 수정 폼으로 전환한다. */
export default function ProfileRegisterSection() {
    const router = useRouter()
    return <MemberRegisterForm onRegistered={() => router.refresh()} />
}
