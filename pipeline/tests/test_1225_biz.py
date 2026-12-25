"""2026-12-25 점검 — 비즈모아: PDF 뒤섞인 줄·목차 한 줄·단위 선언 뒤 표 숫자·미래 시작일 상태.

* 128504 K-뷰티 상담회 PDF — 뒤섞인 발췌 4줄이 그대로 나갔다. 빠진 패턴(번호 빠진 `제 조`,
  빈 인용 `「 」`, 낱말 안에 낀 숫자 `중소기업2「`, 끝 불릿 `(KBIZ)❍`, `상담회2026 · K-`, 줄 중간 ❍)과
  문서 전체에 뒤섞임이 퍼진 경우(15% 이상)를 거른다.
* 128470 스케일업 — 점 없는 목차 한 줄(`< 목 차 > 1. 사업개요 1-1. …`)을 발췌에서 뺀다.
* 128497 표준특허 — `(금액 단위: 백만원)` 아래 파이프 없는 표 숫자(77·56·35·42)를 금액으로 읽는다.
* 128512 정책자금 융자계획 — 미래 시작일(2027-01-04) + 상시 문구를 `always` 가 아니라 upcoming 으로 둔다.
"""

from __future__ import annotations

import datetime as dt
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import ai_refine, quality, refine  # noqa: E402

# 128504 라이브 발췌 4줄 (실측)
SCRAMBLED_128504 = [
    "베트남 호치민 하노이 뷰티 상담회2026 · K-",
    "관리기관 중소기업중앙회 : (KBIZ)❍",
    "지원대상 ❍ : 중소기업기본법 제 조에 따른 전국 중소기업2「 」",
    "모집규모 ❍ : 개사 정도 10 예산 범위 내 지원*",
]

CLEAN_LINES = [
    "지원 서비스를 자유롭게 선택하여 이용함으로써 수출시장 다변화",
    "이 사업은 수출기업의 통상 애로 해소를 지원합니다.",
    "대응바우처 차 참여기업 모집 계획을 다음과 같이 공고합니다",
    "□ 제조업분야 중소기업의 도전적 기술사업화를 통한 사업 다각화 촉진",
]

TOC_128470 = (
    "< 목 차 > 1. 사업개요 1-1. 사업목적 1-2. 지원대상분야 1-3. 사업비 지원 규모 및 기간 "
    "2. 사업추진체계 3. 과제 연구개발비 지원기준 및 기술료 징수기준 4. 지원내용 5. 단계별 수행결과물 "
    "6. 신청방법 및 평가기준 7. 근거법령 및 준용규정 8. 추진일정 9. 유의사항 10. 문의처 [별첨1] 청년인력 고용 지원제도 세부 안내자료"
)

UNIT_TABLE_128497 = """(금액 단위: 백만원)
과제유형 모집 과제수 지원 기간 (개월) 정부 지원금* 지원기관 부담금**
현금 현물***
단년
지원
① 인큐베이팅 00개
9개월
77 11 22
② R&D 00개 56 8 16
③ 표준화 0개 35 5 10
⑤ 차세대 이동통신
전주기 지원 1년차***** 35 5 10
 2년차~ - 11개월 42 6 12
"""


class Scrambled128504Test(unittest.TestCase):
    def test_scrambled_lines_are_detected(self):
        for line in SCRAMBLED_128504:
            self.assertTrue(quality.scrambled_line(line), line)
        for line in CLEAN_LINES:
            self.assertFalse(quality.scrambled_line(line), line)

    def test_display_lines_skips_the_four_lines(self):
        text = "\n".join(["공고문 첫 줄은 정상적인 안내 문장으로 채워져 있습니다."] + SCRAMBLED_128504 + CLEAN_LINES)
        lines = quality.display_lines(text, 10)
        for bad in SCRAMBLED_128504:
            self.assertNotIn(bad, lines)
        self.assertIn(CLEAN_LINES[0], lines)

    def test_scrambled_document_hides_whole_excerpt(self):
        # 128504 처럼 뒤섞임이 문서 전체에 퍼졌을 때 — 걸러 낸 나머지 줄도 읽을 수 없다
        mixed = CLEAN_LINES + SCRAMBLED_128504 * 3
        self.assertTrue(quality.scrambled_document("\n".join(mixed)))
        self.assertEqual(quality.display_lines("\n".join(mixed)), [])
        self.assertEqual(quality.excerpt_problems("\n".join(mixed)), [])
        # 정상 공고문은 그대로 보여 준다
        self.assertFalse(quality.scrambled_document("\n".join(CLEAN_LINES * 4)))
        self.assertTrue(quality.display_lines("\n".join(CLEAN_LINES * 4)))


