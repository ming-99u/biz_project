-- ============================================================
-- fix_0101_biz_rfp_limit.sql  (2027-01-01 점검 — 데이터 보정, 스키마 변경 없음 · 멱등)
--
-- 실행: Supabase 대시보드 → SQL Editor 에서 한 번 실행한다(멱등 — 이미 고쳐졌으면 0행).
--   피클은 DB 를 직접 고치지 않는다 — 운영자가 이 파일을 실행한다. DELETE·DROP·TRUNCATE 없음.
--   실행 뒤 스냅샷(web/data/programs.json)은 다음 collect.yml / ai-apply(또는 ai-snapshot) 실행에서 DB 기준으로 갱신된다.
--
-- 왜: 128404(국가신약개발사업) · 128466(환경기술개발사업) 은 RFP 과제 공고로, 금액이 과제별 표에
--     `총 …원 내/이내/내외` 로 적혀 있는데 한도 칸이 대체 문구 `과제별 RFP 참조` 로만 나갔다.
--     · 128404 — 단계별 총연구비 8억원(선도물질) ~ 120억원(임상2상) 내외
--     · 128466 — 과제별 연구개발비 5.4억원 ~ 224억원 내 (18개 사업 40개 과제, 총 442억원은 전체 규모라 뺌)
--     → 한도 칸을 `과제별 상이(연구개발비 …~…, RFP 확인)` 으로 바꾼다(숫자는 공고문 표에 적힌 그대로).
--     같은 PR 의 code: ai_refine.rfp_limit_text 가 다음 수집·AI 가공부터 같은 규칙으로 쓴다.
-- ============================================================

BEGIN;

UPDATE public.biz_programs AS p
   SET limit_text = CASE p.id
                      WHEN 'bizinfo:PBLN_000000000128404' THEN '과제별 상이(연구개발비 8억원~120억원, RFP 확인)'
                      WHEN 'bizinfo:PBLN_000000000128466' THEN '과제별 상이(연구개발비 5.4억원~224억원, RFP 확인)'
                    END,
       guide = jsonb_set(
                 COALESCE(p.guide, '{}'::jsonb),
                 '{limit_text}',
                 to_jsonb(CASE p.id
                            WHEN 'bizinfo:PBLN_000000000128404' THEN '과제별 상이(연구개발비 8억원~120억원, RFP 확인)'
                            WHEN 'bizinfo:PBLN_000000000128466' THEN '과제별 상이(연구개발비 5.4억원~224억원, RFP 확인)'
                          END::text)
               )
 WHERE p.id IN ('bizinfo:PBLN_000000000128404', 'bizinfo:PBLN_000000000128466')
   AND COALESCE(p.guide->>'limit_text', '') = '과제별 RFP 참조';

COMMIT;

-- 확인(선택) — 기대: 두 행의 limit_text · guide.limit_text 가 `과제별 상이(연구개발비 …, RFP 확인)`.
-- SELECT id, limit_text, guide->>'limit_text' AS g_limit
--   FROM public.biz_programs WHERE id IN ('bizinfo:PBLN_000000000128404', 'bizinfo:PBLN_000000000128466');
