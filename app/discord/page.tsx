import type { Metadata } from 'next'
import HeroBanner from '@/app/components/ui/HeroBanner'
import DiscordActivityPanel from '@/app/discord/DiscordActivityPanel'
import { CONTAINER, SHELL } from '@/lib/ui/styles'
import { loadPublicDiscordOverview } from '@/lib/discord/publicOverview'
import { getKstDateRange } from '@/lib/discord/activityHelpers'

// ⚠ ISR(경로 단위 공유 캐시) 페이지다. 세션을 읽지 않는다(cookies()/auth.getUser() 금지).
//   승인 멤버 매칭(approved 필터)은 loadPublicDiscordOverview(→ includeUnlinked:false)가 담당하고,
//   discord_id 는 Client Component 로 넘기지 않는다. 기간 변경·멤버 상세는 클라이언트 fetch(force-dynamic API)로만.
export const revalidate = 300

export const metadata: Metadata = {
  title: '디스코드 활동 · 먼종별',
}

export default async function DiscordActivityPage() {
  const overview = await loadPublicDiscordOverview(getKstDateRange(new Date(), 30))
  return (
    <main className={SHELL}>
      <div className={CONTAINER}>
        <HeroBanner
          kicker="Discord"
          title="디스코드 활동"
          description="음성 시간 · 활동일 · 메시지 수를 기간별(KST)로 확인하세요. 멤버를 누르면 날짜별 기록이 열려요."
        />
        <DiscordActivityPanel overview={overview} />
      </div>
    </main>
  )
}
