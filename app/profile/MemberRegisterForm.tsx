'use client'

import { FormEvent, useState } from 'react'
import {
    MEMBER_NAME_MAX,
    RIOT_GAME_NAME_MAX,
    RIOT_OR_STEAM_REQUIRED_MESSAGE,
    RIOT_TAGLINE_MAX,
    STEAM_INPUT_RAW_MAX,
} from '@/lib/members/memberInput'
import { ALERT, BTN_GHOST, BTN_PRIMARY, CARD, H2, HINT, INPUT, LABEL, MUTED } from '@/lib/ui/styles'

type AccountKind = 'riot' | 'steam'

type Props = {
    /** 등록 성공 시 서버 메시지와 함께 호출한다. 다음 화면 전환은 호출자가 정한다. */
    onRegistered: (message: string) => void
    /** 봇이 계정을 발급한 승인 멤버의 현재 이름. 있으면 '신청' 대신 '계정 등록'으로 안내한다. */
    setupName?: string
}

const KIND_META: Record<AccountKind, { title: string; desc: string }> = {
    riot: { title: '롤 계정', desc: '라이엇 ID로 등록하고 롤 랭킹에 참여해요.' },
    steam: { title: '스팀 계정', desc: '스팀 프로필로 등록하고 같이 할 게임을 찾아요.' },
}

/**
 * 첫 멤버 등록 폼. 라이엇 ID 또는 스팀 계정 중 **최소 1개**가 필수다(둘 다도 가능).
 * 선택한 쪽은 필수 입력, 다른 쪽은 '선택 입력'으로 접어 둔다.
 * 최종 판정은 서버(POST /api/me/member)가 한다 — 여기의 비활성화는 UX 용이다.
 */
