-- ============================================================
-- fix_1229_biz_1229.sql  (2026-12-29 점검 — 데이터 보정, 스키마 변경 없음 · 멱등)
--
-- 실행: 머지·배포 뒤 Supabase 대시보드 → SQL Editor 에서 한 번 실행한다(멱등 — 이미 고쳐졌으면 0행).
--   피클은 DB 를 직접 고치지 않는다 — 운영자가 이 파일을 실행한다.
--   실행 뒤 스냅샷(web/data/programs.json)은 다음 collect.yml / ai-snapshot 실행에서 DB 기준으로 갱신된다.
--
-- 함께 고친 코드(같은 PR):
--   · pipeline/src/biz_data/refine.py — `접수일정` 머리글 아래 회차 줄(128547) · `공고일로부터` 시작일(128561)
--   · pipeline/src/biz_data/normalize.py — `[서울ㆍ경기ㆍ인천]` 다중 시도 보존(128562)
--   · pipeline/src/biz_data/ai_refine.py — 연구비 표 단위(`(단위: 개, 백만원)` · `총 연구비 (억원)`) ·
--     금액 없는 RFP 한도 대체 문구 `과제별 RFP 참조`
-- ============================================================

BEGIN;

-- ── 1) 128547 [충북] 2027년 중소기업육성자금 융자(이차보전) 지원계획 공고 ─────
-- 왜: API 기간이 비어 status=firstcome·기간 없음. 공고문 `가. 자금별 접수일정` 표
--     `1차 (1.11.~1.20.) | 2차 (4.5.~4.9.) | 3차 (6.7.~6.11.) | 4차 (8.9.~소진시)`
--     → 오늘(2026-12-29) 이후 첫 회차 2027-01-11 ~ 2027-01-20(접수 예정), 회차 표기는 apply_note 에 남긴다.
UPDATE public.biz_programs
   SET apply_start = '2027-01-11',
       apply_end   = '2027-01-20',
       status      = 'upcoming',
       guide       = COALESCE(guide, '{}'::jsonb) || jsonb_build_object(
           'apply_start', '2027-01-11',
           'apply_end',   '2027-01-20',
           'apply_note',  '1회차 1.11~1.20 · 2회차 4.5~4.9 · 3회차 6.7~6.11 · 4회차 8.9~소진시'
       )
 WHERE id = 'bizinfo:PBLN_000000000128547'
   AND apply_start IS NULL;

-- ── 2) 128561 [경북] 2027년 중소기업 정부기술개발공모사업 선정지원 참여기업 모집 공고 ──
-- 왜: API `applyEnd=2027-11-30` 만 와 카드가 "~ 2027-11-30". 공고문
--     `❍ (신청기간) 공고일로부터 ~ 2027.11.30.(사업비 소진 시까지 상시 접수)` → 시작일은 공고일 2026-12-24.
UPDATE public.biz_programs
   SET apply_start = '2026-12-24',
       guide       = COALESCE(guide, '{}'::jsonb) || jsonb_build_object(
           'apply_start', '2026-12-24',
           'apply_note',  '사업비 소진 시까지 상시 접수'
       )
 WHERE id = 'bizinfo:PBLN_000000000128561'
   AND apply_start IS NULL;

-- ── 3) 128562 [서울ㆍ경기ㆍ인천] 2027년 맞춤형 매력 일자리사업 협약기업 모집 공고 ──
-- 왜: 제목 대괄호의 시도가 여럿인데 region 이 첫 시도 `서울` 만 담아 목록 필터(경기·인천)에서 빠졌다.
UPDATE public.biz_programs
   SET region = '서울·경기·인천'
 WHERE id = 'bizinfo:PBLN_000000000128562'
   AND region = '서울';

-- ── 4) RFP 형 R&D 3건 — 한도 칸(limit_text) 보정 ─────────────────────────
--   · 128542 식약처 출연연구개발사업: 표(단위: 개, 백만원) `과제별 총 연구비 (1차년도 연구비)`
--       → 550 ~ 4,750 백만원 = 5억 5,000만원 ~ 47억 5,000만원 (1차년도 150~1,000 백만원)
--   · 128543 바이오·의료기술개발사업: 표 `총 연구비 (억원)` 20.936 ~ 373.29 → 20.9억~373.3억원
--   · 128552 민·군겸용기술개발사업: 본문 "사업기간 및 예산 : 붙임1. 연구개발계획요구서(RFP) 참조"
--       → 금액이 과제별 RFP 에만 있어 `과제별 RFP 참조`
--   missing 배열의 `지원한도` 도 함께 뺀다(한도 칸이 채워졌으므로).
UPDATE public.biz_programs AS p
   SET limit_text = v.limit_text,
       guide = jsonb_set(
           jsonb_set(COALESCE(p.guide, '{}'::jsonb), '{limit_text}', to_jsonb(v.limit_text)),
           '{missing}', COALESCE(p.guide->'missing', '[]'::jsonb) - '지원한도'
       )
  FROM (VALUES
      ('bizinfo:PBLN_000000000128542', '과제별 총 연구비 5억 5,000만~47억 5,000만원'),
      ('bizinfo:PBLN_000000000128543', '과제별 총 연구비 20.9억~373.3억원'),
      ('bizinfo:PBLN_000000000128552', '과제별 RFP 참조')
  ) AS v(id, limit_text)
 WHERE p.id = v.id
   AND COALESCE(p.limit_text, '') = '';

-- 확인용
SELECT id, region, apply_start, apply_end, status, limit_text,
       guide->>'apply_note' AS apply_note, guide->>'limit_text' AS guide_limit, guide->'missing' AS missing
  FROM public.biz_programs
 WHERE id IN ('bizinfo:PBLN_000000000128547', 'bizinfo:PBLN_000000000128561', 'bizinfo:PBLN_000000000128562',
              'bizinfo:PBLN_000000000128542', 'bizinfo:PBLN_000000000128543', 'bizinfo:PBLN_000000000128552')
 ORDER BY id;

COMMIT;
