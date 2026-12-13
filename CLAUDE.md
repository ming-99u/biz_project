# 이 저장소에서 일할 때

> 수집·AI 2차 가공을 어디서(키 없이 gh 만 / 키 있는 CLI / MCP) 어떻게 돌리는지는 `AGENTS.md` 에 있다 — @AGENTS.md

비즈모아 — 소상공인·자영업 정책자금 **금리 비교·상환 계산·대환 절감·자격 진단**과
**공고문 첨부 분석** 사이트. 개인 프로젝트이고, 목적은 애드센스 광고 수익이다.
방향 결정은 사용자가, 구현·검증은 에이전트가 맡는다.

## 절대 규칙

1. **도메인을 코드에 쓰지 않는다.** `NEXT_PUBLIC_SITE_URL`(기본 `https://mmooaa.com`)만 바꾸면 모든 절대 주소가 따라오게 유지한다. `lib/site.ts` 를 거치지 않는 절대 URL 을 만들지 않는다.
2. **시크릿을 코드·데이터·로그에 남기지 않는다.** `BIZINFO_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `CLOUDFLARE_API_TOKEN` 등은 환경변수/Secrets 로만. 예외 메시지에도 키를 넣지 않는다(`pipeline/src/biz_data/http.py` 의 redact, `supabase.py` 의 오류 메시지).
3. **Supabase 는 gov_project 와 공유한다.** 모든 테이블·함수·뷰는 `biz_` 접두사. `gov_project` 의 기존 테이블(`programs`, `community_posts`, `refine_rules`, `profiles` …)을 만들거나 고치거나 지우는 SQL 금지 — 격리가 이 저장소의 전제다.
4. **숫자는 근거와 함께.** 금리·한도는 공식 금리표/공고에서 옮기고 `FUNDS_EFFECTIVE_FROM`·확인일을 함께 갱신한다. 공고문에서 확인하지 못한 값은 비워 두고 화면에서 "공고 확인"으로 표시한다(추측값 금지 — `refine.missing`).
5. **금융 정보 주의.** 승인·수익 보장 문구 금지, 대출 중개·대행 금지, 공고문 원문 통째 복제 금지, 계산 결과에는 "심사에 따라 달라진다"는 한계를 적는다.

## 작업 규칙

- 톤: 사장님이 읽는 한국어. 짧고 구체적으로, 숫자를 먼저. "~해요"체. AI 티 나는 상투구·이모지 남발 금지.
- 화면을 바꾸면 `npm run typecheck`·`npm test`·`npm run build` 를 통과시킨다.
- 계산 로직(`lib/loan.ts`)·진단 규칙(`lib/self-check.ts`)·상품 데이터(`lib/funds.ts`)를 바꾸면 `web/tests/` 의 해당 테스트를 함께 고친다.
- 수집·추출·가공 파이프라인을 바꾸면 `cd pipeline && python -m unittest discover -s tests` 를 돌린다(네트워크·키 없이 돈다).
- 첨부 추출을 건드리면 **실파일로 확인**한다: `python tools/verify_attachments.py --bizinfo <공고번호>` (HWP·HWPX·HWPML·PDF).
- 워크플로는 `.github/workflows/` 에 있고 `docs/workflows/` 는 사본이다 — 고칠 때 **두 곳을 같이** 고친다. GitHub App 에 Workflows 쓰기 권한이 없는 환경에서는 `.github/workflows/` 푸시가 막힌다. 그때는 사본만 고치고 사용자가 GitHub 웹에서 옮겨 넣도록 안내한다.
- 커밋은 작게, 메시지는 `feat:`, `fix:`, `docs:`, `chore(data):` 접두사.

## 데이터 흐름

```
기업마당 API ──collect(+첨부 다운로드)──> pipeline/src/biz_data ──> web/data/programs.json
                                                                      │
                                                     refine(규칙) ────┤ guide·한도·금리·서류·함정 (AI 가 읽는 초안)
                                                                      │
                                       apply-refined(Secrets 있을 때) ─┴─> Supabase biz_programs ──> lib/programs.ts
                                         새 글은 status='pending'(비공개)   └─> IndexNow (공개된 글의 URL, NEXT_PUBLIC_SITE_URL)
첨부 전문(자르지 않은 본문) ── collect --sources-out → sources-apply ──> Supabase biz_program_sources (DB 전용 — 스냅샷·biz_programs 에는 발췌 1,500자만)
                          └─ 예전 글은 source-refill 이 하루 조금씩 다시 받아 채운다(출처 API 는 부르지 않는다)
