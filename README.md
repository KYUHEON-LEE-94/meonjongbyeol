# ⭐ 먼종별 (meonjongbyeol)

> **먼가 종겜하는 별난 것들** — 종겜방 멤버 전용 내전 · 스팀 · 롤 랭킹 커뮤니티.
> 내전 모집, 스팀 같은 게임/접속 중/할인, 디스코드 활동, 캘린더를 한곳에서.
> 운영: https://meonjongbyeol.vercel.app

**비상업적**이며 **디스코드 서버 멤버만 접근 가능한 비공개 서비스**입니다.

---

## 🚀 주요 기능

### 홈 대시보드
- **모집 중 내전 · 디스코드 음성 TOP 5(최근 7일) · 지금 스팀 접속 중 · 캘린더 · 새 소식(롤 패치 노트 / 스팀 할인)**

### 롤 랭킹
- **롤(협곡)** 솔로 랭크 랭킹 (`/lol`, 대표 계정 기준, 장착 칭호 표시)
- Riot API 키는 **LoL 키(`RIOT_LOL_API_KEY`) 하나만** 사용

### 계정 · 인증
- **디스코드 OAuth 전용 로그인** (`NEXT_PUBLIC_DISCORD_GUILD_ID` 설정 시 특정 서버 멤버만 허용)
- **라이엇 계정 최대 3개** 등록 + **대표 계정** 지정 (롤 랭킹엔 대표만 노출)
- 멤버 자가 등록 → 관리자 승인 워크플로
- 프로필 아바타는 **디스코드 프로필** 자동 연동, 프로필 프레임 선택

### 내전 (custom games)
- 종류: **롤 · 스팀 · 기타**, 일정·정원 지정 후 참가 신청 (기존 롤체 내전 글은 '종료된 기능' 안내만 표시 — 라운드·결과 테이블은 `20261201_drop_legacy_tft.sql`로 삭제)
- 대기열은 저장하지 않고 **신청 순번에서 파생** (승격 경합 없음)
- **롤 내전**: 증바람(칼바람)·협곡 선택, **드래그앤드롭 5:5 팀 배정**
  (협곡은 탑/정글/미드/원딜/서폿 포지션 슬롯, 카드에 롤 티어 표시, 외부인 카드 지원)
- **스팀 내전**: 멤버 보유 게임 + 스팀 전체 카탈로그에서 게임 선택
- 관리자·주최자는 승인 멤버를 직접 명단에 추가 가능

### 스팀
- 스팀 ID 등록 → **"나와 같은 게임을 가진 사람들"**, 함께 할 수 있는 멀티플레이 게임
- **"지금 스팀 접속 중"** 실시간 표시

### 디스코드 알림
- **내전 생성 시** 디스코드 채널에 임베드 알림(제목·종류·정원·일정·주최·링크)
- **시작 임박(기본 30분 전)** 자동 알림 — 내전당 1회만 발송
- 웹훅 방식이라 봇 불필요. URL 은 `DISCORD_WEBHOOK_URL` 환경변수로만 관리(서버 전용)

### 웹 푸시 알림 (PWA)
- 내전 상세의 **"🔔 시작 1시간 전 알림"** 토글로 기기(브라우저)에 푸시 구독을 등록
- 구독은 **기기 단위**이며 특정 내전에 종속되지 않는다 — 켜 두면 내가 **확정 참가**한(또는 주최한)
  모든 내전의 시작 1시간 전에 알림이 온다. **대기자는 받지 않는다**
- 발송은 `/api/cron/notify-reminders` 가 함께 처리한다 —
  **30분 창 = 디스코드 채널 웹훅**, **60분 창 = 개인 기기 웹 푸시**로 서로 독립적이며 각자 1회씩 발송
- VAPID 키(`NEXT_PUBLIC_VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT`)가 없으면
  푸시만 조용히 skip 되고 디스코드 알림은 그대로 동작한다
- **PWA**: `/manifest.webmanifest` + `/sw.js` 로 홈 화면 설치 지원.
  ⚠ **iOS/iPadOS 는 홈 화면에 추가한 PWA 안에서만** 웹 푸시가 동작한다(iOS 16.4+).
  Safari 탭에서는 토글 대신 설치 안내가 표시된다

