"""2026-12-29 점검 — 비즈모아 수정 6건.

* 스냅샷 선제 A단계: 마감 행 guide_text 제거(−167,636B, 여유 25.69% → 33.14%).
* 기간 파서: `접수일정` 머리글 아래 `1차 (1.11.~1.20.) …` 회차 줄(128547) · `공고일로부터 ~` 시작일(128561).
* 지역: `[서울ㆍ경기ㆍ인천]` 다중 시도 보존(128562).
* RFP 금액: `_TABLE_MONEY_LABEL` 에 연구비 · `(단위: 개, 백만원)` · 금액 없는 RFP 한도 대체 문구.
"""

from __future__ import annotations

import datetime as dt
import json
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import ai_refine, normalize, pipeline, refine, source  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[2]
SNAPSHOT = ROOT / "web" / "data" / "programs.json"


class MultiSidoRegionTest(unittest.TestCase):
    def test_bracket_with_multiple_sidos_is_kept(self):
        title = "[서울ㆍ경기ㆍ인천] 2027년 맞춤형 매력 일자리사업 협약기업 모집 공고"
        self.assertEqual(normalize.region_from_title(title), "서울·경기·인천")
        self.assertEqual(normalize.region_for_notice(title, "서울특별시", []), "서울·경기·인천")

    def test_single_sido_and_plain_titles_unchanged(self):
        self.assertEqual(normalize.region_from_title("[경북] 2027년 중소기업 정부기술개발공모사업 선정지원"), "경북")
        self.assertEqual(normalize.region_from_title("2027년 충청북도 중소기업육성자금 융자 지원계획 공고"), "충북")
        self.assertEqual(normalize.region_from_title("2027년 전국 공통 지원사업"), "전국")


class NoticePeriodTest(unittest.TestCase):
    def test_gonggo_il_from_start(self):
        parsed = refine._parse_period(
            "공고일로부터 ~ 2027.11.30.(사업비 소진 시까지 상시 접수)", notice_date="2026-12-24"
        )
        self.assertEqual(parsed.get("start"), "2026-12-24")
        self.assertEqual(parsed.get("end"), "2027-11-30")
        self.assertEqual(parsed.get("note"), "사업비 소진 시까지 상시 접수")

    def test_build_guide_128561_like(self):
        notice = (
            "[공고문.pdf]\n"
            "(재)경북테크노파크 공고 제2026-612호\n"
            "2026년 12월 \n"
            "3 접수 및 신청방법\n"
            "❍ (신청기간) 공고일로부터 ~ 2027.11.30.(사업비 소진 시까지 상시 접수)\n"
        )
        guide = refine.build_guide(
            {
                "id": "bizinfo:PBLN_000000000128561",
                "name": "[경북] 2027년 중소기업 정부기술개발공모사업 선정지원 참여기업 모집 공고",
                "apply_start": "",
                "apply_end": "2027-11-30",
                "summary": "경북 중소기업 기술개발 공모사업 선정지원 참여기업 모집 공고입니다.",
                "attachment_text": notice,
                "extra": {"registered_at": "2026-12-28 13:39:01"},
            }
        )
        self.assertEqual(guide["apply_start"], "2026-12-28")
        self.assertEqual(guide["apply_end"], "2027-11-30")
        self.assertIn("사업비 소진 시까지 상시 접수", guide.get("apply_note", ""))

    def test_build_guide_128547_round_schedule_under_header(self):
        notice = (
            "[공고문.hwpx]\n"
            "3. 신청 및 접수\n"
            "▸2026년 융자승인 업체부터 적용\n"
            "가. 자금별 접수일정\n"
            "자 금 명 | 지원 규모 | 접수일정\n"
            "1차 (1.11.~1.20.) | 2차 (4.5.~4.9.) | 3차 (6.7.~6.11.) | 4차 (8.9.~소진시)\n"
            "계 | 4,450 | 2,560 | 790 | 950 | 150\n"
        )
        guide = refine.build_guide(
            {
                "id": "bizinfo:PBLN_000000000128547",
                "name": "[충북] 2027년 중소기업육성자금 융자(이차보전) 지원계획 공고",
                "apply_start": "",
                "apply_end": "",
                "summary": "충청북도 중소기업육성자금 융자 지원계획 공고입니다.",
                "attachment_text": notice,
            }
        )
        self.assertEqual(guide["apply_start"], "2027-01-11")
        self.assertEqual(guide["apply_end"], "2027-01-20")
        self.assertEqual(guide["apply_status"], "")
        note = guide.get("apply_note", "")
        self.assertIn("1회차 1.11~1.20", note)
        self.assertIn("4회차 8.9~소진시", note)
        status = pipeline.publish_status(
            {"guide": guide, "apply_start": guide["apply_start"], "apply_end": guide["apply_end"]},
            today=dt.date(2026, 12, 29),
        )
        self.assertEqual(status, "upcoming")


