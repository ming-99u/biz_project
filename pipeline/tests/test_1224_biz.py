"""2026-12-24 점검 — 128414 토막 오탐(4%→6%) · 128490 배포용 HWP 부분 추출 partial · 총사업비 가드 과차단 · 128493 오타.

* looks_fragmented: 정상 HWPX(128414)의 표 칸 머리표(□·○) 줄 5.1%가 4% 기준에 걸렸다.
  기준을 0.06 으로 올려 128414(5.1%)는 통과, 128438 PDF(8.75%)는 그대로 걸리게 한다.
* _extract_hwp_fragments: 글자 조각만 긁은 '부분 추출' 경고에 partial=True 를 세운다(128490).
* refine._TOTAL_SCALE: `지원규모 = 한도` 표기(128426)를 쳄사업비로 보지 않는다. `지원규모: 총 100억원` 은 그대로 규모.
* ai_refine.scale_amount_values: 비율(`80%`·`10%`)은 규모 금액이 아니다(128388).
* normalize.fix_source_typos: `중소기업기수개발사업` → `중소기업기술개발사업` (128493).
"""

from __future__ import annotations

import pathlib
import sys
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import ai_refine, attachments, normalize, refine  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[1]


def _fragmented_128438() -> str:
    lines = ["인천 피지컬 실증센터AI 「 」", "년 인천 피지컬 모사 가상환경 실증 지원사업 2026 AI ·", "참여기업 모집 공고"]
    lines += ["1 사업개요"] + [" ❍ "] * 8 + ["중복지원 가능※"] + ["가상환경 실증 지원"]
    lines += [f"기업 맞춤형 가상 실증환경 구축 {i} ❍" for i in range(4)]
    lines += ["지원절차", "사업공고 지원기업 모집 공고 지원 내용", "신청접수", "(12/16 ~ 12/31)", "지원신청서 등",
              "온라인 접수", "사전검토", "발표평가", "지원사항 협의"]
    return "\n".join(lines)


def _fragmented_128414() -> str:
    """128414 HWPX: 175줄 중 □·○ 만 있는 줄 9개(5.14%) — 정상 공고문이다."""
    bullets = ["□", "○", "□", "○", "□", "○", "□", "○", "○"]
    body = [f"○ 지원대상 및 신청방법 안내 문장 {i}번째 줄입니다 — 포스코 연계 비즈니스 밋업" for i in range(166)]
    return "\n".join(bullets + body)


class FragmentedThresholdTest(unittest.TestCase):
    def test_128414_normal_hwpx_is_not_flagged(self):
        text = _fragmented_128414()
        self.assertFalse(attachments.looks_fragmented(text), "5.1% 는 정상 공고문 — 4% 기준 오탐을 해제한다")
        self.assertGreaterEqual(attachments.FRAGMENT_BULLET_RATIO, 0.06)

    def test_128438_fragmented_pdf_is_still_flagged(self):
        self.assertTrue(attachments.looks_fragmented(_fragmented_128438()), "128438 은 그대로 토막으로 본다")

    def test_threshold_boundary(self):
        # 6%(9/150) 이상이면 토막 — 5.7%(8/140) 이하는 아니다
        at = "\n".join(["□"] * 9 + [f"정상 문장 {i}번째 줄입니다 — 지원 내용 안내" for i in range(141)])
        under = "\n".join(["□"] * 8 + [f"정상 문장 {i}번째 줄입니다 — 지원 내용 안내" for i in range(132)])
        self.assertTrue(attachments.looks_fragmented(at))
        self.assertFalse(attachments.looks_fragmented(under))


