"""2027-01-02 점검 — 비즈모아 수정 4건.

* 128631 두 자리 연도(`’27. 1. 6. ~ 1. 20.`)를 27월로 읽어 `2028-01-20` 이 되던 원문 기간 파싱
  (`normalize._dates_after_label`·`enrich._apply_notice_period`) + 1년 넘게 먼 `apply_end` 가드
  (`refine.normalize_period` → 원문 기간으로 교정하거나 `apply_warning`).
* `applyNote` 중복 `17:00 마감 · 17:00 마감` — 규칙 가공 `normalize_period` 가 같은 조각을 다시 붙이던 것
  (`refine.dedupe_apply_note_text`).
* 고흥군·진도군 인센티브가 `전국` 이 되던 지역 — 시군구→시도 표(`normalize.sigungu_of`)·`전남광주통합특별시`.
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import ai_refine, enrich, normalize, refine  # noqa: E402
from biz_data.models import NormalizedProgram  # noqa: E402

# 128631 라이브 원문의 `접수기간` 줄 — 두 자리 연도 표기
NOTICE_128631 = """>>
접수기간 접수처 및 융자추천 ○
 접수기간 일간: ’27. 1. 6. ~ 1. 20. (15 )◦
시 군 자체 실정에 맞게 탄력적으로 운영 * ·
 ◦ 추천의뢰 일까지 : ’27. 1. 22. 시 군 경상북도경제진흥원· →