class RfpTableMoneyTest(unittest.TestCase):
    def test_explicit_unit_reads_comma_list(self):
        self.assertEqual(ai_refine._explicit_unit("(단위: 개, 백만원)"), "백만원")
        self.assertEqual(ai_refine._explicit_unit("단위: 억원"), "억원")
        self.assertIsNone(ai_refine._explicit_unit("(단위: 개)"))

    def test_table_unit_reads_research_budget_header(self):
        self.assertEqual(ai_refine._table_unit("연번 | RFP 관리번호 | RFP명 | 총 연구기간 | 총 연구비 (억원)"), "억원")
        self.assertEqual(ai_refine._table_unit("세부사업명 RFP 번호 총 연구기간 과제별 총 연구비 (1차년도 연구비)"), None)

    def test_table_figures_reads_pipe_table_amounts(self):
        text = (
            "연번 | RFP 관리번호 | RFP명 | 총 연구기간 | 당해 연구기간 | 총 연구비 (억원) | 선정 과제수\n"
            "1 | 2027-신약-01 | 첨단신약 타겟발굴 및 검증 지원 | ’27.4.~’29.12. | ’27.4.~’27.12. | 68.75 | 10개 내외\n"
            "2 | 2027-신약-01 | AI 융합 첨단신약 기술개발 | ’27.4.~’29.12. | ’27.4.~’27.12. | 205 | 4개 내외\n"
        )
        figures = ai_refine.table_figures(text)
        self.assertIn("6875000000원", figures)
        self.assertIn("20500000000원", figures)

    def test_table_figures_reads_pipe_less_rows_under_comma_unit(self):
        text = (
            "(단위: 개, 백만원)\n"
            "세부사업명 RFP 번호 공고단위(RFP명) 총 연구기간 과제별 총 연구비 (1차년도 연구비) 선정예정 과제수\n"
            "1-1 세포유래 배양액 원료의 안전성 평가모델 개발 550 (150) 2\n"
        )
        figures = ai_refine.table_figures(text)
        self.assertIn("550000000원", figures, "과제별 총 연구비 550백만원")
        self.assertIn("150000000원", figures, "1차년도 연구비 150백만원")


NOTICE = """[공고문.hwp]
2027년 착수 민군겸용기술개발사업 주관연구개발기관 선정 공고입니다.
사업기간 및 예산 : 붙임1. 연구개발계획요구서(RFP) 참조
과제별 총 연구비는 5억 5,000만원입니다.
신청은 누리집에서 온라인으로 접수하며 문의는 평일 근무 시간에 받습니다.
"""


class RfpLimitFallbackTest(unittest.TestCase):
    def _build(self, notice: str, *, limit_text: str = "") -> dict:
        program_id = "bizinfo:RFP1"
        row = {
            "id": program_id,
            "source": "bizinfo",
            "source_id": "RFP1",
            "status": "pending",
            "name": "2027년 착수 민군겸용기술개발사업 주관연구개발기관 선정 공고",
            "summary": "민군겸용기술개발사업 주관연구개발기관 선정 공고입니다.",
            "content_hash": "h1",
            "attachment_hash": "a1",
            "attachment_text": notice,
            "guide": {"headline": "규칙 초안", "limit_text": "", "quality": {"ok": True, "attachment_chars": 800}},
        }
        receipts = [part["receipt"] for part in source.parts(program_id, notice)]
        item = {
            "id": program_id,
            "content_hash": "h1",
            "receipts": receipts,
            "guide": {
                "headline": "민군겸용기술개발사업 주관연구개발기관 모집",
                "limit_text": limit_text,
                "targets": ["소재·부품 기술개발 기관"],
                "documents": ["사업 신청서"],
            },
        }
        guide, problems = ai_refine.build_guide(item, row)
        self.assertEqual(problems, [])
        return guide

    def test_empty_limit_on_rfp_notice_gets_reference_text(self):
        guide = self._build(NOTICE)
        self.assertEqual(guide["limit_text"], "과제별 RFP 참조")

    def test_ai_limit_text_is_kept_when_present(self):
        guide = self._build(NOTICE, limit_text="과제별 총 연구비 5억 5,000만원")
        self.assertEqual(guide["limit_text"], "과제별 총 연구비 5억 5,000만원")

    def test_non_rfp_notice_is_not_filled(self):
        notice = NOTICE.replace("연구개발계획요구서(RFP) 참조", "공고문 별첨 확인")
        guide = self._build(notice)
        self.assertEqual(guide["limit_text"], "")