### 카카오톡 공유
- 내전 상세 상단의 **"카톡 공유"** 버튼, 내전 생성 직후의 **"카톡으로 알리기"** 버튼으로 단톡방에 내전 카드를 보낸다
  (카카오톡 단톡방 자동 게시 API 는 없어서 사용자가 공유 대상을 고른다)
- `NEXT_PUBLIC_KAKAO_JS_KEY`(카카오 디벨로퍼스 JavaScript 키) 미설정·SDK 실패 시 Web Share → 링크 복사로 폴백

### Discord 활동
- `/discord` 에서 승인 멤버의 최근 30일 음성 시간·활동일·메시지 수 확인
- DB에 연결된 Discord 계정만 활동 봇 데이터와 서버에서 매칭하며 Discord ID는 브라우저에 노출하지 않음
- Railway 활동 API 장애 시 활동 보기만 조회 불가로 전환되고 다른 화면은 정상 유지

### 기타
- 🌗 **라이트 / 다크 테마 전환** (기기 설정 자동 감지 + 수동 토글)
- 관리자: 멤버 CRUD·승인·추방, 동기화 현황, 디스코드 활동, 상점·포인트 관리

---

## 🛠 기술 스택

| 영역 | 스택 |
|---|---|
| 프레임워크 | **Next.js 16** (App Router) + **React 19** + TypeScript 5 |
| 스타일 | Tailwind CSS v4 + Framer Motion + @dnd-kit |
| 데이터베이스 | Supabase (PostgreSQL) |
| 인증 | Supabase Auth — Discord OAuth |
| 외부 API | Riot Games API (LoL), Steam Web API, Discord Webhook · 활동 API |
| 배포 | Vercel + GitHub Actions (아래 "자동화" 참조) |

---

## 📁 동작 흐름

1. 디스코드로 로그인 → 프로필에서 라이엇 계정 등록 (최대 3개, 대표 지정)
2. 관리자 승인 → 대표 계정 랭크가 공개 랭킹에 노출
3. 서버가 Riot API(LoL 키)로 PUUID·솔로랭크를 수집해 Supabase에 저장 (`riot_accounts.lol_puuid`)
4. 웹 UI에서 내전·스팀·디스코드 활동·롤 랭킹을 시각화
5. 자동화(아래)가 정기적으로 전체 동기화 (429/5xx·520 자동 재시도 백오프)

---

## ⏱ 자동화 (스케줄)

모든 스케줄 작업은 **서버 엔드포인트를 외부에서 주기적으로 호출**하는 방식이다
(전부 `Authorization: Bearer <CRON_SECRET>` 헤더 · **GET** 인증).

| 작업 | 주기 | 트리거 | 엔드포인트 |
|---|---|---|---|
| **전체 랭크 동기화**(롤 솔로랭크) | 30분~1시간 | **cron-job.org** | `/api/admin/sync-all` |
| **내전 시작 임박 알림**(30분=디스코드 채널 · 60분=웹 푸시) | 5~10분 | **cron-job.org** | `/api/cron/notify-reminders` |
| **스팀 캐시**(보유 게임·persona·온라인) | 매일 | **cron-job.org** | `/api/admin/sync-steam` |
| 롤 패치 노트 · 스팀 할인 | 매일 | GitHub Actions (`sync-news.yml`) | `/api/cron/sync-lol-patch-notes`, `/api/cron/sync-steam-featured-deals` |
| 이달의 음성왕 포인트 | 매달 1~3일 | GitHub Actions | `/api/cron/monthly-voice-award` |

> 스케줄 트리거는 **cron-job.org(고빈도·스팀) + GitHub Actions(일간 롤 패치노트·스팀 할인, 월간 음성왕)** 두 곳뿐이다.
> Vercel Cron(`vercel.json`)은 cron-job.org 와 중복이라 제거했다 — 트리거를 한 곳에 모아 중복 호출을 없앤다.

### ⚠ 고빈도 크론은 cron-job.org 를 쓴다 (GitHub Actions 아님)

