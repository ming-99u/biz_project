# 비즈모아 (biz_project)

소상공인·자영업 사업자가 **정책자금을 빌리기 전에 숫자로 판단**하도록 돕는 정보 사이트입니다.
"지원사업 목록"이 아니라 **금리 비교 · 상환 계산 · 대환 절감 · 자격 진단**이 중심입니다.

- 사이트 이름: **비즈모아** — 복지알리미(복지모아)와 짝을 이루는 소상공인 정책자금·지원사업 사이트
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
| 지원사업 공고 | `/programs`, `/programs/[id]` | 기업마당 공개 API 로 받은 공고(요약·기간·대상·신청방법·원문/첨부 링크·조회수) + 서식 다운로드·후기 |
| 서식 다운로드 안내 | `/programs/[id]/download?i=N` | 신청 서식이 어느 사업의 무엇인지, 함께 준비할 서류·놓치기 쉬운 점을 먼저 보여 주고 공식 원본으로 보낸다 (noindex) |
| 후기·건의 게시판 | `/community`, `/community/[id]` | 후기·꿀팁은 누구나, 건의·제보는 작성자·관리자만. 로그인은 이메일 또는 소셜 |
| 내 정보 | `/mypage` | 이름·이메일 확인, 회원 탈퇴 |
| 운영자 | `/admin/analytics` | 애드센스 수익·성과(AdSense Management API · 미설정 시 안내만) |
| 정책 페이지 | `/about` `/privacy` `/terms` `/contact` | 애드센스 승인에 필요한 4종 |

