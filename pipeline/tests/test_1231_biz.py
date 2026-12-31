"""2026-12-31 점검 — 비즈모아: PDF 목차 점선 발췌(128589) · `접수 시기` 절 시작일(128599).

* 128589 2027년 치매의료기술연구개발사업 1차 — PDF 목차가 점선(`····`) 6줄로 풀려
  `display_lines` 가 그 줄을 발췌로 내보내고 `excerpt_problems` 가 반려했다.
  `toc_line` 처럼 `_TOC_DOTS` 줄도 건너뛴다 — 발췌가 본문 첫 줄부터 시작한다.
* 128599 2027년 소상공인 정책자금 융자사업 — 기업마당 API 기간 칸이 비어 `기간 확인` 배지.
  공고문 `□ 접수 시기` 절의 `대리대출 1월 4일, 직접대출 1월 11일 접수 개시` 줄에서
  가장 이른 시작일(2027-01-04)만 읽고, 끝 날짜는 원문에 없으니 비워 둔다.
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import quality, refine  # noqa: E402

# 128589 라이브 원문(앞부분) — 목차가 점선 10줄로 풀린 PDF
NOTICE_128589 = """[(공고문) 2027년도 치매의료기술연구개발사업 1차 신규과제 공모.pdf]
과학기술정보통신부 공고 제 호2026 1192–
년도 치매의료기술연구개발사업 차 신규과제 공모2027 1
과학기술정보통신부가 추진하는 「치매의료기술연구개발사업」의 신규과제를 
아래와 같이 공모하오니 관심 있는 연구자들의 많은 참여 바랍니다.
목 차
사업개요1. ······································································ 1
지원내용2. ······································································ 2
신청자격 및 신청제한3. ·············································· 3
신청방법 및 제출서류4. ·············································· 8
신청기간 및 신청 시 유의사항5. ···························· 10
선정평가6. ···································································· 13
기타사항7. ···································································· 17
향후일정안8. ( ) ····························································· 25
적용 법령 및 규정9. ·················································· 25
문의처10. ······································································ 26
- 1 -
1사업개요 
사업명□ 치매의료기술연구개발사업
치매 분야 핵심기술의 단절 없는 지속적 육성을 통해 기전규명예측진단예방· ·
치료 전주기에 대한 치매 극복 생태계 조성
"""

# 128599 라이브 원문(점검에서 확인한 부분)
NOTICE_128599 = """[중소벤처기업부_공고_제2026–705호_2027년_소상공인_정책자금_융자사업_공고.pdf]
- 1 -
중소벤처기업부 공고 제2026–705호
소상공인 보호 및 지원에 관한 법률
제9조에 의한 “2027년 중소벤처기업부 소상공인 정책자금 융자사업”을 다음과 같이 공고합니다.
2026년 12월 29일
중소벤처기업부 장관
□ 접수 시기
 ◦ 대리대출 1월 4일, 직접대출 1월 11일 접수 개시
 * 단, 성장촉진자금은 1월 26일 접수 개시
 ◦ 소상공인이차보전은 취급 금융기관 선정 후 접수 시기 별도
안내 예정(3월 중)
□ 접수처
 ◦ (온라인) 소상공인정책자금 누리집(ols.semas.or.kr)에서접수
"""


def _program(text: str, **overrides) -> dict:
    program = {
        "id": "bizinfo:PBLN_000000000128599",
        "name": "2027년 중소벤처기업부 소상공인 정책자금 융자사업 공고",
        "summary": "소상공인 정책자금 융자계획을 공고합니다.",
        "apply_start": None,
        "apply_end": None,
        "attachment_text": text,
        "updated_at": "2026-12-30T14:59:04+00:00",
        "extra": {"registered_at": "2026-12-30 10:54:44"},
    }
    program.update(overrides)
    return program


class TocDots128589Test(unittest.TestCase):
    """목차 점선 줄은 발췌에서 빠지고, 발췌 검사도 통과한다 (128589 반려 원인)."""

    def test_display_lines_skips_toc_dots(self):
        lines = quality.display_lines(NOTICE_128589, 12)
        self.assertTrue(lines)
        for line in lines:
            self.assertNotRegex(line, r"[·ㆍ]{3,}", f"목차 점선 줄이 발췌에 남았다: {line}")
        self.assertIn("과학기술정보통신부가 추진하는 「치매의료기술연구개발사업」의 신규과제를", lines)

    def test_excerpt_problems_pass_after_dots_skipped(self):
        self.assertEqual(quality.excerpt_problems(NOTICE_128589), [])

    def test_single_middle_dots_are_kept(self):
        # 줄 안의 낱개 가운뎃점(· ·)은 목차 점선이 아니다 — 본문이라 살린다
        line = "치매 분야 핵심기술의 단절 없는 지속적 육성을 통해 기전규명예측진단예방· ·"
        self.assertIn(line, quality.display_lines(NOTICE_128589, 20))

    def test_toc_dots_line_is_skipped_anywhere(self):
        # 본문 어디에 있든 점선 목차 같은 줄은 발췌로 나가지 않는다
        line = "가" * 20 + "····" + "나" * 10
        self.assertNotIn(line, quality.display_lines(line))
        self.assertEqual(quality.display_lines(line), [])


class ReceiptStart128599Test(unittest.TestCase):
    """`□ 접수 시기` 절에서 가장 이른 접수 개시일만 읽는다 (128599)."""

    def test_pick_receipt_start_reads_earliest_date(self):
        lines = refine._lines(NOTICE_128599)
        evidence: list[str] = []
        period = refine._pick_receipt_start(lines, evidence, _program(NOTICE_128599))
        self.assertEqual(period["start"], "2027-01-04")
        self.assertNotIn("end", period, "원문에 끝 날짜가 없으니 지어내지 않는다")
        self.assertEqual(period["note"], "대리대출 1/4 · 직접대출 1/11 · 성장촉진자금 1/26 접수 개시")
        self.assertIn("대리대출 1월 4일", evidence[0])

    def test_build_guide_fills_start_only(self):
        guide = refine.build_guide(_program(NOTICE_128599))
        self.assertEqual(guide["apply_start"], "2027-01-04")
        self.assertEqual(guide["apply_end"], "")
        self.assertEqual(guide["apply_status"], "", "시작 전 공고는 always·firstcome 이 아니다 — 화면이 접수 예정으로 센다")
        self.assertEqual(guide["apply_note"], "대리대출 1/4 · 직접대출 1/11 · 성장촉진자금 1/26 접수 개시")

    def test_year_rolls_over_when_month_day_is_before_notice(self):
        text = NOTICE_128599.replace("2026년 12월 29일", "2027년 1월 2일")
        guide = refine.build_guide(_program(text, updated_at="2027-01-02T00:00:00+00:00"))
        self.assertEqual(guide["apply_start"], "2027-01-04")

    def test_announcement_period_only_is_not_read(self):
        # 128607 처럼 `공고기간` 만 적힌 공고 — 신청기간으로 지어내지 않는다
        text = """[2027년 중소기업 기술거래 기반조성사업 시행계획 공고.pdf]
2026년 12월 24일
□ 공고기간 : 2026. 12. 23(수) ～ 2027. 1. 22(금) (30일간)
□ 지원내용
 2027년 중소기업 기술거래 기반조성사업 시행계획을 공고합니다.
"""
        guide = refine.build_guide(_program(text, id="bizinfo:PBLN_000000000128607"))
        self.assertEqual(guide["apply_start"], "")
        self.assertEqual(guide["apply_end"], "")


if __name__ == "__main__":
    unittest.main()
