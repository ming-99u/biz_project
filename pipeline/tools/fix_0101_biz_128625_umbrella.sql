-- ============================================================
-- fix_0101_biz_128625_umbrella.sql  (2027-01-01 점검 — 데이터 보정, 스키마 변경 없음 · 멱등)
--
-- 실행: Supabase 대시보드 → SQL Editor 에서 한 번 실행한다(멱등 — 이미 고쳐졌으면 0행).
--   피클은 DB 를 직접 고치지 않는다 — 운영자가 이 파일을 실행한다. DELETE·DROP·TRUNCATE 없음.
--   실행 뒤 스냅샷(web/data/programs.json)은 다음 collect.yml / ai-apply(또는 ai-snapshot) 실행에서 DB 기준으로 갱신된다.
--
-- 왜: 128625 2027년 지역특화 프로젝트 레전드 50+ 지원사업 통합 공고는 8개 사업을 한 공고문에 담은
--     통합 공고다. 사업별 접수 시기가 다른데(스마트공장 2026-12-07~2027-01-06, 혁신바우처 1월,
--     정책자금 1월~소진 시까지 등) 공고문 표 한 줄의 `2027년 1월~ 소진 시까지` 때문에 규칙 초안이
--     status='firstcome' · guide.apply_note='예산 소진 시까지(선착순)' 로 잡혔고, 카드·상세·FAQ·llms.txt 가
--     모두 "예산 소진 시까지(선착순)" 으로 나갔다(같은 페이지 본문은 "사업마다 접수처와 일정이 달라
--     개별 공고 확인" 이라고 적혀 있어 스스로 모순).
--     → status='unknown'(배지 "기간 확인"), guide.apply_note='사업별 상이 — 개별 공고를 확인하세요'
--     같은 PR 의 code: refine._umbrella_notice / _apply_status / _apply_note 가 다음 수집·AI 가공부터
--     같은 모양의 통합 공고를 firstcome 으로 적지 않는다.
--     web: periodBase 가 apply_note 를 기간 문구로 보여 준다(사업별 상이 안내).
-- ============================================================

BEGIN;

UPDATE public.biz_programs AS p
   SET status = 'unknown',
       guide = jsonb_set(
                 jsonb_set(COALESCE(p.guide, '{}'::jsonb), '{apply_status}', to_jsonb(''::text)),
                 '{apply_note}', to_jsonb('사업별 상이 — 개별 공고를 확인하세요'::text)
               )
 WHERE p.id = 'bizinfo:PBLN_000000000128625'
   AND (p.status = 'firstcome' OR COALESCE(p.guide->>'apply_note', '') = '예산 소진 시까지(선착순)');

COMMIT;

-- 확인(선택) — 기대: status unknown · guide.apply_note '사업별 상이 — 개별 공고를 확인하세요' · guide.apply_status ''
-- SELECT id, status, guide->>'apply_status' AS g_status, guide->>'apply_note' AS g_note
--   FROM public.biz_programs WHERE id = 'bizinfo:PBLN_000000000128625';