넓은 화면에서는 오른쪽 아래 **반투명 플로팅 스크롤 버튼(↑·↓)** 이 본문 바깥 여백에만 붙습니다.
본문을 덮는 휴대폰·좁은 화면(1200px 미만)에서는 그리지 않고, 대신 휴대폰 하단 메뉴를 씁니다.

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
│   │   ├── forms.ts           서식 목록·번호(`?i=`), 오픈 리다이렉트 방지(순수 함수)
│   │   ├── community*.ts      게시판 규칙·DB 접근(biz_community_*)
│   │   ├── auth.ts·db-member.ts  next-auth(이메일·카카오·네이버·구글) + biz_members
│   │   ├── ad-policy.ts·ad-suppress.ts  광고 지면 규칙
│   │   └── site.ts            도메인·이름·애드센스·기준일 한 곳
│   ├── data/programs.json     수집 스냅샷(120건, 실제 기업마당 데이터)
│   ├── tests/                 node 단위 테스트 5종
│   └── wrangler.jsonc         Cloudflare Workers(OpenNext) — biz-project / biz-project-preview
├── pipeline/                  Python 수집·정규화·첨부 추출·2차 가공 (표준 라이브러리 + pypdf + olefile)
│   ├── src/biz_data/sources/bizinfo.py   기업마당 어댑터(실응답 스키마 반영, 첨부 연동)
│   ├── src/biz_data/sources/kstartup.py  K-Startup 어댑터
│   ├── src/biz_data/attachments.py       HWPX(zip+xml)·HWPML(옛 한글 XML)·PDF(pypdf)·HWP(olefile) 추출
│   ├── src/biz_data/hwp5.py              HWP5 레코드 파서 — 표를 행 단위로 펼친다
│   ├── src/biz_data/enrich.py            첨부 내려받기 가드(용량·시간·캐시) + 추출
│   ├── src/biz_data/refine.py            2차 가공 — 한도·금리·서류·제외·함정 TOP3·해설
│   ├── src/biz_data/reviews.py           웹 후기 규격(1인칭·1후기=1글)·후기 게시판 글 맞추기
│   ├── src/biz_data/pipeline.py          collect → export-pending → refine → apply-refined (새 글은 비공개 pending)
│   ├── src/biz_data/ai_refine.py         AI 2차 가공 — 피클(ai-export·ai-apply)·Claude(MCP) 공통, 통과한 글만 공개
│   ├── src/biz_data/mcp_server.py        MCP 서버(refine_next·refine_save) — ai_refine 을 그대로 부른다
│   ├── src/biz_data/supabase.py          Supabase REST(service_role 전용)
│   ├── tools/verify_attachments.py       실데이터 추출 점검(기업마당 공고 번호로 바로)
│   ├── sql/001_biz_schema.sql            공고·상품 스키마 — 전부 `biz_` 접두사(멱등)
│   ├── sql/002_biz_community.sql         회원·게시판 스키마(멱등 · RLS · 댓글 수 트리거)
│   ├── sql/003_biz_community_web_reviews.sql  웹 후기 글(source_type·source_key·'웹 후기' 라벨)
│   ├── sql/004_biz_calc_rules.sql        계산기·금리표 기준값 표(biz_calc_rules — 분기 금리·소상공인 기준)
│   ├── sql/006_biz_ai_gate.sql           공개 전(pending·skipped) 공고를 공개 읽기 정책에서도 뺀다
│   ├── sql/007_biz_program_sources.sql   공고문 전문 저장 표(biz_program_sources)
│   ├── sql/008_biz_upsert_reparse.sql    원문 지문이 같아도 파싱이 고친 값을 반영(분류·지역·첨부·해시태그)
│   └── tests/                            unittest 100여 개(네트워크·키 없이 돈다)
├── tools/queue/queue.sh       피클용 AI 가공 대기열 도구(pull·push·result — 키 없이 gh 만)
└── docs/workflows/            ci · collect · apply-refined · ai-apply · cloudflare-deploy (웹에서 옮겨 올 파일)
```

## 데이터

| 데이터 | 출처 | 갱신 |
|---|---|---|
| 정책자금 금리·한도 | 소상공인시장진흥공단 «소상공인정책자금» 금리안내(2026년 4분기, 2026-10-06 적용) + 중소벤처기업부 「2026년 소상공인 정책자금 융자사업」 공고 | 분기 1회 `web/lib/funds.ts` 수정 |
| 지원사업 공고 | 기업마당(중소벤처기업부) 지원사업정보 공개 API `bizinfoApi.do` — `BIZINFO_API_KEY` | 매일 07:15 KST 자동(`collect.yml`) |
| (선택) K-Startup | 공공데이터포털 15125364 — `GOV_API_KEY` | 수동/확장 |

기업마당 상세에는 **공고문 전문이 없고** `본문출력파일`(HWPX/PDF/HWP)에 있습니다.

| 형식 | 읽는 법 | 표 처리 |
|---|---|---|
| HWPX | ZIP + OWPML(XML) | 행/셀을 `값 | 값` 으로 펼침 |
| HWPML | 옛 한글 XML(`<HWPML Version="2.x">`) — 이름이 없으면 내용(`<HWPML`)으로 판별 | 행/셀을 `값 | 값` 으로 펼침(깨진 XML 은 글자만) |
| PDF | pypdf | 페이지 텍스트(스캔 PDF 는 글자 없음 — 화면에 "공고 확인") |
| HWP | **olefile** 로 OLE 스트림 → 레코드 파서(`hwp5.py`) | 표 셀을 행 단위로 펼침 |

파서(`attachments.py`·`hwp5.py`)는 복지알리미(`gov_project/mcp/gov_data`)와 **같은 파일**입니다.
한쪽을 고치면 다른 쪽도 같이 맞춰 두고, 공개 인터페이스(`Extraction`·`kind_of`·`extract_text`·
`fetch_attachment`)는 그대로 유지합니다.

추출한 본문은 `attachment_text` 에, 형식·글자수·주의는 `attachment_meta` 에 남습니다. 그 위에서
`refine.py` 가 **지원 한도·금리·제외 조건·서류 체크리스트·함정 TOP3·해설**을 규칙으로 뽑아
`biz_programs` 의 컬럼(`limit_text`·`rate_text`·`exclusions`·`documents`·`pitfalls`·`guide`)에 넣고,
뽑지 못한 항목은 `missing` 에 남겨 화면에 "공고 확인"으로 표시합니다(추측값 금지).

```
기업마당 API ─ collect(첨부 텍스트) ─→ web/data/programs.json ─ refine ─→ guide 컬럼
                                          │
                                          └─ apply-refined ─→ Supabase biz_upsert_program + biz_apply_refined(refined_at)
                                               (새 글은 비공개 `pending` — 위 2차 가공은 AI 가 읽는 초안이다)
AI 2차 가공: 피클(대기열 JSON)·Claude(MCP)가 같은 함수(ai_refine.py)로 해설을 쓰고, 검사를 통과한 글만 공개
```

새 공고는 **AI 가 쓴 뒤에만 공개**됩니다 — 흐름·설정은 [docs/ai-refine.md](docs/ai-refine.md).

## 명령

```bash
# 웹
cd web && npm install
npm run dev            # http://localhost:3002
npm run typecheck
npm test               # loan·funds·self-check·programs·site·forms·community-rules 테스트
npm run lint           # eslint (flat config)
npm run build
npm run cf:build       # OpenNext 빌드(배포 전 확인)

