-- ============================================================
-- fix_1223_biz_128322.sql  (2026-12-23 점검 — 데이터 보정, 스키마 변경 없음)
--
-- 왜 필요한가:
--   `bizinfo:PBLN_000000000128322` (인천 2027년 예비마을기업 모집 공고) 의 카드 기간이
--   `2026-12-21 ~ 2026-12-23` 으로 나온다. 기업마당 신청기간 칸이 `2026.12.21 ~ 2026.12.23` 인데,
--   공고문은 `◯ 공모기간 : 2026. 12. 9.(수) ~ 2026. 12. 23.(수) [14일]` 이고
--   `◯ 접수기간 : 2026. 12. 21.(월)` 은 시작일만 적어 기업마당이 21일을 시작으로 잡았다.
--   12. 9.~12. 23. 이 공모기간이므로 시작일을 12. 9. 로 맞춘다(끝 날짜 12. 23. 은 그대로).
--
-- 코드도 함께 고쳤다(PR): refine.normalize_period → `_wider_announcement_start`
--   접수기간 줄에 날짜가 시작일 하나뿐이고, 끝이 같은 더 넓은 공모기간 줄이 있으면 그 시작일을 쓴다.
--
-- 실행: Supabase SQL Editor 에서 한 번. 여러 번 돌려도 결과는 같다(이미 고쳐졌으면 0행).
--      실행 뒤 비즈모아 스냅샷(web/data/programs.json)은 다음 collect.yml / ai-apply 실행에서 DB 기준으로 갱신된다.
-- ============================================================

BEGIN;

UPDATE biz_programs
   SET apply_start = '2026-12-09',
       guide = jsonb_set(COALESCE(guide, '{}'::jsonb), '{apply_start}', to_jsonb('2026-12-09'::text))
 WHERE id = 'bizinfo:PBLN_000000000128322'
   AND apply_start = '2026-12-21'
   AND apply_end = '2026-12-23';

COMMIT;

-- 확인용 (실행 뒤 눈으로 볼 때)
-- SELECT id, apply_start, apply_end, guide->>'apply_start' AS guide_apply_start
--   FROM biz_programs WHERE id = 'bizinfo:PBLN_000000000128322';
