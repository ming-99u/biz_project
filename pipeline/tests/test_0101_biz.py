"""2027-01-01 점검 — 비즈모아: 통합 공고 선착순 오표시(128625) · `100분의 N` 비율 · RFP 한도 범위.

* 128625 지역특화 프로젝트 레전드 50+ 통합 공고 — 표 한 줄의 `2027년 1월~ 소진 시까지`(정책자금
  한 사업) 때문에 공고 전체가 `예산 소진 시까지(선착순)`·firstcome 으로 나왔다. 사업별 접수 시기가
  여러 줄로 적힌 통합 공고는 firstcome/always 로 적지 않고 `사업별 상이 — 개별 공고를 확인하세요`.
* `100분의 75` — 환경기술개발사업 등이 쓰는 비율 표기. figures() 가 `75%` 로도 읽게 한다.
* 128404·128466 — 한도 칸이 `과제별 RFP 참조` 로만 나오던 RFP 공고. 공고문에 `총 …원 내/이내/내외`
  로 적힌 과제별 연구개발비 범위를 대체 문구에 함께 적는다.
"""

from __future__ import annotations

import datetime as dt
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import ai_refine, pipeline, quality, refine, source  # noqa: E402

NOTICE_128625 = """[★2027년도_지역특화_프로젝트_레전드50+_지원사업_통합공고.pdf]
중소벤처기업부 공고 제2026-713호
2027년도 지역특화 프로젝트 레전드 50+ 지원사업 통합공고
지역중소기업의 혁신성장 및 경쟁력 제고를 위하여 중소벤처기업부 및 14개 광역자치단체가
함께 추진하는 지역특화 프로젝트 레전드 50+ 지원사업을 다음과 같이 모집 공고하오니
많은 참여 바랍니다.
1. 통합공고 개요
<2027년 지역특화 프로젝트 레전드 50+ 지원사업 현황>
⑥ 중소기업 정책자금(융자) 비전용 자금별 융자조건 적용 ‘26.12월 1월~ 소진시까지 13p
① 중소기업 혁신바우처 지원사업
ㆍ(접수기간) 2027년 1월 중
② 수출지원기반활용사업
ㆍ(접수기간) 2027년 4~5월 중(예정)
③ 주력산업 기업지원
ㆍ(접수기간) 2027년 3월 예정
④ 스마트공장 구축지원사업
ㆍ(접수기간) ‘26.12.7. ~ ‘27.1.6
⑤ 중소기업 연구인력지원
ㆍ(접수기간) 2027년 3월 예정
⑥ 중소기업 정책자금
ㆍ(접수기간) 2027년 1월~ 소진 시까지
⑦ 창업중심대학 지원사업
ㆍ(접수기간) 2027년 1~2월 중
⑧ 기술보증기금
ㆍ(접수기간) 연중 상시
사업마다 접수처와 일정이 달라 개별 공고문을 확인해야 합니다.
"""


def _program(text: str, **overrides) -> dict:
    program = {
        "id": "bizinfo:PBLN_000000000128625",
        "name": "2027년 지역특화 프로젝트 레전드 50+ 지원사업 통합 공고",
        "summary": "지역특화 프로젝트 레전드 50+ 지원사업을 공고합니다.",
        "apply_start": None,
        "apply_end": None,
        "attachment_text": text,
        "updated_at": "2026-12-31T14:12:57+00:00",
        "extra": {"registered_at": "2026-12-31 09:00:00"},
    }
    program.update(overrides)
    return program