# 수집·첨부·가공
cd pipeline
pip install "pypdf>=6.0" "olefile>=0.46"
python -m unittest discover -s tests -v

# 1) 수집(+앞쪽 30건은 첨부 공고문 텍스트까지) → 2차 가공(해설)까지 한 번에
#    규칙 해설은 앞 8천자로 계산하고 파일에는 --store-chars(기본 1,500자)만 저장한다.
#    자르지 않은 전문은 --sources-out 파일 → sources-apply 로 DB(biz_program_sources)에만 넣는다(AI 가 조각으로 읽는다)
BIZINFO_API_KEY=... PYTHONPATH=src python -m biz_data collect --source bizinfo \
  --pages 3 --limit 120 --attachments 30 --out ../web/data/programs.json

# 2) 이미 있는 스냅샷에 첨부만 더 채우기(캐시 사용)
PYTHONPATH=src python -m biz_data enrich --in ../web/data/programs.json --out ../web/data/programs.json --limit 40

# 3) 2차 가공 → 대기열/가공/반영
PYTHONPATH=src python -m biz_data export-pending --in ../web/data/programs.json --limit 20 --out pending_refine.json
PYTHONPATH=src python -m biz_data refine --in pending_refine.json --out refined.json            # 또는 --keep-guide
PYTHONPATH=src python -m biz_data merge-refined --snapshot ../web/data/programs.json --refined refined.json
PYTHONPATH=src python -m biz_data apply-refined --in refined.json --dry-run   # 키 없이 payload 확인

# 웹 후기(규칙 7항) — 해설의 후기를 게시판에 후기 1건=글 1건으로 올린다
PYTHONPATH=src python -m biz_data reviews-sync --dry-run          # 무엇이 바뀔지 미리보기
PYTHONPATH=src python -m biz_data reviews-sync --limit 20
PYTHONPATH=src python -m biz_data review-patch --in patch.json --dry-run  # 공개 글의 후기 문장만 교체

# 첨부 확인
PYTHONPATH=src python -m biz_data extract downloads/공고문.hwp
PYTHONPATH=src python -m biz_data fetch-attachment "<printFlpthNm>" --name 공고문.hwp
PYTHONPATH=src python tools/verify_attachments.py --bizinfo PBLN_000000000128155
```

## 환경변수

`web/.env.example` 참고. 요약:

- `NEXT_PUBLIC_SITE_URL` — 도메인(모든 절대 주소·sitemap·robots·ads.txt·OG)
- `NEXT_PUBLIC_SUPABASE_URL` · `NEXT_PUBLIC_SUPABASE_ANON_KEY` — 있으면 DB 의 `biz_programs` 를 읽고, 없으면 커밋된 `data/programs.json`
- `SUPABASE_SERVICE_ROLE_KEY` — 수집·반영용(서버/워크플로 전용, `NEXT_PUBLIC_` 금지)
- `BIZINFO_API_KEY` — 기업마당 자체 키(6자리)
- `NEXT_PUBLIC_ADSENSE_CLIENT` / `NEXT_PUBLIC_ADSENSE_PUB_ID` — 넣으면 광고 스크립트와 `ads.txt` 가 켜짐
- `NEXT_PUBLIC_OPERATOR_NAME` · `NEXT_PUBLIC_CONTACT_EMAIL` — 정책 페이지 표시
- `AUTH_SECRET` — 세션 서명 키(32바이트 이상). 회원 로그인에 꼭 필요
- `SUPABASE_URL` · `SUPABASE_SERVICE_KEY` — 회원·게시판 서버 접근(서버 전용)
- `ADMIN_EMAILS` · `biz_members.is_admin` — 운영자 판별(비우면 아무도 운영자가 아니다)
- `KAKAO_/NAVER_/GOOGLE_CLIENT_ID·SECRET` — 있는 것만 소셜 로그인 버튼이 켜진다. Google 은 네 사이트 공통 이름 `GOOGLE_OAUTH_CLIENT_ID·SECRET` 을 먼저 보고 `GOOGLE_CLIENT_ID·SECRET` 을 폴백으로 받으며, 키가 없으면 로그인 화면에 '준비 중' 비활성 버튼만 보인다(리디렉션 URI: `https://biz.mmooaa.com/api/auth/callback/google`)
- `RESEND_API_KEY` · `RESEND_FROM` — 비밀번호 재설정 메일(없으면 안내만)
- `ADSENSE_CLIENT_ID·CLIENT_SECRET·REFRESH_TOKEN` — 운영자 애드센스 지표
- `NEXT_PUBLIC_ADSENSE_SLOT_*` — 지면별 광고 단위 ID(없으면 광고를 그리지 않는다)

