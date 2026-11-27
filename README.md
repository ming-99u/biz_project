# 사장님 정책자금 알리미 (biz_project)

소상공인·자영업 사업자가 **정책자금을 빌리기 전에 숫자로 판단**하도록 돕는 정보 사이트입니다.
"지원사업 목록"이 아니라 **금리 비교 · 상환 계산 · 대환 절감 · 자격 진단**이 중심입니다.

- 사이트 이름(가칭): 사장님 정책자금 알리미
- 도메인: 아직 구매 전 — `NEXT_PUBLIC_SITE_URL` 하나만 바꾸면 `mmooaa.com`(또는 `biz.mmooaa.com`)으로 옮겨집니다. 코드에 도메인을 쓰지 않습니다.
- 운영 주소(예정): `https://mmooaa.com` · Worker 이름 `biz-project`

## 무엇이 들어 있나

| 화면 | 주소 | 내용 |
|---|---|---|
| 홈 | `/` | 핵심 숫자·도구 진입·금리 낮은 상품·접수 중 공고 |
| 금리 비교 | `/funds` | 정책자금 **18개 상품** 표 — 기준금리·가산·적용금리·한도·상환방식, 방식/자금군 필터, 우대 0.8%p 반영 토글 |
| 상환 계산기 | `/calculator/repay` | 소진공 표준 구조(5년·거치 2년·**원금 70% 3개월 분할 + 30% 만기**)·보증료 반영. 월 평균·총 이자·연도별/월별 표 |
| 대환 절감 계산기 | `/calculator/refinance` | 기존 고금리 대출 vs **4.50% 고정** 정책 대환. 월·총 이자 절감, 중도상환수수료, 손익분기 |
| 3분 자가진단 | `/me` | 업종·업력·매출·근로자·신용점수·지역 → 18개 상품을 **조건 충족/확인 필요/제외**로 나누고 **제외 사유**까지. 입력값은 서버로 보내지 않음 |
| 지원사업 공고 | `/programs`, `/programs/[id]` | 기업마당 공개 API 로 받은 공고(요약·기간·대상·신청방법·원문/첨부 링크·조회수) |
| 정책 페이지 | `/about` `/privacy` `/terms` `/contact` | 애드센스 승인에 필요한 4종 |

모든 화면 오른쪽 아래에 **반투명 플로팅 스크롤 버튼(↑·↓)** 이 있고, 휴대폰 하단 메뉴와 겹치지 않게 그 위로 띄웁니다.

## 구조

```
biz_project/
├── web/                       Next.js 16 App Router + Astryx 디자인 시스템 + Tailwind v4
│   ├── app/                   화면·메타데이터·sitemap·robots·ads.txt
│   ├── components/            FundExplorer · RepayCalculator · RefinanceCalculator · SelfCheck · FloatingNav …
│   ├── lib/
│   │   ├── funds.ts           정책자금 18개 상품 데이터(2026년 4분기 소진공 금리표)
│   │   ├── loan.ts            상환·대환 계산(순수 함수, 테스트 대상)
│   │   ├── self-check.ts      자가진단 규칙 엔진
│   │   ├── programs.ts        공고 읽기(Supabase `biz_programs` → 없으면 data/programs.json)
│   │   └── site.ts            도메인·이름·애드센스·기준일 한 곳
│   ├── data/programs.json     수집 스냅샷(120건, 실제 기업마당 데이터)
│   ├── tests/                 node 단위 테스트 5종
│   └── wrangler.jsonc         Cloudflare Workers(OpenNext) — biz-project / biz-project-preview
├── pipeline/                  Python 수집·정규화·첨부 텍스트 추출 (표준 라이브러리 + pypdf)
│   ├── src/biz_data/sources/bizinfo.py   기업마당 어댑터(실응답 스키마 반영)
│   ├── src/biz_data/sources/kstartup.py  K-Startup 어댑터
│   ├── src/biz_data/attachments.py       HWPX(zip+xml)·PDF·HWP 추출
│   ├── sql/001_biz_schema.sql            Supabase 마이그레이션 — 전부 `biz_` 접두사
│   └── tests/                            unittest 33개
└── .github/workflows/         ci · cloudflare-deploy · collect
```

## 데이터

