# 워크플로 파일 (GitHub 웹에서 올려 주세요)

이 네 파일은 GitHub App 에 **Workflows 쓰기 권한이 없어** 에이전트가 푸시하지 못합니다
(`refusing to allow a GitHub App to create or update workflow … without workflows permission`).
그래서 저장소에는 `docs/workflows/` 에 두었습니다. 아래처럼 GitHub 웹에서 옮겨 주세요.

| 파일 | 하는 일 | 도는 때 |
|---|---|---|
| `ci.yml` | 타입·빌드·테스트(웹 + 파이프라인) | PR·main push |
| `collect.yml` | 기업마당 공고 수집 + **첨부 공고문 텍스트** + 2차 가공 → `web/data/programs.json` 커밋 | 매일 07:40 KST |
| `apply-refined.yml` | 스냅샷을 Supabase `biz_programs` 에 적재하고 해설 반영(`refined_at`) | 수집이 끝나면 자동 · 매일 08:10 KST |
| `cloudflare-deploy.yml` | Cloudflare Workers 배포 | `web/**` 가 바뀌면 |

## 1. `ci.yml`

1. https://github.com/ming-99u/biz_project/new/main/.github/workflows 열기
   (폴더가 없으면 주소에 `.github/workflows/ci.yml` 을 그대로 넣으면 자동으로 만듭니다)
2. File name: `ci.yml`
3. 이 폴더의 `ci.yml` 내용을 전부 붙여넣기
4. `Commit changes…` → `Commit directly to the main branch` → Commit

## 2. `collect.yml` — 매일 07:40 공고 + 첨부 분석

같은 방법으로 `.github/workflows/collect.yml` 을 만들고 `collect.yml` 내용을 붙여넣습니다.

## 3. `apply-refined.yml` — DB 반영

같은 방법으로 `.github/workflows/apply-refined.yml`.
이 파일의 `workflow_run.workflows` 값은 위 2번 워크플로 이름과 같아야 합니다(`매일 공고 수집`).

## 4. `cloudflare-deploy.yml`

같은 방법으로 `.github/workflows/cloudflare-deploy.yml`.

## 먼저 넣어야 하는 값 (저장소 Settings → Secrets and variables → Actions)

### Secrets
- `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` — 배포(gov_project 와 같은 값 그대로 사용 가능)
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` — 화면이 DB 를 읽을 때
- `SUPABASE_SERVICE_ROLE_KEY` — 수집·가공 반영용(서버·워크플로 전용, `NEXT_PUBLIC_` 금지)
- `BIZINFO_API_KEY` — 기업마당 키(6자리)
- `GOV_API_KEY` — K-Startup 까지 받을 때(선택)

### Variables
- `NEXT_PUBLIC_SITE_URL` = `https://mmooaa.com`
- `NEXT_PUBLIC_OPERATOR_NAME`, `NEXT_PUBLIC_CONTACT_EMAIL`
- `NEXT_PUBLIC_ADSENSE_CLIENT`, `NEXT_PUBLIC_ADSENSE_PUB_ID` (애드센스 승인 뒤)
- `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION`, `NEXT_PUBLIC_NAVER_SITE_VERIFICATION` (서치콘솔, 선택)

## Supabase — SQL 먼저

`apply-refined.yml` 은 아래 테이블·함수가 있어야 동작합니다. **Supabase SQL Editor 에서
`pipeline/sql/001_biz_schema.sql` 전체를 1회 실행**하세요(멱등 — 다시 실행해도 같습니다).

- 만드는 것: `biz_programs`(첨부·해설 컬럼 포함), `biz_funds`, `biz_collect_runs`, `biz_refine_rules`,
  `biz_upsert_program()`, `biz_apply_refined()`, `biz_refine_queue` 뷰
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
