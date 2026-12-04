## 무엇을 바꿨나

2026-12-04 이용자 검토(엑셀 64건)에서 남긴 **비즈모아 핵심 개선**을 한 PR 로 묶었습니다.

### 1. 금리 비교표 — 비어 있던 한도·기간 36칸 중 33칸을 실제 공고문 값으로
- 출처: 「2026년 소상공인 정책자금 융자사업」 **중소벤처기업부 공고 제2026–616호**(2026-10-30, 6차 변경) 8쪽·17쪽 표
- `web/lib/fund-terms.ts` 신설 — 상품 18개의 한도·기간·상환방식·특수자금 표시를 한 곳에 (공고문 그대로)
- `web/lib/funds.ts` — 위 값을 상품에 입혀 `FUNDS` 구성. **DB(`biz_calc_rules`)의 옛 행이 "공고 확인"으로 덮어써도 표가 다시 비지 않게** `fundsWithRules` 가 빈칸·"공고 확인" 덮어쓰기를 무시
- `web/data/calc-rules.json` — 같은 값으로 맞춤(파이프라인 `rules` 시드와 일치)
- 결과: 18개 상품 모두 한도·기간 표시. 일반경영안정 연 7,000만원·5년(거치 2년), 혁신성장 혁신형 운전 2억·시설 10억 등

### 2. 특수자금 분리 — 재해·호우피해·장애인·홈플러스피해는 1면에서 빼고 탭으로
- `FundExplorer` 에 **일반 자금 13 / 특수자금 5 / 전체** 탭. 첫 화면은 일반 자금
- 홈 `금리가 낮은 상품` 도 일반 자금만 (1.4~2.0% 특수자금이 1면을 차지하지 않게) + `특수자금 따로 보기` 링크

### 3. 좁은 화면 카드형 비교표
- `md` 미만에서는 표 대신 카드 — 상품명·적용금리(우대 반영)·한도·기간·상환 계산 링크가 스크롤 없이 보임

### 4. 상품별 페이지 18개 신설 `/funds/[slug]`
- 대상·금리(기준/가산/적용/우대)·한도·기간·신청 절차(직접/대리)·FAQ·같은 자금군 비교 + **금리가 채워진 상환 계산기 링크**
- `sitemap.xml` 에 18개 추가, 목록의 상품명이 이 페이지로 연결

### 5. 소상공인 무관 공고 선별 (수집 + 목록)
- `pipeline/src/biz_data/selection.py` 신설 — 유기질비료·청년어촌·수산·유기농업자재·스마트팜·AI데이터센터 등은 **소상공인 낱말이 없을 때만** 제외(애매하면 남김). `collect` 가 첨부·가공 전에 거르고 `--include-out-of-scope` 로 끌 수 있음
- 이미 DB에 쌓인 공고도 `lib/program-filter.ts` 의 같은 기준(`isOffTopic`)으로 목록·허브·사이트맵·추천에서 제외. 스냅샷 118건 → 89건(29건 제외)

### 6. 본문 정제
- 글꼴 깨짐(`없ß¶ 으며`) 제거 — `web/lib/text.ts`, `getPrograms` 에서 요약·대상·한도·해설에 적용
- 요약 카드의 `공고 확인` 이 본문 금액을 가리던 문제(`filled()`) 수정

### 7. 2027년 대비 허브 — 해마다 자동으로 열리고 닫힘
- `web/lib/year-hub.ts` — 11~12월·1~2월에만 열리고 대상 연도를 스스로 계산 (2026-12 이면 2027)
- `/prepare/[year]` 신설 — **확정 / 발표 예정** 구분 표, 준비 서류, FAQ. 푸터·금리표에 11~2월에만 링크

### 8. 신뢰 박스 (상세 하단)
- `TrustBox` — 정보 제공 기관·최종 확인일·민간 서비스 고지·오류 신고. 공고 상세·자금 상세·비교 글에 고정 배치

### 9. 모아 시리즈 연결
- 푸터에 복지모아·비즈모아·교원모아·공공임대모아 4개 링크(현재 사이트 표시)
- 공고 상세 사이드에 문맥 링크(청년·창업 공고 → 복지모아 청년·창업 지원금)

### 10. 메타·공유 미리보기
- 레이아웃의 `meta keywords` 제거(본문과 무관한 고정 목록)
- `/programs`·`/funds`·`/me`·`/compare`·상환/대환 계산기에 자기 `openGraph`·`twitter` 추가 — 공유하면 그 화면 제목·설명이 뜸

### 11. 홈 응답 속도 (TTFB·LCP)
- `next.config.js`: 공개 화면 `Cache-Control: public, max-age=0, s-maxage=86400, stale-while-revalidate=86400`, 개인·운영 경로는 `private, no-store` 유지. `generateBuildId = GITHUB_SHA`, 모든 응답에 `x-build-id`
- `web/worker.ts` (신설): OpenNext Worker 앞에 **Cache API 엣지 캐시**. 공개 화이트리스트 + GET 만, `Set-Cookie` 응답 제외, 캐시 키에 배포 판을 넣어 **재배포 전까지 유지**
- `wrangler.jsonc` `main` → `worker.ts`
- 실측(미국 PDX): `/` TTFB 0.15~0.25s. `cf-cache-status` 가 없어 CDN 이 HTML 을 캐시하지 않던 것을 POP 캐시로 덮음

## 검증
- `tsc --noEmit` · `eslint` · `npm test` 통과 (새 테스트 `tests/fund-data.test.cjs`: 18개 한도·기간 빈칸 0, 특수자금 5개, DB '공고 확인' 이 공고문 값을 덮지 않음)
- 파이프라인 `unittest` 210개 · 새 `test_selection.py` 4개 통과
- `next build` 로 `/funds/[slug]` 18개, `/prepare/2027`·`/prepare/2028` 생성 확인 (webpack 모드)

## 배포 뒤 확인할 것
- `worker.ts` 엣지 캐시는 **로컬에서 wrangler 번들을 돌릴 수 없어** 실제 배포로만 검증됩니다. 배포가 실패하면 이전 배포가 그대로 유지되니, 머지 뒤 `cloudflare-deploy.yml` 결과와 `curl -I https://biz.mmooaa.com/` 의 `x-edge-cache`·`Cache-Control` 을 확인해 주세요. 문제가 있으면 `wrangler.jsonc` 의 `main` 을 `.open-next/worker.js` 로 되돌리면 원상복구됩니다.
- `biz_calc_rules` 의 옛 "공고 확인" 행은 그대로 두어도 화면은 공고문 값으로 나옵니다(강제로 덮지 않음).