class UmbrellaNoticeTest(unittest.TestCase):
    """통합 공고는 사업별 접수 시기가 갈리면 선착순(firstcome)으로 적지 않는다 (128625)."""

    def test_umbrella_notice_is_not_firstcome(self):
        guide = refine.build_guide(_program(NOTICE_128625))
        self.assertEqual(guide["apply_status"], "")
        self.assertEqual(guide["apply_note"], refine._UMBRELLA_NOTE)
        self.assertEqual(guide["apply_note"], "사업별 상이 — 개별 공고를 확인하세요")
        self.assertNotIn("선착순", guide["apply_note"])
        status = pipeline.publish_status(
            {"guide": guide, "apply_start": guide["apply_start"], "apply_end": guide["apply_end"]},
            today=dt.date(2027, 1, 1),
        )
        self.assertEqual(status, "unknown", "사업별 접수 시기가 달라 한 상태로 적지 않는다")
        self.assertNotIn("status", {k: v for k, v in refine.columns_from_guide(guide).items() if k == "status"})

    def test_plain_firstcome_notice_is_unchanged(self):
        notice = (
            "[공고문.hwp]\n"
            "○ 접수 방법 : 이메일 접수(선착순 모집이라 예산이 소진되면 조기 마감될 수 있음)\n"
        )
        guide = refine.build_guide(_program(notice, id="bizinfo:PBLN_128000", name="2026년 소상공인 지원사업 공고"))
        self.assertEqual(guide["apply_status"], "firstcome")
        self.assertEqual(guide["apply_note"], "예산 소진 시까지(선착순)")

    def test_umbrella_without_multiple_schedules_keeps_old_rule(self):
        # 제목에 통합 공고가 있어도 사업별 접수 시기 줄이 하나뿐이면 예전 규칙 그대로
        notice = "[공고문.hwp]\n○ 신청기간 : 2027년 1월~ 소진 시까지\n○ 선착순 접수\n"
        program = _program(notice)
        self.assertFalse(refine._umbrella_notice(program, notice))
        guide = refine.build_guide(program)
        self.assertEqual(guide["apply_status"], "always")
        self.assertNotEqual(guide["apply_note"], refine._UMBRELLA_NOTE)

    def test_umbrella_keeps_apply_start_note(self):
        # 128599 처럼 시작일만 있는 공고는 통합 공고가 아니므로 그대로 둔다
        notice = (
            "[공고문.pdf]\n"
            "□ 접수 시기\n"
            " ◦ 대리대출 1월 4일, 직접대출 1월 11일 접수 개시\n"
            " * 단, 성장촉진자금은 1월 26일 접수 개시\n"
        )
        guide = refine.build_guide(
            _program(
                notice,
                id="bizinfo:PBLN_000000000128599",
                name="2027년 중소벤처기업부 소상공인 정책자금 융자사업 공고",
                updated_at="2026-12-30T14:59:04+00:00",
            )
        )
        self.assertEqual(guide["apply_start"], "2027-01-04")
        self.assertEqual(guide["apply_note"], "대리대출 1/4 · 직접대출 1/11 · 성장촉진자금 1/26 접수 개시")


class KoreanRatioFigureTest(unittest.TestCase):
    """`100분의 75` 를 75% 와 같은 비율로 읽는다."""

    def test_figures_reads_korean_ratio(self):
        figures = ai_refine.figures("중소기업 연구개발비의 100분의 75 이하, 대기업 100분의 50 이하")
        self.assertIn("75%", figures)
        self.assertIn("50%", figures)

    def test_figures_reads_decimal_korean_ratio(self):
        self.assertIn("12.5%", ai_refine.figures("100분의 12.5 이상"))

    def _build(self, notice: str, *, guide_text: str) -> tuple[dict, list[str]]:
        program_id = "bizinfo:PBLN_RATIO"
        row = {
            "id": program_id,
            "source": "bizinfo",
            "source_id": "RATIO",
            "status": "pending",
            "name": "2027년 환경기술개발사업 신규과제 추진계획 공고",
            "summary": "환경기술개발사업 신규과제 공고입니다.",
            "apply_start": "2026-12-18",
            "apply_end": "2027-02-26",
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
                "headline": "환경기술개발사업 신규과제 모집",
                "guide_text": guide_text,
                "targets": ["중소·중견기업"],
                "documents": ["사업 신청서"],
            },
        }
        return ai_refine.build_guide(item, row)

    def test_ai_can_write_75_percent_when_source_says_100분의_75(self):
        notice = (
            "[공고문.hwp]\n"
            "지원 비율: 중소기업 연구개발비의 100분의 75 이하, 중견기업 100분의 70 이하\n"
            "○ 신청기간 : 2026. 12. 18. ~ 2027. 2. 26.\n"
        )
        guide, problems = self._build(notice, guide_text="중소기업은 연구개발비의 75% 이하를 지원받아요.")
        self.assertEqual(problems, [])
        self.assertIn("75%", guide["guide_text"])

    def test_unverified_percent_is_still_rejected(self):
        notice = (
            "[공고문.hwp]\n"
            "지원 비율: 중소기업 연구개발비의 100분의 75 이하\n"
            "○ 신청기간 : 2026. 12. 18. ~ 2027. 2. 26.\n"
        )
        _, problems = self._build(notice, guide_text="중소기업은 연구개발비의 80% 이하를 지원받아요.")
        self.assertTrue(any("확인되지 않는 숫자" in problem for problem in problems))


