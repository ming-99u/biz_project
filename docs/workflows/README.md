# 워크플로 파일 (직접 올려 주세요)

이 세 파일은 GitHub App 에 **Workflows 쓰기 권한이 없어** 에이전트가 푸시하지 못합니다
(`refusing to allow a GitHub App to create or update workflow … without workflows permission`).
그래서 저장소에는 `docs/workflows/` 에 두었습니다. 아래처럼 GitHub 웹에서 옮겨 주세요.

## 1. `ci.yml` — 타입·빌드·테스트

1. https://github.com/ming-99u/biz_project/new/main/.github/workflows 열기
   (폴더가 없으면 주소에 `.github/workflows/ci.yml` 을 그대로 넣으면 자동으로 만듭니다)
2. File name: `ci.yml`
3. 이 폴더의 `ci.yml` 내용을 전부 붙여넣기
4. `Commit changes…` → `Commit directly to the main branch` → Commit

## 2. `cloudflare-deploy.yml` — Cloudflare Workers 배포

같은 방법으로 `.github/workflows/cloudflare-deploy.yml` 을 만들고 `cloudflare-deploy.yml` 내용을 붙여넣습니다.

## 3. `collect.yml` — 매일 07:40 공고 수집

같은 방법으로 `.github/workflows/collect.yml`.

## 먼저 넣어야 하는 값 (저장소 Settings)

- **Secrets and variables → Actions → Secrets**
  - `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` (gov_project 와 같은 값 그대로 사용 가능)
  - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
  - `BIZINFO_API_KEY` (기업마당 키)
  - `GOV_API_KEY` (K-Startup 까지 받을 때 — gov_project 와 같은 값)
- **Secrets and variables → Actions → Variables**
  - `NEXT_PUBLIC_SITE_URL` = `https://mmooaa.com`
  - `NEXT_PUBLIC_OPERATOR_NAME`, `NEXT_PUBLIC_CONTACT_EMAIL`
  - `NEXT_PUBLIC_ADSENSE_CLIENT`, `NEXT_PUBLIC_ADSENSE_PUB_ID` (애드센스 승인 뒤)

## 확인

- Actions 탭에서 `CI` 가 초록불인지 확인
- `Cloudflare 배포` 를 한 번 수동 실행(`Run workflow`)하면 `biz-project.<account>.workers.dev` 주소가 로그에 나옵니다
- Cloudflare 대시보드에서 R2 버킷 `biz-project-inc-cache` 가 자동 생성됐는지 확인