class TocLine128470Test(unittest.TestCase):
    def test_toc_line_is_dropped(self):
        self.assertTrue(quality.toc_line(TOC_128470))
        text = "2027년 스케일업 기술사업화 프로그램 사업 2단계(R&D지원) 선정 공고\n" + TOC_128470 + "\n" + "\n".join(CLEAN_LINES)
        lines = quality.display_lines(text, 10)
        self.assertNotIn(TOC_128470, lines)
        self.assertIn(CLEAN_LINES[0], lines)

    def test_body_numbered_lines_are_not_toc(self):
        self.assertFalse(quality.toc_line("1. 사업개요"))
        self.assertFalse(quality.toc_line("1-1. 사업목적"))
        self.assertFalse(quality.toc_line("□ 1. 사업개요 2. 사업추진체계"))
        # 목차 표제만 있는 줄 다음의 목차 항목 줄도 거른다
        text = "목 차\n1. 사업개요\n1-1. 사업목적\n" + "\n".join(CLEAN_LINES)
        lines = quality.display_lines(text, 10)
        self.assertNotIn("1. 사업개요", lines)
        self.assertIn(CLEAN_LINES[0], lines)


class UnitTable128497Test(unittest.TestCase):
    def test_unit_declared_rows_are_read(self):
        found = ai_refine.table_figures(UNIT_TABLE_128497)
        for value, shown in (("77000000원", "77"), ("56000000원", "56"), ("35000000원", "35"), ("42000000원", "42")):
            self.assertEqual(found.get(value), shown, value)
        # 개월·개수·년차 숫자는 금액이 아니다 ("9개월"·"00개"·"1년차")
        self.assertNotIn("9000000원", found)
        self.assertNotIn("1000000원", found)
        # "00개"는 0원이 되지 않는다
        self.assertNotIn("0원", found)

    def test_pipe_table_still_works(self):
        found = ai_refine.table_figures("(단위: 만원)\n구분 | 지원금액 | 비고\nA | 5,000 | 10,000")
        self.assertEqual(found, {"50000000원": "5,000", "100000000원": "10,000"})
        self.assertEqual(ai_refine.table_figures("구분 | 값 | 비고\nA | 5,000 | 10,000"), {})


class FutureStartStatus128512Test(unittest.TestCase):
    TODAY = dt.date(2026, 12, 25)

    def test_future_start_is_not_always(self):
        program = {"apply_start": "2027-01-04", "apply_end": "", "summary": ""}
        period = {"start": "2027-01-04", "always": True, "note": "예산 소진 시까지"}
        self.assertEqual(refine._apply_status(program, period, "예산 소진 시까지", today=self.TODAY), "")
        # 시작일이 지났으면 예전처럼 always
        past = {"apply_start": "2026-10-21", "apply_end": "", "summary": ""}
        self.assertEqual(refine._apply_status(past, {"start": "2026-10-21", "always": True}, "", today=self.TODAY), "always")
        # 시작일이 오늘이면 이미 접수 중 — always
        today_start = {"apply_start": "2026-12-25", "apply_end": "", "summary": ""}
        self.assertEqual(refine._apply_status(today_start, {"start": "2026-12-25", "always": True}, "", today=self.TODAY), "always")


if __name__ == "__main__":
    unittest.main()
