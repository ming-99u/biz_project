# 워크플로 파일

실제로 도는 파일은 `.github/workflows/` 에 있고, 이 폴더(`docs/workflows/`)는 같은 내용의 사본입니다.
워크플로를 고칠 때는 **두 곳을 같이** 고칩니다. (에이전트의 GitHub App 에 Workflows 쓰기 권한이 없는 환경에서는
`.github/workflows/` 푸시가 막힙니다 — 그때는 여기 사본을 GitHub 웹에서 옮겨 넣습니다.)

| 파일 | 하는 일 | 도는 때 |
|---|---|---|
| `ci.yml` | 타입·빌드·테스트(웹 + 파이프라인) | PR·main push |
| `collect.yml` | 기업마당 공고 수집 + **첨부 공고문 텍스트** + 규칙 가공(초안) → `web/data/queue.json`(수집분) · `programs.json`(공개분 — 새 글은 AI 가 써서 공개된 것만) 커밋. 그 뒤 **첨부 전문**을 `biz_program_sources` 에 넣고(`sources-apply`), 예전 글의 전문을 하루 10건씩 다시 받는다(`source-refill`, 입력 `refill`) | 손으로(dispatch)만 — 예약 크론 없음(2026-12-26) |
| `apply-refined.yml` | 수집분을 Supabase `biz_programs` 에 적재하고 해설 반영(새 글은 비공개 `pending`) + AI 가공 대기열 내보내기(원문 글자 수 예산 — 변수 `AI_BUDGET_CHARS`·입력 `budget_chars`) | 수집이 끝나면 자동 · 매일 08:10 KST |
| `ai-apply.yml` | 피클이 쓴 AI 2차 가공 결과를 검사·반영하고 **통과한 새 글을 공개**, 이어서 **다음 묶음**을 내보낸다 — `docs/ai-refine.md` | 피클이 결과를 올리면(dispatch) · 매일 09:30 KST 안전망 · 손으로 |
| `cloudflare-deploy.yml` | R2 버킷 준비 → 빌드·배포 → Worker 비밀값 넣기 | `web/**` 가 바뀌면 · 손으로 |

## 하루 한 번만 수집한다 (2026-12-06)

수집 명령(`collect`)은 **오늘(KST) 이미 정상 수집한 출처를 건너뜁니다.** 수동 실행 뒤 예약 크론이 또 돌아
기업마당 API 하루 한도를 두 번 쓰던 일을 막습니다. 수집 이력은 첨부 캐시 폴더
(`pipeline/tmp/attachments/.collect-state.json` — `actions/cache` 가 실행 사이에 보존)에 남고,
날짜는 UTC 로 적힌 값을 KST 로 바꿔 비교합니다. 실패만 한 출처는 막지 않고 다시 받습니다.
정말 한 번 더 받으려면 `collect --force`.
워크플로 파일은 고칠 필요가 없습니다 — 가드는 코드(`pipeline/src/biz_data/collect_guard.py`) 안에 있습니다.

## 넣어야 하는 값 (저장소 Settings → Secrets and variables → Actions)

### Secrets

| 이름 | 값 | 없으면 |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | Cloudflare → My Profile → API Tokens → 템플릿 `Edit Cloudflare Workers` (gov_project 와 같은 값 가능) | 배포를 건너뜀 |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare 대시보드 주소창의 32자리 | 배포를 건너뜀 |
| `SUPABASE_SERVICE_ROLE_KEY` | gov_project 와 같은 Supabase 프로젝트 → Settings → API → `service_role` | DB 반영을 건너뜀 · 로그인·게시판 안 됨 |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 같은 화면의 `anon`(publishable) 키 | 공고를 DB 대신 저장소 스냅샷으로 보여 줌 |
| `BIZINFO_API_KEY` | 기업마당 키(6자리) | 수집을 건너뜀 |
| `GOV_API_KEY` (선택) | K-Startup 까지 받을 때 | — |
| `AUTH_SECRET` (선택) | 긴 임의 문자열 | 첫 배포 때 한 번 만들어 Worker 에만 넣음 |
| `GA_PROPERTY_ID` (선택) | GA4 속성 ID(숫자) — 운영자 방문 통계 | `/admin/analytics` 에 숫자가 안 나옴 |
| `GA_SERVICE_ACCOUNT_JSON` (선택) | GA4 서비스 계정 키 JSON 통째로(또는 base64) | 같은 칸이 '연결 전' 안내만 보여 줌 |

