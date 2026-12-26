-- ============================================================
-- fix_1226_biz.sql  (2026-12-26 점검 — 데이터 보정, 스키마 변경 없음)
--
-- 실행: 머지·배포 뒤 Supabase 대시보드 → SQL Editor 에서 한 번 실행한다(멱등 — 이미 고쳐졌으면 0행).
--   피클은 DB 를 직접 고치지 않는다 — 운영자가 이 파일을 실행한다.
--   실행 뒤 스냅샷(web/data/programs.json)은 다음 collect.yml / ai-snapshot 실행에서 DB 기준으로 갱신된다.
--
-- ※ 원 공고 ↔ 수정·재공고 연결은 코드(web/lib/amendments.ts)가 제목으로도 자동으로 찾는다.
--   이 SQL 은 그 연결을 DB 에도 남겨 두는 용도다(제목이 바뀌거나 제목 비교가 빗나가도 유지되게).
-- ============================================================

BEGIN;

-- ── 1) 128085 원 공고 ↔ 128526 수정 공고 ─────────────────────────────
-- 왜: 같은 기간(2026-12-07 ~ 2027-01-06) 공고가 두 건 공개됐다.
--     128085 “회당 2억원·자율형 2년 6억원 / 정부 지원 40~70%” (구 공고, 조회 18,781)
--     128526 “과제당 최대 12억원(유형별 상이) / 50~70%·자율형 50%·상생형 40%” — 원문에
--            “<당초 공고(제2026-637호, ’26.11.23) 대비 수정사항>” 명시(128085 = 제2026-637호)
--     128085 상세에 수정 공고 안내가 0건이라 옛 금액을 그대로 인용하는 글이 남았다.
-- 코드 수정(PR): web/lib/amendments.ts — 같은 사업명(baseNoticeName)에 수정·재공고 표시가 있는 공고가 있으면
--     원 공고에 ‘수정 공고 있음’ 배지와 상세 안내 한 줄(최신 공고 링크)을 붙인다.
UPDATE biz_programs
   SET guide = guide || jsonb_build_object('superseded_by', 'bizinfo:PBLN_000000000128526')
 WHERE id = 'bizinfo:PBLN_000000000128085'
   AND COALESCE(guide->>'superseded_by', '') IS DISTINCT FROM 'bizinfo:PBLN_000000000128526';

-- ── 2) 128291 원 공고 ↔ 128490 재공고 ───────────────────────────────
-- 왜: [서울] 노원구 청년가게 2호점 및 16호점 카페 청년창업자 모집 공고(128291, 마감)와
--     같은 사업 재공고(128490, 접수 중)가 함께 공개돼 있다.
UPDATE biz_programs
   SET guide = guide || jsonb_build_object('superseded_by', 'bizinfo:PBLN_000000000128490')
 WHERE id = 'bizinfo:PBLN_000000000128291'
   AND COALESCE(guide->>'superseded_by', '') IS DISTINCT FROM 'bizinfo:PBLN_000000000128490';

-- ── 3) 128085 한도 칸의 옛 금액 — 이번 SQL 에서 지우지 않는다 ───────
--     해설·FAQ 를 다시 쓰려면 AI 재가공이 필요하다(128085 를 changed 대기열로 올리면 새 원문 기준으로 다시 쓴다).
--     그 전까지는 상세 배너와 ‘수정 공고 있음’ 배지가 최신 공고(128526)를 가리킨다.

-- ── 4) 128529 `(비율)` 행 · 128373 발췌 첫 문단 — SQL 불요(코드 수정) ──
--     · ai_refine.table_figures: (비율) 줄 숫자를 48.6억원이 아니라 48.6% 로 기록 — 다음 재가공부터 반영
--     · web excerpt: `|` 가 든 줄에서 파이프 앞 문장부(40자 이상)를 살림 — 배포하면 128373 첫 문단이 바로 보인다

-- 확인용 (실행 뒤 눈으로 볼 때)
SELECT id, guide->>'superseded_by' AS superseded_by, guide->>'limit_text' AS limit_text, status
  FROM biz_programs
 WHERE id IN ('bizinfo:PBLN_000000000128085', 'bizinfo:PBLN_000000000128526',
              'bizinfo:PBLN_000000000128291', 'bizinfo:PBLN_000000000128490')
 ORDER BY id;

COMMIT;