"""


class TwoDigitYearPeriodTest(unittest.TestCase):
    """128631 — `’27. 1. 6. ~ 1. 20.` 이 `2027-01-06 ~ 2028-01-20` 으로 읽히던 것."""

    def test_dates_after_label_reads_two_digit_year(self):
        self.assertEqual(
            normalize._dates_after_label("접수기간 일간: ’27. 1. 6. ~ 1. 20. (15 )"),
            ["2027-01-06", "2027-01-20"],
        )

    def test_period_from_notice_is_2027_not_2028(self):
        self.assertEqual(normalize.period_from_notice(NOTICE_128631), ("2027-01-06", "2027-01-20"))
        self.assertEqual(
            normalize.period_from_notice("신청기간: ‘26. 12. 1. ~ 12. 31."),
            ("2026-12-01", "2026-12-31"),
        )

    def test_invalid_month_does_not_roll_the_year(self):
        # 27. 1. 을 달로 읽지 않고 건너뛴다 — 뒤의 1. 20. 이 해를 넘기지 않는다 (오늘 연도 기준 그대로)
        import datetime as dt

        year = dt.date.today().year
        self.assertEqual(
            normalize._dates_after_label("27. 1. ~ 1. 20."),
            [f"{year}-01-20"],
        )

    def test_enrich_fixes_wrong_api_period_from_notice(self):
        item = NormalizedProgram(
            source="bizinfo",
            source_id="PBLN_000000000128631",
            name="[경북] 2027년 중소기업 운전자금(이차보전) 지원 계획 공고",
            url="https://www.bizinfo.go.kr/x?pblancId=PBLN_000000000128631",
            apply_start="2027-01-06",
            apply_end="2028-01-20",
            status="upcoming",
            attachment_text=NOTICE_128631,
        )
        self.assertTrue(enrich._apply_notice_period(item))
        self.assertEqual((item.apply_start, item.apply_end), ("2027-01-06", "2027-01-20"))
        self.assertEqual(item.extra.get("period_from"), "attachment")

    def test_enrich_does_not_overwrite_with_end_only(self):
        # 예전에는 끝 날짜 하나만 읽혀도 덮었다 — 시작·끝 둘 다 정상일 때만 바꾼다
        item = NormalizedProgram(
            source="bizinfo",
            source_id="PBLN_000000000128631",
            name="공고",
            url="https://www.bizinfo.go.kr/x",
            apply_start="2027-01-06",
            apply_end="2028-01-20",
            status="upcoming",
            attachment_text="신청기간: 2027. 1. 20.\n",
        )
        self.assertFalse(enrich._apply_notice_period(item))
        self.assertEqual((item.apply_start, item.apply_end), ("2027-01-06", "2028-01-20"))


class FarApplyEndGuardTest(unittest.TestCase):
    """1년 넘게 먼 마감일 — 원문 기간이 한 해만 어긋나면 교정, 아니면 경고만."""

    def test_refine_normalize_period_corrects_128631(self):
        guide = {
            "apply_start": "2027-01-06",
            "apply_end": "2028-01-20",
            "apply_status": "",
            "apply_note": "",
        }
        refine.normalize_period(guide, text=NOTICE_128631)
        self.assertEqual(guide["apply_end"], "2027-01-20")
        self.assertEqual(guide["apply_start"], "2027-01-06")
        self.assertIn("2028-01-20", guide.get("apply_warning", ""))
        self.assertIn("2027-01-20", guide.get("apply_warning", ""))

    def test_far_end_without_matching_text_warns_only(self):
        guide = {"apply_start": "2027-01-06", "apply_end": "2099-12-31", "apply_status": "", "apply_note": ""}
        refine.normalize_period(guide, text="신청기간: 2026. 12. 1. ~ 12. 20.\n")
        self.assertEqual(guide["apply_end"], "2099-12-31", "훨씬 먼 값은 지어내 덮지 않는다")
        self.assertIn("apply_warning", guide)

    def test_far_end_confirmed_by_notice_has_no_warning(self):
        # 2030 은 오늘(2027-01)로부터 1년 넘게 멀지만 원문이 같은 기간을 말하면 경고하지 않는다
        guide = {"apply_start": "2030-01-01", "apply_end": "2030-12-31", "apply_status": "", "apply_note": ""}
        refine.normalize_period(guide, text="신청기간: 2030. 1. 1. ~ 12. 31.\n")
        self.assertEqual(guide["apply_end"], "2030-12-31")
        self.assertNotIn("apply_warning", guide, "원문이 같은 기간을 말하면 먼 날짜여도 경고하지 않는다")

    def test_normal_period_has_no_warning(self):
        guide = {"apply_start": "2027-01-06", "apply_end": "2027-01-20", "apply_status": "", "apply_note": ""}
        refine.normalize_period(guide, text=NOTICE_128631)
        self.assertEqual(guide["apply_end"], "2027-01-20")
        self.assertNotIn("apply_warning", guide)


class ApplyNoteDedupeTest(unittest.TestCase):
    """`17:00 마감 · 17:00 마감` — 규칙 가공 경로에서도 같은 조각을 하나만 남긴다."""

    def test_dedupe_text(self):
        self.assertEqual(refine.dedupe_apply_note_text("17:00 마감 · 17:00 마감"), "17:00 마감")
        self.assertEqual(refine.dedupe_apply_note_text("18:00 마감 · 18:00 마감 · 18:00마감"), "18:00 마감")
        self.assertEqual(
            refine.dedupe_apply_note_text("대리대출 1/4 · 직접대출 1/11 · 성장촉진자금 1/26 접수 개시"),
            "대리대출 1/4 · 직접대출 1/11 · 성장촉진자금 1/26 접수 개시",
        )
        self.assertEqual(refine.dedupe_apply_note_text(""), "")

    def test_normalize_period_does_not_append_duplicate_time(self):
        # 규칙 가공을 두 번 타도 `17:00 마감` 이 둘이 되지 않는다
        guide = {
            "apply_start": "2027-01-10",
            "apply_end": "2027-01-15",
            "apply_status": "",
            "apply_note": "17:00 마감 · 17:00 마감",
        }
        text = "신청기간: 2027. 1. 10. ~ 1. 15. 17:00까지\n"
        refine.normalize_period(guide, text=text)
        self.assertEqual(guide["apply_note"], "17:00 마감")
        refine.normalize_period(guide, text=text)
        self.assertEqual(guide["apply_note"], "17:00 마감", "두 번째에도 그대로")

    def test_ai_refine_dedupe_shares_the_rule(self):
        guide = {"apply_note": "12:00 마감 · 12:00 마감"}
        ai_refine.dedupe_apply_note(guide)
        self.assertEqual(guide["apply_note"], "12:00 마감")


class SigunguRegionTest(unittest.TestCase):
    """고흥군·진도군 인센티브(128627·128628)가 `전국` 이 되던 지역 판정."""

    def test_goheung_jindo_are_jeonnam_gwangju(self):
        for title in (
            "2027년 고흥군 단체관광객 유치 인센티브 지원 계획 공고",
            "2027년 진도군 단체관광객 유치 인센티브 지원 공고",
        ):
            self.assertEqual(normalize.region_for_notice(title, "전남광주통합특별시", ["경영"]), "광주·전남")

    def test_unified_provider_maps_to_gwangju_jeonnam(self):
        self.assertEqual(
            normalize.region_from_provider("전남광주통합특별시"),
            "광주·전남",
        )
        self.assertEqual(
            normalize.region_for_notice("2027년 지역 중소기업 지원사업", "전남광주통합특별시", []),
            "광주·전남",
        )

    def test_other_sigungu_maps_to_its_province(self):
        self.assertEqual(normalize.sigungu_of("아산시"), "충남")
        self.assertEqual(normalize.sigungu_of("김천시"), "경북")
        self.assertEqual(normalize.region_for_notice("2026년 하반기 아산시 단체관광객 유치 인센티브", "충청남도", []), "충남")

    def test_ambiguous_or_national_stays_as_before(self):
        # 여러 광역시에 겹치는 구는 시군구 표에 넣지 않는다 — 모르면 해시태그로
        self.assertIsNone(normalize.sigungu_of("중구"))
        self.assertEqual(
            normalize.region_for_notice("2026년 소상공인 정책자금 운전자금 지원", "중소벤처기업부", ["금융"] + normalize.SIDO),
            "전국",
        )
        self.assertEqual(
            normalize.region_for_notice("[경북] 김천시 2026년 중소기업운전자금 수시분 공고", "전북특별자치도", ["전북"]),
            "경북",
            "제목 앞 [경북] 이 시군구보다 먼저다",
        )


if __name__ == "__main__":
    unittest.main()
