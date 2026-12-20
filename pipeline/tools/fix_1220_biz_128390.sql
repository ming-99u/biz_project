-- ============================================================
-- fix_1220_biz_128390.sql  (2026-12-20 점검 — 데이터 보정, 스키마 변경 없음)
--
-- 왜 필요한가:
--   `bizinfo:PBLN_000000000128390` (2027년 한국식품산업클러스터진흥원 기업지원시설·장비 활용 지원사업 공고)이
--   기업마당 API 신청기간 `2027-01-04 ~ 2027-01-04` 로 들어와, 카드·상세 핵심 요약·FAQ·캘린더 저장이
--   "2027년 1월 4일부터 1월 4일까지" · `접수 예정 D-15` 로 보였다.
--   공고문(`□ 접수기간: 2027. 1. 4.(월) ∼ 지원금 소진시까지`)과 해설은 "지원금 소진 시까지"다.
--
-- 고치는 것:
--   · apply_end = NULL, status = 'firstcome' (시작일 2027-01-04 는 그대로 둔다)
--   · guide JSON 의 apply_end("") · apply_status("firstcome") · apply_note("예산 소진 시까지(선착순)")
--
-- 코드도 함께 고쳤다(PR): refine.normalize_period 가 apply_start == apply_end + 본문·해설 "소진 시까지" 를
--   firstcome 으로 보정하고 종료일을 비운다(규칙 가공·AI 가공 양쪽). 앞으로 같은 모양의 공고는 자동 보정된다.
--   DB 컬럼의 apply_end 를 지우려면 pipeline/sql/009_biz_apply_period_firstcome.sql 도 함께 실행한다.
--
-- 실행: Supabase SQL Editor 에서 한 번. 여러 번 돌려도 결과는 같다.
--      실행 뒤 비즈모아 스냅샷(web/data/programs.json)은 다음 collect.yml / ai-apply 실행에서 DB 기준으로 갱신된다.
-- ============================================================

BEGIN;

UPDATE biz_programs
   SET apply_end = NULL,
       status = 'firstcome',
       guide = jsonb_set(
                 jsonb_set(
                   jsonb_set(COALESCE(guide, '{}'::jsonb), '{apply_end}', to_jsonb(''::text)),
                   '{apply_status}', to_jsonb('firstcome'::text)
                 ),
                 '{apply_note}', to_jsonb('예산 소진 시까지(선착순)'::text)
               )
 WHERE id = 'bizinfo:PBLN_000000000128390'
   AND apply_start = DATE '2027-01-04'
   AND apply_end = DATE '2027-01-04';

COMMIT;

-- 확인용 (실행 뒤 눈으로 볼 때)
-- SELECT id, apply_start, apply_end, status,
--        guide->>'apply_status' AS apply_status, guide->>'apply_note' AS apply_note
--   FROM biz_programs WHERE id = 'bizinfo:PBLN_000000000128390';
