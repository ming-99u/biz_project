-- ============================================================
-- fix_1222_biz_128447.sql  (2026-12-22 점검 — 데이터 보정, 스키마 변경 없음)
--
-- 왜 필요한가:
--   `bizinfo:PBLN_000000000128447` (충북 2027년 마을기업 육성사업 모집 공고)는 공고문 1p의
--   `❍ (지 원 금) 예비미지원, 신규5천만원, 재지정3천만원, 고도화2천만원` 과 표의
--   `예산지원 (50,000천원)` 행에 지원 금액이 있는데도, 글자 사이를 띄운 `지 원 금` 을 라벨로 읽지 못하고
--   `예산지원` 의 `예산` 이 전체 사업 규모 라벨(`_TOTAL_SCALE`)에 먼저 걸려 AI 한도 검증이 이 금액들을
--   `총사업비` 로 오판했다. 그 결과 limit_text 가 빈 채로 공개되어 카드·상세의 '지원 금액' 칸이 비었다.
--
-- 고치는 것:
--   · limit_text = '신규 5천만원·재지정 3천만원·고도화 2천만원'
--   · guide JSON 의 limit_text 를 같은 값으로, guide.missing 에서 '지원한도' 제거
--
-- 코드도 함께 고쳤다(PR): refine._RECEIVE_LABEL 이 `지 원 금`(공백 허용)·`예산지원` 을 받는 돈 라벨로
--   읽어 `scale_amount_values` 가 이 금액들을 규모로 보지 않는다 — 다음 재수집·AI 재가공에서 같은 모양의
--   공고도 자동으로 통과한다.
--
-- 실행: Supabase SQL Editor 에서 한 번. 여러 번 돌려도 결과는 같다.
--      실행 뒤 비즈모아 스냅샷(web/data/programs.json)은 다음 collect.yml / ai-apply 실행에서 DB 기준으로 갱신된다.
-- ============================================================

BEGIN;

UPDATE biz_programs
   SET limit_text = '신규 5천만원·재지정 3천만원·고도화 2천만원',
       guide = jsonb_set(
                 jsonb_set(
                   COALESCE(guide, '{}'::jsonb),
                   '{limit_text}',
                   to_jsonb('신규 5천만원·재지정 3천만원·고도화 2천만원'::text)
                 ),
                 '{missing}',
                 COALESCE(
                   (SELECT jsonb_agg(m.value)
                      FROM jsonb_array_elements_text(COALESCE(guide->'missing', '[]'::jsonb)) AS m(value)
                     WHERE m.value <> '지원한도'),
                   '[]'::jsonb
                 )
               )
 WHERE id = 'bizinfo:PBLN_000000000128447'
   AND COALESCE(BTRIM(limit_text), '') = '';

COMMIT;

-- 확인용 (실행 뒤 눈으로 볼 때)
-- SELECT id, limit_text, guide->>'limit_text' AS guide_limit_text, guide->'missing' AS missing
--   FROM biz_programs WHERE id = 'bizinfo:PBLN_000000000128447';
