-- ============================================================
-- fix_1220_biz_128463.sql  (2026-12-20 점검 — 데이터 보정, 스키마 변경 없음)
--
-- 왜 필요한가:
--   `bizinfo:PBLN_000000000128463` (2027년 벤처나라제품 지정 신청 공고)은 기업마당 API 신청기간이 비어
--   기간 확인(unknown)으로 공개됐다. 첨부 공고문에는 월별 지정심사 일정 표가 있고,
--   1월 지정심사 온라인신청은 `01.04.~ 01.08.`(종료일 18시)이다.
--
-- 고치는 것:
--   · apply_start = 2027-01-04, apply_end = 2027-01-08, status = 'upcoming'
--   · guide JSON 의 apply_start · apply_end · apply_status("")
--
-- 코드도 함께 고쳤다(PR): refine._pick_monthly_schedule 이 `온라인신청 | 01.04.~ 01.08. | …` 같은
--   월별 일정 줄에서 오늘 이후 가장 이른 회차를 신청기간으로 읽는다(연도는 같은 줄·앞 줄의 `2027년`).
--
-- 실행: Supabase SQL Editor 에서 한 번. 여러 번 돌려도 결과는 같다.
-- ============================================================

BEGIN;

UPDATE biz_programs
   SET apply_start = DATE '2027-01-04',
       apply_end = DATE '2027-01-08',
       status = 'upcoming',
       guide = jsonb_set(
                 jsonb_set(
                   jsonb_set(COALESCE(guide, '{}'::jsonb), '{apply_start}', to_jsonb('2027-01-04'::text)),
                   '{apply_end}', to_jsonb('2027-01-08'::text)
                 ),
                 '{apply_status}', to_jsonb(''::text)
               )
 WHERE id = 'bizinfo:PBLN_000000000128463'
   AND (apply_start IS NULL OR apply_end IS NULL);

COMMIT;

-- 확인용 (실행 뒤 눈으로 볼 때)
-- SELECT id, apply_start, apply_end, status FROM biz_programs WHERE id = 'bizinfo:PBLN_000000000128463';