GitHub Actions 의 예약 실행(`schedule:`)은 **best-effort 라 분 단위 주기를 대량 드롭한다.**
실측상 30분 예정이 하루 6회, 10분 예정이 하루 6회만 실행돼(≈87~96% 누락) 랭크가 2~6시간
밀리고 내전 임박 알림이 놓쳤다. 그래서 **잦은 주기(랭크 동기화·내전 알림)는
[cron-job.org](https://cron-job.org) 로 옮겼고, 해당 GitHub 워크플로는 삭제**했다.
저빈도(일간 패치노트·월간 음성왕)는 GitHub 이 안정적이라 그대로 둔다.

**cron-job.org 설정 (401 이 나면 헤더 누락이다):**
1. 각 job 편집 → **Headers** 에 커스텀 헤더 추가
   - Key: `Authorization` / Value: `Bearer <CRON_SECRET 값>` (Vercel 환경변수 `CRON_SECRET` 과 동일, **`Bearer ` 접두사 + 공백 1개 필수**)
2. Method: **GET**
3. URL: `https://<배포도메인>/api/admin/sync-all`, `https://<배포도메인>/api/cron/notify-reminders`

> `sync-all` 은 배치 처리라 응답이 30초를 넘길 수 있다.
> cron-job.org 타임아웃(무료 30초)에 걸려 실제로는 성공해도 "Failed (timeout)"으로 기록되므로,
> **GET 크론은 작업을 백그라운드로 예약하고 즉시 202 를 반환**한다(`after()`, 실제 동기화는 Vercel
> `maxDuration=300s` 안에서 계속 돈다). 크론은 202 를 성공으로 보고, 결과는 Vercel 로그·`sync_logs`에서 확인.
> 서버가 매 호출마다 "stale 1시간+"만 골라 처리하므로 30분마다 자주 때려도 Riot 호출은 과하지 않다.

> Vercel 환경변수에 `CRON_SECRET`·`DISCORD_WEBHOOK_URL` 등록 필요.
> GitHub 저장소 Secrets(`SITE_URL`·`CRON_SECRET`)는 남은 일간/월간 워크플로가 계속 쓴다.

### Vercel 환경변수 체크리스트 (먼종별 리모델링 후)

- **필수:** `RIOT_LOL_API_KEY`, `RIOT_ACCOUNT_BASE_URL`, `RIOT_LOL_LEAGUE_BASE_URL`, `SITE_URL=https://meonjongbyeol.vercel.app`
- **선택:** `NEXT_PUBLIC_KAKAO_JS_KEY` — 카카오톡 공유(카카오 디벨로퍼스 → 플랫폼 Web 에 운영 도메인·`http://localhost:3000` 등록 필요)
- **삭제 가능(더 이상 읽지 않음):** `RIOT_API_KEY`, `RIOT_TFT_LEAGUE_BASE_URL`, `RIOT_TFT_MATCH_BASE_URL`, `NEXT_PUBLIC_LOL_ENABLED`,
  `DISCORD_REPORT_WEBHOOK_URL`, `WEEKLY_REPORT_INCLUDE_DOWN`, `RIOT_MATCH_DETAIL_DELAY_MS`, `RIOT_MATCH_ID_LOOKBACK`, `RIOT_MAX_NEW_MATCH_DETAILS`
- GitHub Secrets `SITE_URL` 도 새 도메인으로 갱신한다(`sync-news.yml`, `monthly-voice-award.yml`).

Discord 활동 보기를 사용하려면 Vercel에 아래 서버 환경변수를 추가한 뒤 재배포합니다. API 키 실제 값은 저장소에 기록하지 않습니다.

```text
DISCORD_ACTIVITY_API_KEY=
DISCORD_ACTIVITY_GUILD_ID=1556608001845239828
DISCORD_ACTIVITY_API_BASE_URL=https://tactician-discord-bot-mwonjonggem.up.railway.app
```

---

## 🔧 개발

```bash
npm run dev       # 개발 서버 (localhost:3000)
npm run build     # 프로덕션 빌드
npm run lint      # ESLint
npx tsc --noEmit  # 타입 검사
```

- 환경 변수·디렉토리 구조·설계 규칙 등 상세 문서는 [`CLAUDE.md`](./CLAUDE.md) 참조
- DB 마이그레이션은 `scripts/sql/`에 파일로 작성하고 Supabase SQL Editor에서 직접 실행 (**SQL 먼저 → 배포 나중**)
  - 예외: `20261201_drop_legacy_tft.sql`(TFT 레거시 테이블·컬럼 DROP)은 **배포 먼저 → SQL 나중**. 되돌릴 수 없으므로 백업 확인 후 실행

---

## 🔒 서비스 안내
- Riot·Steam API Key와 Supabase service role 키는 **서버 사이드에서만** 사용되며 클라이언트에 노출되지 않습니다.
- 상업적 목적 없이 커뮤니티 내부용으로만 운영합니다.