값이 없는 단계는 **건너뜁니다**(빨간 X 가 아니라 안내만 남습니다). 넣은 뒤 Actions → Run workflow.
Supabase 주소는 gov_project 프로젝트 주소가 기본값이라 따로 넣지 않아도 됩니다
(`NEXT_PUBLIC_SUPABASE_URL` Secret/Variable 로 바꿀 수 있습니다).

### Variables — 전부 선택

- `NEXT_PUBLIC_SITE_URL` — 기본값은 실제로 열리는 `https://biz-project.bokji-alimi.workers.dev`. 도메인을 붙이면 그 주소로 바꿉니다.
- `NEXT_PUBLIC_OPERATOR_NAME`(기본 `비즈모아`), `NEXT_PUBLIC_CONTACT_EMAIL`
- `NEXT_PUBLIC_ADSENSE_CLIENT`, `NEXT_PUBLIC_ADSENSE_PUB_ID` (애드센스 승인 뒤)
- `NEXT_PUBLIC_GA_ID` — GA4 측정 ID(`G-…`). **운영(main) 빌드에만** 넣어 미리보기 방문이 통계에 섞이지 않게 한다
- `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION`, `NEXT_PUBLIC_NAVER_SITE_VERIFICATION` (서치콘솔, 선택)
- `AI_BUDGET_CHARS` — AI 가공 대기열 한 묶음에 싣는 원문 글자 수(기본 `300000`). AI 사용 한도에 맞춰 줄이거나 늘린다

## Cloudflare 화면에서 따로 할 일이 없습니다

배포 워크플로가 대신 합니다.

- R2 버킷 `biz-project-inc-cache` 가 없으면 만듭니다.
- 배포 뒤 Worker 비밀값 `SUPABASE_URL`·`SUPABASE_SERVICE_KEY`·`AUTH_SECRET` 을 넣습니다.

## Supabase — SQL

`pipeline/sql/001_biz_schema.sql` → `002_biz_community.sql` → `003_biz_community_web_reviews.sql` 순서로 실행합니다
(그 뒤 `004`·`005`, AI 가공을 쓰면 `006_biz_ai_gate.sql` — 공개 전 공고를 공개 읽기 정책에서도 뺍니다,
`007_biz_program_sources.sql` — 공고문 전문 표. 실행 전에는 AI 가 발췌로 새 글만 쓰고 예전 글 다시 쓰기는 기다립니다)
(멱등 — 다시 실행해도 같습니다). **운영 프로젝트에는 2026-12-01 에 적용했습니다.** 미리보기 프로젝트를 쓰려면 거기에도 실행합니다.

- 만드는 것: `biz_programs`(첨부·해설 컬럼 포함), `biz_funds`, `biz_collect_runs`, `biz_refine_rules`,
  `biz_members`, `biz_community_posts`, `biz_community_comments`, `biz_upsert_program()`, `biz_apply_refined()`, `biz_refine_queue` 뷰
- gov_project 의 기존 테이블(`programs` 등)은 건드리지 않습니다(전부 `biz_` 접두사)

## Cloudflare — 도메인 연결 순서

1. Cloudflare 대시보드 → Workers & Pages → `biz-project` 가 배포됐는지 확인
   (첫 배포는 `Cloudflare 배포` 워크플로를 `Run workflow` 로 한 번 수동 실행)
2. `mmooaa.com` 도메인을 Cloudflare 에 추가(네임서버 변경)하고 존이 `Active` 가 될 때까지 대기
3. `web/wrangler.jsonc` 의 `routes` 주석을 풀고 `pattern` 을 `mmooaa.com` 으로
4. GitHub Variables 의 `NEXT_PUBLIC_SITE_URL` 을 `https://mmooaa.com` 으로
5. `main` 에 푸시하면 배포 → `https://mmooaa.com` 접속 확인(인증서는 자동)

## 확인

- Actions 탭에서 `CI` 가 초록불인지
- `매일 공고 수집` 을 `Run workflow` 로 한 번 돌려 `web/data/programs.json` 커밋이 생기는지
- `DB 반영` 로그에 `반영 N건 — 적재 N · 해설 N` 이 찍히는지
- Supabase Table Editor 에서 `biz_programs` 의 `limit_text`·`documents`·`refined_at` 이 채워졌는지