AI 2차 가공(ai_refine.py) ── 피클: ai-export → pipeline/queue 브랜치 → ai-apply / Claude: MCP refine_next → refine_source → refine_save
                          └─> 전문을 조각으로 끝까지 읽고 확인표(receipts)를 돌려준 글만 반영한다
                          └─> 검사 통과한 글만 공개(status=공고 상태) ──> 다음 collect 의 ai-snapshot 이 programs.json 에 넣는다
정책자금 금리표(분기 1회 수동) ──> web/data/calc-rules.json ──> biz_calc_rules ──> /funds · /me · /calculator · /compare
```

**새 공고는 AI 가 쓴 뒤에만 공개한다**(`docs/ai-refine.md`). 고를 글·규칙·검사·공개 조건은 `ai_refine.py` 한 곳에만 둔다 —
`cli.py`·`mcp_server.py`·워크플로에 판단을 넣지 않는다. `biz_programs` 를 읽는 화면 조회에는 `status=not.in.(pending,skipped)` 를
꼭 건다(`web/lib/programs.ts` `VISIBLE_STATUS_FILTER`).

### 에이전트·검색 유입 (2026-12-02)

| 파일 | 역할 |
|---|---|
| `web/lib/seo.ts` | robots.txt 에 명시하는 AI 크롤러 목록(GPTBot·ClaudeBot·PerplexityBot 등) |
| `web/lib/prefill.ts` | 계산기·자가진단 URL 파라미터 검증(프리필). `llms.txt` 예시와 같은 이름을 쓴다 |
| `web/lib/related.ts` | 유사 공고 추천 — 4개 사이트 공통 점수제(같은 지역 +3·전국 +1·분야 +2·낱말 +2·마감임박 +1, 동점은 마감→조회→최신, 최소 3건). 계산기·서식·상세에 붙인다 |
| `web/lib/compare.ts` | `/compare` 비교 글 3편 — 숫자는 `biz_calc_rules` 에서 계산해 넣는다 |
| `web/lib/indexnow.ts` · `pipeline/.../indexnow.py` | IndexNow 키(두 곳이 같아야 함 — `pipeline/tests/test_indexnow.py`)와 전송 |

### 첨부 추출 (`pipeline/src/biz_data/`)

| 파일 | 역할 |
|---|---|
| `attachments.py` | 형식 판별·내려받기 가드·HWPX/HWPML/PDF 추출(복지알리미와 같은 파일 — 고칠 때 양쪽 맞춤) |
| `hwp5.py` | HWP5(OLE) 레코드 파서 — 본문과 **표 셀**을 행 단위로 펼친다 |
| `enrich.py` | 읽을 수 있는 첨부를 전부(공고당 12개·자르지 않음 — 폭주 방지 상한만)·용량·시간 예산·캐시, 실패는 경고로. meta 에 `full`·`ok` |
| `source.py` | 공고문 전문을 조각(15,000자)으로 나누기·확인표(receipt)·전문 표시(`is_full`) — 모아 시리즈 공통 |
| `refine.py` | 한도·금리·제외·서류·함정 TOP3·해설(규칙 기반, `missing` 표시) |
| `reviews.py` | 웹 후기 규격(1인칭·1후기=1글·700자·headline 50자)·후기 게시판 글 맞추기(`docs/refine-rules.md` 7항) |
| `pipeline.py` | `collect` → `export-pending` → `refine` → `merge-refined` / `apply-refined` (새 글은 `pending`) |
| `ai_refine.py` | AI 2차 가공 코어 — `queue`(가공할 글·규칙·초안·원문 조각, 글자 수 예산) · `source_part` · `apply`(확인표·검사·반영·공개) · `refill`(전문 다시 채우기) · `snapshot`(공개 스냅샷 맞추기) |
| `mcp_server.py` | MCP 도구 `refine_next`·`refine_source`·`refine_save` — `ai_refine` 만 부른다 |
| `collect_guard.py` | 하루 한 번만 수집 — 오늘(KST) 이미 정상 수집한 출처는 건너뛴다(상태: 첨부 캐시 폴더 `.collect-state.json`, `--force` 로 넘김) |
| `supabase.py` | RPC 2개 + 대기열 뷰 읽기(service_role 전용) |

## 자주 쓰는 명령

```bash
cd web && npm test          # web/tests/*.test.* 전부
cd web && npm run typecheck && npm run build
cd pipeline && python -m unittest discover -s tests -v
cd pipeline && python -m biz_data reviews-sync --dry-run    # 해설의 후기와 게시판 글 맞추기(미리보기)
cd pipeline && python -m biz_data tidy-notices --dry-run     # 이미 모인 공고 요약의 원문 기호·공고 문구 다듬기(--push 면 DB 까지)
cd pipeline && python tools/verify_attachments.py --bizinfo PBLN_000000000128155
```
