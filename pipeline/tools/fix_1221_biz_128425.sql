-- ============================================================
-- fix_1221_biz_128425.sql  (2026-12-21 점검 — 데이터 보정, 스키마 변경 없음)
--
-- 왜 필요한가:
--   ① `bizinfo:PBLN_000000000128425` (2027년 우수조달공동상표 물품 지정계획 공고)은 기업마당 API 신청기간이
--      `2027-01-04 ~ 2027-09-17` 로 와(3회차 합산) 카드·핵심 요약·FAQ 가 "2027년 1월 4일부터 9월 17일까지"로 읽혔다.
--      공고문은 제1회 2027-01-04~01-22 · 제2회 2027-05-04~05-21 · 제3회 2027-09-01~09-17 이고 회차별로만 접수받는다.
--   ② 128459(17:00) · 128458(14:00) · 128462(16:00) · 128385(13:00) 은 공고문에 마감 시각이 있는데
--      카드·FAQ·캘린더가 날짜만 보여 줬다.
--
-- 고치는 것:
--   · 128425: apply_end = 2027-01-22(1회차), guide JSON 의 apply_end·apply_note·apply_rounds
--   · 4건: guide.deadline_time·apply_note 와 extra.deadline_time
--
-- 코드도 함께 고쳤다(PR): refine.normalize_period 가 120일 초과 + 회차 일정이면 가장 가까운 회차를 대표 기간으로
--   잡고 apply_note 에 전체 회차를, 공고문 끝 날짜 뒤 HH:MM까지가 있으면 deadline_time·apply_note 에 시각을 넣는다.
--   extra.deadline_time 은 pipeline.attach_deadline_time 이 채운다.
--
-- 실행: Supabase SQL Editor 에서 한 번. 여러 번 돌려도 결과는 같다.
-- ============================================================

BEGIN;

-- ① 128425 우수조달공동상표 — 1회차 2027-01-04 ~ 2027-01-22, 회차별 일정은 apply_note
UPDATE biz_programs
   SET apply_end = DATE '2027-01-22',
       guide = jsonb_set(
                 jsonb_set(
                   jsonb_set(COALESCE(guide, '{}'::jsonb), '{apply_end}', to_jsonb('2027-01-22'::text)),
                   '{apply_note}',
                   to_jsonb('1회차 2027-01-04~2027-01-22, 2회차 2027-05-04~2027-05-21, 3회차 2027-09-01~2027-09-17'::text)
                 ),
                 '{apply_rounds}',
                 '[{"round":1,"start":"2027-01-04","end":"2027-01-22"},{"round":2,"start":"2027-05-04","end":"2027-05-21"},{"round":3,"start":"2027-09-01","end":"2027-09-17"}]'::jsonb
               )
 WHERE id = 'bizinfo:PBLN_000000000128425'
   AND apply_end = DATE '2027-09-17';

-- ② 마감 시각이 있는 4건 — guide.deadline_time·apply_note, extra.deadline_time
UPDATE biz_programs
   SET guide = jsonb_set(
                 jsonb_set(
                   COALESCE(guide, '{}'::jsonb),
                   '{deadline_time}',
                   to_jsonb(t.deadline_time)
                 ),
                 '{apply_note}',
                 to_jsonb(COALESCE(NULLIF(guide->>'apply_note', ''), t.deadline_time || ' 마감'))
               ),
       extra = COALESCE(extra, '{}'::jsonb) || jsonb_build_object('deadline_time', t.deadline_time)
  FROM (VALUES
    ('bizinfo:PBLN_000000000128459', '17:00'),
    ('bizinfo:PBLN_000000000128458', '14:00'),
    ('bizinfo:PBLN_000000000128462', '16:00'),
    ('bizinfo:PBLN_000000000128385', '13:00')
  ) AS t(id, deadline_time)
 WHERE biz_programs.id = t.id;

COMMIT;

-- 확인용 (실행 뒤 눈으로 볼 때)
-- SELECT id, apply_start, apply_end, status,
--        guide->>'deadline_time' AS deadline_time, guide->>'apply_note' AS apply_note,
--        extra->>'deadline_time' AS extra_deadline_time
--   FROM biz_programs
--  WHERE id IN ('bizinfo:PBLN_000000000128425', 'bizinfo:PBLN_000000000128459', 'bizinfo:PBLN_000000000128458',
--               'bizinfo:PBLN_000000000128462', 'bizinfo:PBLN_000000000128385');
