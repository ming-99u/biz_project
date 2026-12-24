-- ============================================================
-- fix_1224_biz.sql  (2026-12-24 점검 — 데이터 보정, 스키마 변경 없음)
--
-- 실행: 머지·배포 뒤 Supabase 대시보드 → SQL Editor 에서 한 번 실행한다(멱등 — 이미 고쳐졌으면 0행).
--   피클은 DB 를 직접 고치지 않는다 — 운영자가 이 파일을 실행한다.
--   실행 뒤 비즈모아 스냅샷(web/data/programs.json)은 다음 collect.yml / ai-apply 실행에서 DB 기준으로 갱신된다.
-- ============================================================

BEGIN;

-- ── 1) 128414 포스코 연계 비즈니스 밋업 ──────────────────────────────
-- 왜: HWPX 표 칸 머리표(□·○)가 줄로 떨어져 9/175줄(5.1%)이 토막 기준 4%를 넘어
--     attachment_meta.partial=true · '공고문 일부가 토막나 뽑혔습니다' warning 이 붙었다.
--     실제 발췌 12줄은 모두 정상 문장(AI 해설은 hwpx 7,240자 전문 기반).
-- 코드 수정(PR): attachments.looks_fragmented · web looksFragmentedText 기준 0.04 → 0.06
--     (128414 5.1% 해제 · 128438 8.75% 유지)
-- 이 SQL: attachment_meta 에서 partial 과 토막 warning 만 지운다.
UPDATE biz_programs
   SET attachment_meta = (
         SELECT COALESCE(jsonb_agg(
           (elem - 'partial' - 'warnings')
           || CASE WHEN elem ? 'warnings' THEN jsonb_build_object(
                'warnings',
                COALESCE((
                  SELECT jsonb_agg(w)
                    FROM jsonb_array_elements_text(elem -> 'warnings') AS t(w)
                   WHERE w NOT LIKE '%토막%'
                ), '[]'::jsonb)
              ) ELSE '{}'::jsonb END
         ), '[]'::jsonb)
           FROM jsonb_array_elements(attachment_meta) AS elem
       )
 WHERE id = 'bizinfo:PBLN_000000000128414'
   AND attachment_meta @> '[{"partial": true}]'::jsonb;

-- ── 2) 128493 5극3특 성장엔진 — 신청 방법 오타 ──────────────────────
-- 왜: 기업마당 API apply_method 원문이 "온라인 접수(중소기업기수개발사업 종합관리시스템)" —
--     실제는 중소기업기술개발사업(smtech.go.kr). 상세 '신청 방법'·FAQ 에 그대로 노출됐다.
-- 코드 수정(PR): normalize.fix_source_typos · web fixSourceTypos · faq.ts (기수개발 → 기술개발)
UPDATE biz_programs
   SET apply_method = replace(apply_method, '중소기업기수개발사업', '중소기업기술개발사업')
 WHERE id = 'bizinfo:PBLN_000000000128493'
   AND apply_method LIKE '%중소기업기수개발사업%';

-- ── 3) 128426 · 128388 — 한도 가드 과차단 해제(코드만, SQL 불요) ──────────
-- 왜: refine._TOTAL_SCALE 의 `지원규모` 라벨이 128426 의 `○ 지원규모 : 5천만원`·`3천만원`을
--     총사업비로 판정했고, ai_refine.scale_amount_values 의 `%` 가 128388 의 `총사업비의 80%`·
--     `민간부담금 10%`를 규모로 판정해 AI 가 한도·비율을 쓰지 못했다.
-- 코드 수정(PR): 지원규모 → _RECEIVE_LABEL 이동(`지원규모: 총 100억원` 같은 `총` 접두어만 scale 유지),
--     비율(%)은 scale_amount_values·off_limit 에서 제외.
-- 지금 공개된 두 글의 guide.limit_text 는 짧지만 본문·요약·FAQ·guide_text 에는 정확한 금액이 있어
-- 이번 SQL 에서 강제로 고치지 않는다 — 다음 AI 재가공 때 새 규칙으로 반영된다.
-- (참고: 128426 limit_text "예비 1천만~2천만원·회차별 보조금 차등 지원",
--        128388 limit_text "과제당 1.1억원")

-- ── 4) 128490 배포용 HWP 부분 추출 — SQL 불요 ──────────────────────────
-- 저장된 attachment_meta.warnings 에 '부분 추출'·'배포용(보안) HWP' 문구가 이미 있다.
-- 코드 수정(PR): attachments._extract_hwp_fragments partial=True · web partialExtraction 정규식에
--     부분 추출|배포용|암호화 추가 → 화면 '일부 내용만 확인됨' 배지가 뜬다.

COMMIT;

-- 확인용 (실행 뒤 눈으로 볼 때)
-- SELECT id, attachment_meta
--   FROM biz_programs WHERE id = 'bizinfo:PBLN_000000000128414';
-- SELECT id, apply_method
--   FROM biz_programs WHERE id = 'bizinfo:PBLN_000000000128493';