export default function MemberRegisterForm({ onRegistered, setupName }: Props) {
    const [kind, setKind] = useState<AccountKind>('riot')
    const [otherOpen, setOtherOpen] = useState(false)

    const [memberName, setMemberName] = useState(setupName ?? '')
    const [riotGameName, setRiotGameName] = useState('')
    const [riotTagline, setRiotTagline] = useState('')
    const [steamInput, setSteamInput] = useState('')

    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)

    // 선택한 계정 + (펼쳐 둔 경우에만) 다른 계정을 보낸다. 접어 둔 입력값은 제출에서 뺀다.
    const useRiot = kind === 'riot' || otherOpen
    const useSteam = kind === 'steam' || otherOpen
    const effRiotName = useRiot ? riotGameName.trim() : ''
    const effRiotTag = useRiot ? riotTagline.trim() : ''
    const effSteam = useSteam ? steamInput.trim() : ''
    const riotFilled = effRiotName !== '' && effRiotTag !== ''
    const riotPartial = !riotFilled && (effRiotName !== '' || effRiotTag !== '')
    const steamFilled = effSteam !== ''
    const hasAccount = riotFilled || steamFilled
    const canSubmit = memberName.trim() !== '' && hasAccount && !riotPartial && !loading

    const otherKind: AccountKind = kind === 'riot' ? 'steam' : 'riot'

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault()
        if (!canSubmit) return
        setLoading(true)
        setError(null)
        try {
            const res = await fetch('/api/me/member', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    member_name: memberName,
                    riot_game_name: effRiotName,
                    riot_tagline: effRiotTag,
                    steam: effSteam,
                }),
            })
            const body = await res.json().catch(() => ({}))
            if (!res.ok || !body.ok) {
                throw new Error(body.message ?? '신청에 실패했습니다.')
            }
            onRegistered(body.message ?? '신청이 접수되었습니다. 관리자 승인 후 이용할 수 있어요.')
        } catch (e) {
            setError(e instanceof Error ? e.message : '오류가 발생했습니다.')
        } finally {
            setLoading(false)
        }
    }

    const riotFields = (
        <div className="space-y-3">
            <div className="space-y-1.5">
                <label htmlFor="reg-riot-name" className={LABEL}>라이엇 게임명</label>
                <input
                    id="reg-riot-name"
                    type="text"
                    value={riotGameName}
                    onChange={(e) => setRiotGameName(e.target.value)}
                    maxLength={RIOT_GAME_NAME_MAX}
                    className={INPUT}
                    autoComplete="off"
                />
            </div>
            <div className="space-y-1.5">
                <label htmlFor="reg-riot-tag" className={LABEL}>태그라인</label>
                <div className="flex items-center gap-2">
                    <span className="font-bold text-subtle">#</span>
                    <input
                        id="reg-riot-tag"
                        type="text"
                        value={riotTagline}
                        onChange={(e) => setRiotTagline(e.target.value)}
                        maxLength={RIOT_TAGLINE_MAX}
                        className={INPUT}
                        placeholder="KR1"
                        autoComplete="off"
                    />
                </div>
            </div>
            {riotPartial && <p className="text-xs font-bold text-warn-ink">게임명과 태그라인을 모두 입력해주세요.</p>}
            <p className={HINT}>이미 등록된 멤버라면 기존과 같은 라이엇 ID를 입력하세요. 기존 랭킹 기록에 그대로 연결됩니다.</p>
        </div>
    )

    const steamFields = (
        <div className="space-y-1.5">
            <label htmlFor="reg-steam" className={LABEL}>스팀 ID 또는 프로필 주소</label>
            <input
                id="reg-steam"
                type="text"
                value={steamInput}
                onChange={(e) => setSteamInput(e.target.value)}
                maxLength={STEAM_INPUT_RAW_MAX}
                className={INPUT}
                placeholder="https://steamcommunity.com/id/... 또는 7656119..."
                autoComplete="off"
            />
            <p className={HINT}>SteamID64, 프로필 URL, 커스텀 URL, 친구 코드 모두 가능해요.</p>
        </div>
    )

    return (
        <section className={`${CARD} p-6`}>
            <h2 className={H2}>{setupName ? '롤 · 스팀 계정 등록' : '멤버 등록 신청'}</h2>
            <p className={`mt-1 ${MUTED}`}>
                {setupName
                    ? '둘 중 하나만 등록해도 돼요. 등록하면 바로 이용할 수 있어요.'
                    : '라이엇 ID 또는 스팀 계정 중 하나는 꼭 필요해요. 관리자 승인 후 이용할 수 있어요.'}
            </p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-6">
                <div className="space-y-1.5">
                    <label htmlFor="reg-member-name" className={LABEL}>단톡방 아이디</label>
                    <input
                        id="reg-member-name"
                        type="text"
                        value={memberName}
                        onChange={(e) => setMemberName(e.target.value)}
                        maxLength={MEMBER_NAME_MAX}
                        className={INPUT}
                        required
                    />
                </div>

                <fieldset className="space-y-3">
                    <legend className={`${LABEL} mb-3`}>어떤 계정으로 등록할까요?</legend>
                    <div role="radiogroup" className="grid gap-3 sm:grid-cols-2">
                        {(['riot', 'steam'] as const).map((k) => {
                            const selected = kind === k
                            return (
                                <button
                                    key={k}
                                    type="button"
                                    role="radio"
                                    aria-checked={selected}
                                    onClick={() => {
                                        setKind(k)
                                        setOtherOpen(false)
                                    }}
                                    className={`rounded-2xl p-4 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${
                                        selected
                                            ? 'bg-brand/10 ring-2 ring-brand'
                                            : 'bg-surface-2 ring-1 ring-line hover:ring-line-strong'
                                    }`}
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-sm font-extrabold text-fg">{KIND_META[k].title}</span>
                                        <span
                                            aria-hidden
                                            className={`h-4 w-4 shrink-0 rounded-full border-2 ${
                                                selected ? 'border-brand bg-brand' : 'border-line-strong'
                                            }`}
                                        />
                                    </div>
                                    <p className={`mt-1 ${HINT}`}>{KIND_META[k].desc}</p>
                                </button>
                            )
                        })}
                    </div>
                </fieldset>

                <div className="rounded-2xl bg-surface-2/60 p-4 ring-1 ring-line">
                    <div className="mb-3 text-xs font-black text-brand-ink">
                        {KIND_META[kind].title} <span className="text-subtle">· 필수</span>
                    </div>
                    {kind === 'riot' ? riotFields : steamFields}
                </div>

                <div>
                    <button
                        type="button"
                        onClick={() => setOtherOpen((v) => !v)}
                        aria-expanded={otherOpen}
                        className={`${BTN_GHOST} w-full`}
                    >
                        {otherOpen ? '접기' : `${KIND_META[otherKind].title}도 함께 등록하기 (선택)`}
                    </button>
                    {otherOpen && (
                        <div className="mt-3 rounded-2xl p-4 ring-1 ring-line">
                            <div className="mb-3 text-xs font-black text-muted">
                                {KIND_META[otherKind].title} <span className="text-subtle">· 선택</span>
                            </div>
                            {otherKind === 'riot' ? riotFields : steamFields}
                        </div>
                    )}
                </div>

                {!hasAccount && (
                    <p className="text-xs font-bold text-warn-ink">{RIOT_OR_STEAM_REQUIRED_MESSAGE}</p>
                )}

                <button type="submit" disabled={!canSubmit} className={`${BTN_PRIMARY} w-full`}>
                    {loading ? '처리 중...' : setupName ? '계정 등록하기' : '등록 신청하기'}
                </button>
            </form>

            {error && <div className={`mt-4 ${ALERT.error}`}>{error}</div>}
        </section>
    )
}
