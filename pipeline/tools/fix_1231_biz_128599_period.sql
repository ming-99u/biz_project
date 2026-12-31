-- ============================================================
-- fix_1231_biz_128599_period.sql  (2026-12-31 점검 — 데이터 보정, 스키마 변경 없음 · 멱등)
--
-- 실행: Supabase 대시보드 → SQL Editor 에서 한 번 실행한다(멱등 — 이미 고쳐졌으면 0행).
--   피클은 DB 를 직접 고치지 않는다 — 운영자가 이 파일을 실행한다. DELETE·DROP·TRUNCATE 없음.
--   실행 뒤 스냅샷(web/data/programs.json)은 다음 collect.yml / ai-apply(또는 ai-snapshot) 실행에서 DB 기준으로 갱신된다.
--
-- 왜: 128599 2027년 소상공인 정책자금 융자사업(첫 화면 대표 공고)은 기업마당 API 기간 칸이 비어 들어와
--     `status=unknown` · 배지 "기간 확인" 으로 보인다. 공고문에는 일정이 분명하다:
--       □ 접수 시기
--       ◦ 대리대출 1월 4일, 직접대출 1월 11일 접수 개시
--       * 단, 성장촉진자금은 1월 26일 접수 개시
--     → 가장 이른 접수 개시일 2027-01-04(공고일 2026-12-29 기준)를 apply_start 로 넣고 `접수 예정 D-4` 로 보이게 한다.
--     끝 날짜는 원문에 없다(자금 소진 시까지) — apply_end 는 비워 둔다. 지어내지 않는다.
--     같은 PR 의 `refine._pick_receipt_start` 가 다음 수집부터 이 절을 같은 규칙으로 읽는다.
--     (128603·128607·128611 은 기간이 내역사업별로 갈리거나 `공고기간`·보장기간뿐이라 넣지 않는다.)
--
-- 함께 추가한 SQL(같은 PR fix/1231-biz-128599-period-128589-toc-128601-time):
--   · fix_1231_biz_128601_deadline_time.sql — 128601 마감 시각 18:00 오기 제거
--   · 코드: pipeline/src/biz_data/quality.py `display_lines` 목차 점선(128589) · refine.py `접수 시기` 시작일 파서(128599)
-- ============================================================

BEGIN;

UPDATE public.biz_programs AS p
   SET apply_start = DATE '2027-01-04',
       status = 'upcoming',
       guide = jsonb_set(
                   jsonb_set(COALESCE(p.guide, '{}'::jsonb), '{apply_start}', to_jsonb('2027-01-04'::text)),
                   '{apply_note}', to_jsonb('대리대출 1/4 · 직접대출 1/11 · 성장촉진자금 1/26 접수 개시'::text)
               ),
       extra = jsonb_set(COALESCE(p.extra, '{}'::jsonb), '{period_from}', to_jsonb('attachment'::text))
 WHERE p.id = 'bizinfo:PBLN_000000000128599'
   AND p.apply_start IS NULL
   AND p.status = 'unknown';   -- 멱등: 이미 시작일이 들어갔거나 상태가 바뀌었으면 건드리지 않는다

COMMIT;

-- 확인(선택) — 기대: apply_start 2027-01-04 · status upcoming · apply_end null · guide.apply_note 문구.
-- SELECT id, apply_start, apply_end, status, guide->>'apply_start' AS g_start, guide->>'apply_note' AS g_note
--   FROM public.biz_programs WHERE id = 'bizinfo:PBLN_000000000128599';
