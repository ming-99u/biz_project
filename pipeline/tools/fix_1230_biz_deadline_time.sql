-- ============================================================
-- fix_1230_biz_deadline_time.sql  (2026-12-30 점검 — 데이터 보정, 스키마 변경 없음 · 멱등)
--
-- 실행: 머지·배포 뒤 Supabase 대시보드 → SQL Editor 에서 한 번 실행한다(멱등 — 이미 고쳐졌으면 0행).
--   피클은 DB 를 직접 고치지 않는다 — 운영자가 이 파일을 실행한다. DELETE·DROP·TRUNCATE 없음.
--   실행 뒤 스냅샷(web/data/programs.json)은 다음 collect.yml / ai-snapshot 실행에서 DB 기준으로 갱신된다.
--
-- 함께 고친 코드(같은 PR fix/1230-biz-search-space-pageSize-deadline):
--   · pipeline/src/biz_data/ai_refine.py — `_tidy_guide`: 해설·서류 칸이 마감일과 함께 적은 시각을
--     `deadline_time` 으로 옮기고, 서류 칸의 `신청·접수:`·`공고 확인:`·`문의:` 줄을 `apply_points` 로
--     빼고, `12:00 마감 · 12:00 마감` 같은 중복 조각을 하나로 합친다.
-- ============================================================

BEGIN;

-- ── 1) 마감 시각(deadline_time) 누락 6건 — 신규 17건 중 ────────────────────────
-- 왜: 해설 카드에는 시각이 있는데(`2027년 1월 15일 17시까지`) 기간 칸에 시각이 안 붙었다.
--     공고문 원문 근거(각 건의 `신청·접수기간` 줄):
--       · 128582 수출성장패키지   `(신청·접수기간) ’26. 12. 30(수) ~ ‘27. 1. 15(금) 17시까지`
--       · 128583 글로벌 강소기업  `신청·접수기간 : ’26. 12. 30(수) ~ ’27. 1. 15(금) 17시까지`
--       · 128581 K-수출스타 500   `모집기간: ’26. 12. 28.(월) ~ ’27. 1. 15.(금) 18:00`
--       · 128571 부천 SXSW       `모집기간: 2026. 12. 28.(월) ~ 2027.01. 04.(월) 17시까지`
--       · 128579 전북 농식품     `접수 마감일 18:00까지 이메일 접수분에 한함` (모집기간 2027. 1. 21.)
--       · 128570 강원 그린바이오 `신청기간 : 2026. 12. 28.(월) ~ 1. 20.(수) 18:00까지`
--     guide·extra 양쪽에 넣는다 — 목록·API 는 guide 없이 extra.deadline_time 을 읽는다.
UPDATE public.biz_programs AS p
   SET guide = jsonb_set(COALESCE(p.guide, '{}'::jsonb), '{deadline_time}', to_jsonb(v.clock)),
       extra = jsonb_set(COALESCE(p.extra, '{}'::jsonb), '{deadline_time}', to_jsonb(v.clock))
  FROM (VALUES
      ('bizinfo:PBLN_000000000128582', '17:00'),
      ('bizinfo:PBLN_000000000128583', '17:00'),
      ('bizinfo:PBLN_000000000128581', '18:00'),
      ('bizinfo:PBLN_000000000128571', '17:00'),
      ('bizinfo:PBLN_000000000128579', '18:00'),
      ('bizinfo:PBLN_000000000128570', '18:00')
  ) AS v(id, clock)
 WHERE p.id = v.id
   AND COALESCE(p.guide->>'deadline_time', '') = '';   -- 이미 시각이 있으면 건드리지 않는다

-- ── 2) 128552 민·군겸용기술개발사업 — `apply_note` 중복 조각 ───────────────────
-- 왜: `12:00 마감 · 12:00 마감` — 공고문의 `전산등록 … 12:00` 과 해설이 적은 시각이 두 번 붙었다.
--     화면은 `회차` 문구일 때만 이 줄을 그려 지금은 노출되지 않지만, 데이터가 틀린 채로 남는다.
UPDATE public.biz_programs
   SET guide = jsonb_set(COALESCE(guide, '{}'::jsonb), '{apply_note}', to_jsonb('12:00 마감'::text))
 WHERE id = 'bizinfo:PBLN_000000000128552'
   AND guide->>'apply_note' = '12:00 마감 · 12:00 마감';

-- ── 3) 128568 2027년 소상공인 지원사업 통합 공고 — 서류 칸에 섞인 신청 안내 줄 ────
-- 왜: 서류 체크리스트 2~4번이 `신청·접수:`·`공고 확인:`·`문의:` 줄이었다(FAQ "필요한 서류" 답도 이 목록).
--     서류 칸은 "무엇을 내야 하나"만 담는다 — 뺀 줄은 guide.apply_points 에 남긴다(코드와 같은 자리).
--     뺄 줄만 있거나 남길 서류가 없으면 건드리지 않는다(빈 서류 칸은 공개 검사에서 반려된다).
WITH src AS (
  SELECT p.id, t.item, t.ord
    FROM public.biz_programs AS p
   CROSS JOIN LATERAL jsonb_array_elements(COALESCE(p.documents, '[]'::jsonb)) WITH ORDINALITY AS t(item, ord)
   WHERE p.id = 'bizinfo:PBLN_000000000128568'
), parts AS (
  SELECT id,
         COALESCE(jsonb_agg(item ORDER BY ord)
                  FILTER (WHERE (item #>> '{}') !~ '^(신청·접수|공고 확인|문의):'), '[]'::jsonb) AS kept,
         COALESCE(jsonb_agg(item ORDER BY ord)
                  FILTER (WHERE (item #>> '{}') ~ '^(신청·접수|공고 확인|문의):'), '[]'::jsonb) AS moved
    FROM src
   GROUP BY id
)
UPDATE public.biz_programs AS p
   SET documents = parts.kept,
       guide = jsonb_set(
           jsonb_set(COALESCE(p.guide, '{}'::jsonb), '{documents}', parts.kept),
           '{apply_points}', parts.moved
       )
  FROM parts
 WHERE p.id = parts.id
   AND jsonb_array_length(parts.moved) > 0
   AND jsonb_array_length(parts.kept) > 0;

-- 확인용 — 기대: 6건 모두 deadline_time 이 찼고, 128552 apply_note 는 `12:00 마감`,
--          128568 documents 는 1건(`사업별 개별 공고의 제출서류 확인`) + apply_points 3건.
SELECT id,
       apply_end,
       guide->>'deadline_time' AS guide_deadline,
       extra->>'deadline_time' AS extra_deadline,
       guide->>'apply_note'    AS apply_note,
       jsonb_array_length(COALESCE(documents, '[]'::jsonb)) AS documents,
       jsonb_array_length(COALESCE(guide->'apply_points', '[]'::jsonb)) AS apply_points
  FROM public.biz_programs
 WHERE id IN ('bizinfo:PBLN_000000000128582', 'bizinfo:PBLN_000000000128583', 'bizinfo:PBLN_000000000128581',
              'bizinfo:PBLN_000000000128571', 'bizinfo:PBLN_000000000128579', 'bizinfo:PBLN_000000000128570',
              'bizinfo:PBLN_000000000128552', 'bizinfo:PBLN_000000000128568')
 ORDER BY id;

COMMIT;