class RfpLimitRangeTest(unittest.TestCase):
    """RFP 공고 한도 대체 문구 — 과제별 연구개발비 범위를 함께 적는다 (128404·128466)."""

    def test_range_from_stage_budgets(self):
        text = (
            "RFP별 상세 지원 내용은 「제안요청서(RFP)」확인 요망\n"
            "□ 지원 기간 및 총연구비(정부지원금+기관부담금)\n"
            "선도물질 24개월 이내 총 8억원 이내\n"
            "후보물질 24개월 이내 총 12억원 내외\n"
            "임상2상 24개월 내외 총 120억원 내외\n"
        )
        self.assertEqual(ai_refine.rfp_limit_text(text), "과제별 상이(연구개발비 8억원~120억원, RFP 확인)")

    def test_total_program_line_is_excluded(self):
        text = (
            "2. 신규과제 공모내용(18개 사업 40개 과제 총 442억원)\n"
            "정부지원 연구개발비\n"
            "총 22억원 내 (‘27년 3억원 내)\n"
            "총 224억원 내 (‘27년 31억원 내)\n"
        )
        self.assertEqual(ai_refine.rfp_limit_text(text), "과제별 상이(연구개발비 22억원~224억원, RFP 확인)")

    def test_without_amounts_keeps_old_fallback(self):
        text = "사업기간 및 예산 : 붙임1. 연구개발계획요구서(RFP) 참조\n과제별 총 연구비는 5억 5,000만원입니다.\n"
        self.assertEqual(ai_refine.rfp_limit_text(text), "과제별 RFP 참조")

    def test_fallback_fits_limit_text_length(self):
        text = "RFP 과제\n연구개발비\n총 5.4억원 내\n총 224억원 내\n"
        out = ai_refine.rfp_limit_text(text)
        self.assertIn("5.4억원~224억원", out)
        self.assertLessEqual(len(out), quality.TEXT_LIMITS["limit_text"])

    def test_build_guide_uses_range_text_when_limit_empty(self):
        notice = (
            "[공고문.hwp]\n"
            "RFP별 상세 지원 내용은 「제안요청서(RFP)」확인 요망\n"
            "총연구개발비(정부지원금+기관부담금)\n"
            "유효물질 총 12억원 이내\n"
            "임상2상 총 120억원 내외\n"
            "○ 신청기간 : 2027. 1. 2. ~ 1. 14.\n"
        )
        program_id = "bizinfo:PBLN_RFP_RANGE"
        row = {
            "id": program_id,
            "source": "bizinfo",
            "source_id": "RFP_RANGE",
            "status": "pending",
            "name": "2027년 1차 국가신약개발사업 신규지원 대상과제 공고",
            "summary": "국가신약개발사업 신규지원 대상과제 공고입니다.",
            "apply_start": "2027-01-02",
            "apply_end": "2027-01-14",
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
                "headline": "국가신약개발사업 신규과제 모집",
                "limit_text": "",
                "targets": ["중소기업"],
                "documents": ["사업 신청서"],
            },
        }
        guide, problems = ai_refine.build_guide(item, row)
        self.assertEqual(problems, [])
        self.assertEqual(guide["limit_text"], "과제별 상이(연구개발비 12억원~120억원, RFP 확인)")


if __name__ == "__main__":
    unittest.main()