class HwpFragmentPartialTest(unittest.TestCase):
    def test_fragment_extraction_sets_partial(self):
        data = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + "노원청년가게 청년창업자 모집 공고 안내".encode("utf-16-le")
        result = attachments.extract_text("공고문.hwp", data)
        self.assertTrue(result.ok)
        self.assertTrue(any("부분 추출" in warning for warning in result.warnings), result.warnings)
        self.assertTrue(result.partial, "부분 추출 경고에는 partial=True 를 세운다")
        self.assertEqual(result.to_meta().get("partial"), True)

    def test_distributed_hwp_warning_sets_partial(self):
        """배포용(보안) HWP 경고가 있으면 partial — 화면 '일부 내용만 확인됨' 배지로 이어진다."""
        fake = attachments.Extraction(
            text="노원구 청년가게 2호점 청년창업자 모집 공고 " * 10,
            method="hwp5",
            warnings=["배포용(보안) HWP 입니다 — ViewText 본문은 암호화되어 일부만 읽힙니다."],
        )
        with mock.patch.object(attachments, "extract_hwp", return_value=fake):
            result = attachments.extract_text("공고문.hwp", b"not-ole")
        self.assertTrue(result.partial)
        self.assertEqual(result.to_meta().get("partial"), True)


class TotalScaleGuardTest(unittest.TestCase):
    def test_support_scale_label_is_receive(self):
        """128426 `○ 지원규모 : 5천만원` — 지원규모는 한도(받는 돈)다."""
        for line, amount in (("○ 지원규모 : 5천만원", "5천만"), ("○ 지원규모 : 3천만원", "3천만")):
            start = line.index(amount)
            self.assertEqual(
                refine.amount_label_kind(line, start, start + len(amount)),
                "receive",
                line,
            )

    def test_total_prefix_is_still_scale(self):
        for line, amount in (("○ 지원규모: 총 100억원", "100억"), ("ㅇ 지원규모: 총 20억원", "20억")):
            start = line.index(amount)
            self.assertEqual(refine.amount_label_kind(line, start, start + len(amount)), "scale", line)

    def test_scale_amount_values_skips_percent_and_support_scale(self):
        # 128426: 지원규모 5천만·3천만원은 규모로 보지 않는다
        text_426 = (
            "○ 지원규모 : 5천만원\n"
            "○ 지원규모 : 3천만원\n"
            "※ 인건비, 임차료, 재료비는 총사업비의 20% 이하로 편성\n"
        )
        scale = ai_refine.scale_amount_values(text_426)
        self.assertNotIn("50000000원", scale)
        self.assertNotIn("30000000원", scale)
        self.assertNotIn("20%", scale)
        # 128388: 총사업비의 80% 이내·민간부담금 중 10% 이상은 비율이다 — 막지 않는다. `총 6.6억원`은 규모.
        text_388 = (
            "지 원 기 준 총사업비의 80% 이내(민간부담금 중 10% 이상 현금 부담)\n"
            "지원규모 • 6개 과제(총 6.6억원, 1.1억원/과제당) 내외\n"
        )
        scale_388 = ai_refine.scale_amount_values(text_388)
        self.assertNotIn("80%", scale_388)
        self.assertNotIn("10%", scale_388)
        self.assertIn("660000000원", scale_388)


class SourceTypoFixTest(unittest.TestCase):
    def test_apply_method_typo_is_fixed(self):
        fixed = normalize.tidy_notice("온라인 접수(중소기업기수개발사업 종합관리시스템)")
        self.assertEqual(fixed, "온라인 접수(중소기업기술개발사업 종합관리시스템)")
        self.assertEqual(normalize.fix_source_typos("중소기업 기수 개발사업"), "중소기업기술개발사업")
        # 다른 문장은 그대로
        self.assertEqual(normalize.fix_source_typos("온라인 접수(종합관리시스템)"), "온라인 접수(종합관리시스템)")


class FixSqlRecordTest(unittest.TestCase):
    def test_fix_sql_exists(self):
        sql = (ROOT / "tools" / "fix_1224_biz.sql").read_text(encoding="utf-8")
        self.assertIn("'bizinfo:PBLN_000000000128414'", sql)
        self.assertIn("attachment_meta", sql)
        self.assertIn("'partial'", sql)
        self.assertIn("'bizinfo:PBLN_000000000128493'", sql)
        self.assertIn("중소기업기술개발사업", sql)


if __name__ == "__main__":
    unittest.main()