| 데이터 | 출처 | 갱신 |
|---|---|---|
| 정책자금 금리·한도 | 소상공인시장진흥공단 «소상공인정책자금» 금리안내(2026년 4분기, 2026-10-06 적용) + 중소벤처기업부 「2026년 소상공인 정책자금 융자사업」 공고 | 분기 1회 `web/lib/funds.ts` 수정 |
| 지원사업 공고 | 기업마당(중소벤처기업부) 지원사업정보 공개 API `bizinfoApi.do` — `BIZINFO_API_KEY` | 매일 07:40 KST 자동(`collect.yml`) |
| (선택) K-Startup | 공공데이터포털 15125364 — `GOV_API_KEY` | 수동/확장 |

기업마당 상세에는 **공고문 전문이 없고** `본문출력파일`(HWPX/PDF/HWP)에 있습니다. `pipeline/src/biz_data/attachments.py` 가 텍스트를 꺼냅니다(HWPX 는 정확, PDF 는 pypdf, HWP 는 부분 추출 — pyhwp 권장).

## 명령

```bash
# 웹
cd web && npm install
npm run dev            # http://localhost:3002
npm run typecheck
npm test               # loan·funds·self-check·programs·site 테스트
npm run build
npm run cf:build       # OpenNext 빌드(배포 전 확인)

# 수집
cd pipeline
python -m unittest discover -s tests -v
BIZINFO_API_KEY=... PYTHONPATH=src python -m biz_data collect --source bizinfo --pages 3 --limit 120 --out ../web/data/programs.json
PYTHONPATH=src python -m biz_data extract downloads/공고문.hwpx
PYTHONPATH=src python -m biz_data fetch-attachment "<printFlpthNm>" --name 공고문.hwpx
```

## 환경변수

`web/.env.example` 참고. 요약:

- `NEXT_PUBLIC_SITE_URL` — 도메인(모든 절대 주소·sitemap·robots·ads.txt·OG)
- `NEXT_PUBLIC_SUPABASE_URL` · `NEXT_PUBLIC_SUPABASE_ANON_KEY` — 있으면 DB 의 `biz_programs` 를 읽고, 없으면 커밋된 `data/programs.json`
- `SUPABASE_SERVICE_ROLE_KEY` — 수집·반영용(서버/워크플로 전용, `NEXT_PUBLIC_` 금지)
- `BIZINFO_API_KEY` — 기업마당 자체 키(6자리)
- `NEXT_PUBLIC_ADSENSE_CLIENT` / `NEXT_PUBLIC_ADSENSE_PUB_ID` — 넣으면 광고 스크립트와 `ads.txt` 가 켜짐
- `NEXT_PUBLIC_OPERATOR_NAME` · `NEXT_PUBLIC_CONTACT_EMAIL` — 정책 페이지 표시

**키는 코드·데이터 파일·로그에 남기지 않습니다.** 로컬은 `.env.local`(gitignore), 배포는 Cloudflare/GitHub Secrets.

## Supabase

`gov_project` 와 **같은 프로젝트**를 쓰되 완전히 격리합니다.

- 이 사이트의 모든 테이블·함수는 `biz_` 접두사: `biz_programs`, `biz_funds`, `biz_collect_runs`, `biz_refine_rules`, `biz_upsert_program()`
- `gov_project` 의 기존 테이블(`programs` 등)을 만들거나 고치거나 지우는 SQL 은 **없습니다**
- 공고·상품은 공개 읽기(RLS `select`), 쓰기는 service_role 만. 실행 기록·가공 규칙은 공개 정책을 만들지 않습니다(fail-closed)
- 마이그레이션: `pipeline/sql/001_biz_schema.sql` (멱등 — 다시 실행해도 같음)

## 배포

- Cloudflare Workers + OpenNext, Worker `biz-project` / 미리보기 `biz-project-preview`, R2 버킷 `biz-project-inc-cache(-preview)`
- `main` push → 운영, 다른 브랜치 → 미리보기(`.github/workflows/cloudflare-deploy.yml`)
- 도메인을 붙일 때: `wrangler.jsonc` 의 `routes` 주석을 풀고 `NEXT_PUBLIC_SITE_URL` 을 바꾼 뒤 배포

## 주의 (금융 정보)

- 정책자금 금리는 **분기마다** 바뀝니다. 새 분기 금리표가 나오면 `web/lib/funds.ts` 의 값과 `FUNDS_EFFECTIVE_FROM` 을 함께 고칩니다.
- 계산은 월 단위 단리·단순화한 가정입니다. 실제 금리·한도·가능 여부는 소진공·보증기관·은행 심사로 정해집니다.
- 공고문 원문은 작성 기관 저작물입니다 — 요약과 원문 링크만 제공하고 원문을 통째로 복제하지 않습니다.
- 대출 중개·대행·승인 보장은 하지 않습니다(금융 관계 법령).