def _trim_row(index: int, status: str, *, end: str) -> dict:
    return {
        "id": f"bizinfo:{status}{index}",
        "name": f"공고 {index}",
        "status": status,
        "apply_end": end,
        "summary": "가" * 250,
        "attachments": [{"name": "공고문.hwp", "url": "https://example.test/a.hwp"}],
        "hashtags": ["소상공인", "자금"],
        "attachment_text": "첨부 본문 " * 80,
        "attachment_meta": [{"ok": True, "chars": 400, "method": "hwpx"}],
        "guide": {
            "headline": "해설",
            "guide_text": "나" * 200,
            "limit_text": "5,000만원",
            "attachment_summary": "첨부 요약 " * 30,
            "targets": ["소상공인"],
            "pitfalls": ["예산 소진 시 조기 마감"] * 3,
            "exclusions": ["휴·폐업 기업"],
            "documents": ["사업자등록증명"],
        },
    }


class ClosedGuideTextPreTrimTest(unittest.TestCase):
    def test_closed_guide_text_dropped_even_with_huge_budget(self):
        rows = [_trim_row(i, "closed", end="2026-01-01") for i in range(2)] + [
            _trim_row(i, "open", end="2099-12-31") for i in range(3)
        ]
        before = ai_refine.snapshot_bytes(rows)
        trimmed, note = ai_refine.trim_snapshot(rows, budget=before * 10)
        self.assertIn("마감 글 해설 본문(선제) 2건", note)
        for row in trimmed:
            guide = row["guide"]
            if row["status"] == "closed":
                self.assertNotIn("guide_text", guide, "마감 행 guide_text 선제 제거")
                self.assertTrue(guide.get("headline"), "마감 행 headline 유지")
                self.assertEqual(guide.get("limit_text"), "5,000만원")
                self.assertEqual(row["hashtags"], ["소상공인", "자금"])
            else:
                self.assertTrue(guide.get("guide_text"), "활성 행 guide_text 유지")
                self.assertEqual(guide.get("documents"), ["사업자등록증명"], "활성 행 documents 유지")
        self.assertLess(ai_refine.snapshot_bytes(trimmed), before)
        self.assertEqual(len(trimmed), len(rows))
        self.assertTrue((rows[0]["guide"].get("guide_text")), "입력 목록은 건드리지 않는다")

    @unittest.skipUnless(SNAPSHOT.exists(), "web/data/programs.json 스냅샷이 없다")
    def test_current_snapshot_pre_trim_frees_space(self):
        rows = json.loads(SNAPSHOT.read_text(encoding="utf-8"))
        before = ai_refine.snapshot_bytes(rows)
        trimmed, note = ai_refine.trim_snapshot(rows, budget=before * 10)
        after = ai_refine.snapshot_bytes(trimmed)
        self.assertEqual(len(trimmed), len(rows))
        closed = [r for r in trimmed if ai_refine._trim_priority(r)[0] == 0]
        active = [r for r in trimmed if ai_refine._trim_priority(r)[0] != 0]
        if closed:
            self.assertTrue(all("guide_text" not in (r.get("guide") or {}) for r in closed))
            # 2026-12-30: 저장소 스냅샷은 ai-snapshot 이 **이미 경량화한** 것일 수 있다 — 그때는 뺄 것이 없어
            # 알림에 `마감 글 해설 본문(선제)` 이 안 적힌다(12-29 스냅샷이 그렇다). 뺄 것이 있던 입력일 때만 본다.
            had_closed_text = any(
                "guide_text" in (r.get("guide") or {}) for r in rows if ai_refine._trim_priority(r)[0] == 0
            )
            if had_closed_text:
                self.assertIn("마감 글 해설 본문(선제)", note)
        self.assertTrue(all((r.get("guide") or {}).get("guide_text") for r in active), "활성 guide_text 유지")
        self.assertTrue(all((r.get("guide") or {}).get("headline") for r in trimmed), "전 행 headline 유지")
        self.assertTrue(all("hashtags" in r for r in trimmed), "전 행 hashtags 유지")
        self.assertLessEqual(after, before, "선제 경량화가 스냅샷을 늘리지 않는다")
        self.assertLessEqual(after, ai_refine.SNAPSHOT_BUDGET_BYTES)


if __name__ == "__main__":
    unittest.main()
