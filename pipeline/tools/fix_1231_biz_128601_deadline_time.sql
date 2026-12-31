-- ============================================================
-- fix_1231_biz_128601_deadline_time.sql  (2026-12-31 점검 — 데이터 보정, 스키마 변경 없음 · 멱등)
--
-- 실행: Supabase 대시보드 → SQL Editor 에서 한 번 실행한다(멱등 — 이미 고쳐졌으면 0행).
--   피클은 DB 를 직접 고치지 않는다 — 운영자가 이 파일을 실행한다. DELETE·DROP·TRUNCATE 없음.
--   실행 뒤 스냅샷(web/data/programs.json)은 다음 collect.yml / ai-apply(또는 ai-snapshot) 실행에서 DB 기준으로 갱신된다.
--
-- 왜: 128601 카자흐스탄 CIS AI시티 로드쇼 해설의 마감 시각 18:00 은 원문에 근거가 없다.
--     공고문 원문: `◦ 신청기한 : 2027. 1.22.(금) 限` — 시각 없음(일자만).
--     첫 반영 때 해설 요약에 잘못 적은 `18시까지` 문구에서 `_tidy_guide` 가 시각을 옮겨
--     guide.deadline_time·extra.deadline_time 에 '18:00' 이 남았다.
--     해설 본문(guide_text·attachment_summary)은 09:43 재반영으로 이미 고쳤고(스냅샷 fc10be6), DB 에 남은 시각 칸만 비운다.
--     (우즈베키스탄 128602 는 같은 문구로 처음부터 시각이 비어 있다 — 두 공고를 맞춘다.)
--
-- 함께 추가한 SQL(같은 PR fix/1231-biz-128599-period-128589-toc-128601-time):
--   · fix_1231_biz_128599_period.sql — 128599 소상공인 정책자금 `접수 시기` 시작일(2027-01-04)
--   · 코드: pipeline/src/biz_data/quality.py `display_lines` 목차 점선(128589) · refine.py `접수 시기` 시작일 파서(128599)
-- ============================================================

BEGIN;

UPDATE public.biz_programs AS p
   SET guide = jsonb_set(COALESCE(p.guide, '{}'::jsonb), '{deadline_time}', to_jsonb(''::text)),
       extra = jsonb_set(COALESCE(p.extra, '{}'::jsonb), '{deadline_time}', to_jsonb(''::text))
 WHERE p.id = 'bizinfo:PBLN_000000000128601'
   AND COALESCE(p.guide->>'deadline_time', '') = '18:00';   -- 멱등: 이미 비었거나 다른 값이면 건드리지 않는다

COMMIT;

-- 확인(선택) — 기대: g_dt·e_dt 빈 값, apply_end 2027-01-22.
-- SELECT id, guide->>'deadline_time' AS g_dt, extra->>'deadline_time' AS e_dt, guide->>'apply_end'
--   FROM public.biz_programs WHERE id = 'bizinfo:PBLN_000000000128601';