**키는 코드·데이터 파일·로그에 남기지 않습니다.** 로컬은 `.env.local`(gitignore), 배포는 Cloudflare/GitHub Secrets.

## Supabase

`gov_project` 와 **같은 프로젝트**를 쓰되 완전히 격리합니다.

- 이 사이트의 모든 테이블·함수·뷰는 `biz_` 접두사: `biz_programs`, `biz_funds`, `biz_collect_runs`,
  `biz_refine_rules`, `biz_upsert_program()`, `biz_apply_refined()`, `biz_refine_queue`
- `gov_project` 의 기존 테이블(`programs` 등)을 만들거나 고치거나 지우는 SQL 은 **없습니다**
- 공고·상품은 공개 읽기(RLS `select`), 쓰기는 service_role 만. 실행 기록·가공 규칙·대기열은 공개 정책을 만들지 않습니다(fail-closed)
- 마이그레이션: `pipeline/sql/001_biz_schema.sql`(공고·상품) · `002_biz_community.sql`(회원·게시판) · `003_biz_community_web_reviews.sql`(웹 후기 글) · `004_biz_calc_rules.sql`(계산기 기준값) · `005_biz_apply_period.sql`(해설의 신청기간을 날짜 칸에) · `006_biz_ai_gate.sql`(공개 전 글 숨김) · `007_biz_program_sources.sql`(공고문 전문) · `008_biz_upsert_reparse.sql`(같은 지문에서도 파싱이 고친 값 반영) · `010_biz_upsert_skip_noop.sql`(바뀐 게 없으면 행을 다시 쓰지 않음 — 디스크 IO) — 모두 멱등
- 회원·게시판 테이블: `biz_members`, `biz_community_posts`, `biz_community_comments` — RLS 켜고 공개 정책 없음(service_role 만 접근)
- 웹 후기 글은 같은 `biz_community_posts` 에 `source_type='web_summary'`·`author_label='웹 후기'` 로 들어가고, `source_key`(원문 주소 지문)로 후기 1건 = 글 1건을 맞춥니다. 회원 글(`source_type='member'`)과 화면에서 구분됩니다.
- 운영자는 SQL 한 줄로 켭니다: `update public.biz_members set is_admin = true where lower(email) = '본인주소';`
- 2차 가공 반영: `biz_apply_refined(payload)` 가 원문(`content_hash`)·첨부(`attachment_hash`)가 그 사이에 바뀌었으면 `stale` 을 돌려주고 쓰지 않습니다(낡은 해설이 새 공고를 덮지 않게)
- 대기열: `biz_refine_queue` 뷰 = 해설이 없거나 첨부가 바뀐 공고(마감 제외)

## 배포

- Cloudflare Workers + OpenNext, Worker `biz-project` / 미리보기 `biz-project-preview`, R2 버킷 `biz-project-inc-cache(-preview)`
- `main` push → 운영, 다른 브랜치 → 미리보기(`.github/workflows/cloudflare-deploy.yml`)
- 도메인을 붙일 때: `wrangler.jsonc` 의 `routes` 주석을 풀고 `NEXT_PUBLIC_SITE_URL` 을 바꾼 뒤 배포

## 주의 (금융 정보)

- 정책자금 금리는 **분기마다** 바뀝니다. 새 분기 금리표가 나오면 `web/lib/funds.ts` 의 값과 `FUNDS_EFFECTIVE_FROM` 을 함께 고칩니다.
- 계산은 월 단위 단리·단순화한 가정입니다. 실제 금리·한도·가능 여부는 소진공·보증기관·은행 심사로 정해집니다.
- 공고문 원문은 작성 기관 저작물입니다 — 요약과 원문 링크만 제공하고 원문을 통째로 복제하지 않습니다.
- 대출 중개·대행·승인 보장은 하지 않습니다(금융 관계 법령).
