"""1차 가공 규칙 — HTML·기간·지역·상태."""

from __future__ import annotations

import datetime as dt
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import normalize as n  # noqa: E402


class CleanTest(unittest.TestCase):
    def test_html_to_text_keeps_paragraphs(self):
        html = "<p>한국도로공사는 <b>청년창업자</b>를 모집합니다.</p><p><br></p><p>☞ 창업 7년 이내</p>"
        text = n.html_to_text(html)
        self.assertIn("청년창업자를 모집합니다", text)
        self.assertIn("창업 7년 이내", text)
        self.assertNotIn("<p>", text)
        self.assertNotIn("\n\n\n", text)

    def test_html_to_text_unescapes_entities(self):
        self.assertEqual(n.html_to_text("A&amp;B&nbsp;씨"), "A&B 씨")

    def test_html_to_text_limit(self):
        text = n.html_to_text("<p>" + "가" * 100 + "</p>", limit=20)
        self.assertEqual(len(text), 20)
        self.assertTrue(text.endswith("…"))

    def test_clean_collapses_whitespace(self):
        self.assertEqual(n.clean("  가   나\n다 "), "가 나 다")
        self.assertEqual(n.clean(None), "")


class PeriodTest(unittest.TestCase):
    def test_range(self):
        self.assertEqual(n.parse_period("2026-11-25 ~ 2026-12-07"), ("2026-11-25", "2026-12-07"))

    def test_dot_and_slash(self):
        self.assertEqual(n.parse_period("2026.11.25 ~ 2026.12.07"), ("2026-11-25", "2026-12-07"))
        self.assertEqual(n.parse_period("2026/11/25~2026/12/07"), ("2026-11-25", "2026-12-07"))

    def test_one_side(self):
        self.assertEqual(n.parse_period("~ 2026-12-07"), (None, "2026-12-07"))
        self.assertEqual(n.parse_period("2026-11-25 ~"), ("2026-11-25", None))

    def test_no_date(self):
        self.assertEqual(n.parse_period("예산 소진시까지"), (None, None))
        self.assertEqual(n.parse_period(""), (None, None))

    def test_over_one_year_range_is_not_a_recruit_period(self):
        # 127492 기업마당 신청기간 칸 `2026.10.26 ~ 2027.11.30` — 실제로는 사업기간이었다
        self.assertTrue(n.implausible_period("2026-10-26", "2027-11-30"))
        self.assertEqual(n.parse_recruit_period("2026.10.26 ~ 2027.11.30"), (None, None))
        # 정상 기간은 그대로
        self.assertEqual(n.parse_recruit_period("2026.12.01 ~ 2026.12.20"), ("2026-12-01", "2026-12-20"))

    def test_period_from_notice(self):
        self.assertEqual(
            n.period_from_notice("ㅇ 신청기간 : 2026. 11. 24.(화) ~ 12. 8.(화) 18:00"),
            ("2026-11-24", "2026-12-08"),
        )
        self.assertEqual(n.period_from_notice("신청기간: 2026.4.17.~7.31."), ("2026-04-17", "2026-07-31"))
        # '사업기간'은 신청기간이 아니다
        self.assertIsNone(n.period_from_notice("ㅇ 사업기간 : 선정일 ~ 2027.3.31."))
        self.assertIsNone(n.period_from_notice(""))

    def test_status(self):
        today = dt.date(2026, 11, 27)
        self.assertEqual(n.recruit_status("2026-11-01", "2026-12-31", today), "open")
        self.assertEqual(n.recruit_status("2026-11-01", "2026-11-30", today), "soon")
        self.assertEqual(n.recruit_status("2026-10-01", "2026-11-26", today), "closed")
        self.assertEqual(n.recruit_status(None, None, today), "unknown")
        # 시작 전은 '기간 불명'이 아니라 '접수 예정'이다 (2026-12-17)
        # 128332(2027-01-04 시작)가 unknown 이 되어 스냅샷을 줄일 때 해설이 지워졌다
        self.assertEqual(n.recruit_status("2027-01-05", None, today), "upcoming")
        self.assertEqual(n.recruit_status("2027-01-04", "2027-02-26", today), "upcoming")
        # 7일 안에 시작해도 '마감임박(soon)'이 아니다 — soon 은 마감이 7일 안일 때만
        self.assertEqual(n.recruit_status("2026-11-30", None, today), "upcoming")
        self.assertEqual(n.recruit_status("2026-11-01", "2027-01-20", today), "open")


class RegionTest(unittest.TestCase):
    def test_all_sido_is_national(self):
        tags = ["창업"] + n.SIDO
        self.assertEqual(n.region_from_hashtags(tags), "전국")

    def test_title_bracket_beats_wrong_hashtag(self):
        # 127153 — 원문이 [경북] 김천시 공고인데 태그·소관기관이 전북으로 등록됐다(2026-12-09 라이브)
        self.assertEqual(
            n.region_for_notice(
                "[경북] 김천시 2026년 중소기업운전자금 수시분(10월) 지원 계획 공고",
                "전북특별자치도",
                ["2026", "전북특별자치도", "전북", "금융"],
            ),
            "경북",
        )

    def test_provider_province_beats_many_tags(self):
        # 128041 — 도내 사업장 대상인데 시도 태그가 8개 넘게 섞여 '전국'이 되던 공고
        self.assertEqual(
            n.region_for_notice(
                "전북형 스마트 제조AI 시범공장 조성사업 공고",
                "전북특별자치도",
                ["전남광주", "제주", "경남", "경북", "전북", "충남", "충북", "강원"],
            ),
            "전북",
        )

    def test_national_notice_stays_national(self):
        self.assertEqual(
            n.region_for_notice("2026년 소상공인 정책자금 운전자금 지원", "중소벤처기업부", ["금융"] + n.SIDO),
            "전국",
        )

    def test_sido_spellings(self):
        self.assertEqual(n.sido_of("전북특별자치도"), "전북")
        self.assertEqual(n.sido_of("경상북도"), "경북")
        self.assertEqual(n.sido_of("[경기] 화성시"), "경기")
        self.assertIsNone(n.sido_of("중소벤처기업부"))

    def test_all_sido_is_national_tags_only(self):
        self.assertEqual(n.region_from_hashtags(["창업"] + n.SIDO), "전국")

    def test_no_region_tag_is_national(self):
        self.assertEqual(n.region_from_hashtags(["금융", "소상공인"]), "전국")

    def test_single_region(self):
        self.assertEqual(n.region_from_hashtags(["대구", "금융"]), "대구")

    def test_jeonnam_gwangju_alias(self):
        self.assertEqual(n.region_from_hashtags(["전남광주"]), "광주·전남")

    def test_two_regions_ordered(self):
        self.assertEqual(n.region_from_hashtags(["경기", "서울"]), "서울·경기")


class HashtagTest(unittest.TestCase):
    def test_split(self):
        self.assertEqual(n.split_hashtags("창업,서울,#청년"), ["창업", "서울", "청년"])

    def test_views(self):
        self.assertEqual(n.views("2976"), 2976)
        self.assertEqual(n.views("-3"), 0)
        self.assertEqual(n.views(None), 0)
        self.assertEqual(n.views("abc"), 0)


class FormParsingTest(unittest.TestCase):
    """서식 목록 — 상세의 `다운로드 ↗` 와 /programs/{id}/download?i=N 이 쓴다."""

    def test_keeps_https_files_and_names(self):
        forms = n.parse_forms([{"name": "신청서.hwp", "url": "https://www.bizinfo.go.kr/a.hwp"}])
        self.assertEqual(forms, [{"name": "신청서.hwp", "url": "https://www.bizinfo.go.kr/a.hwp"}])

    def test_drops_placeholder_names(self):
        forms = n.parse_forms(
            [
                {"name": "첨부파일없음.hwp", "url": "https://www.bizinfo.go.kr/empty.hwp"},
                {"name": "2026년 신청서 양식.hwp", "url": "https://www.bizinfo.go.kr/ok.hwp"},
            ]
        )
        self.assertEqual([f["url"] for f in forms], ["https://www.bizinfo.go.kr/ok.hwp"])
        self.assertTrue(n.is_placeholder_form_name("첨부파일 없음 (1).hwp"))
        self.assertFalse(n.is_placeholder_form_name("사업계획서.hwp"))

    def test_drops_insecure_and_duplicate_urls(self):
        forms = n.parse_forms(
            [
                {"name": "a.hwp", "url": "http://www.bizinfo.go.kr/a.hwp"},
                {"name": "b.hwp", "url": "https://www.bizinfo.go.kr/b.hwp"},
                {"name": "b 사본.hwp", "url": "https://www.bizinfo.go.kr/b.hwp"},
            ]
        )
        self.assertEqual([f["name"] for f in forms], ["b.hwp"])

    def test_name_from_url_when_blank_and_string_items(self):
        forms = n.parse_forms(
            [
                {"name": "", "url": "https://www.bizinfo.go.kr/biz_plan.hwpx"},
                "안내문 https://www.bizinfo.go.kr/notice.pdf",
            ]
        )
        self.assertEqual([f["name"] for f in forms], ["biz_plan.hwpx", "안내문"])

    def test_caps_at_eight_and_tolerates_junk(self):
        many = [{"name": f"서식{i}.hwp", "url": f"https://www.bizinfo.go.kr/{i}.hwp"} for i in range(12)]
        self.assertEqual(len(n.parse_forms(many)), 8)
        self.assertEqual(n.parse_forms(None), [])


class TidyNoticeTest(unittest.TestCase):
    """공고문 요약의 원문 기호(☞ ※ ㅇ)·상투 문구 정리 — 2026-12-02."""

    def test_strips_markers_and_keeps_facts(self):
        raw = (
            "2026년 스마트 제조혁신 지원사업을 다음과 같이 사전 안내합니다.\n"
            "☞ 국내 중소ㆍ중견 기업\n"
            "※ 사업별 지원대상 상이 공고문 참조\n"
            "- 스마트공장 구축, 자동화 지원\n"
        )
        text = n.tidy_notice(raw)
        self.assertNotIn("☞", text)
        self.assertNotIn("※", text)
        self.assertNotIn("다음과 같이", text)
        self.assertNotIn("상이", text)
        self.assertIn("국내 중소·중견 기업", text)
        self.assertIn("스마트공장 구축", text)

    def test_boilerplate_only_keeps_fallback_text(self):
        raw = "다음과 같이 공고합니다.\n※ 자세한 사항은 공고문 참조"
        text = n.tidy_notice(raw)
        self.assertTrue(text)  # 비우지 않는다
        self.assertNotIn("☞", text)

    def test_keeps_numbers_and_periods(self):
        raw = "ㅇ 이차보전 : 연 2.5%(2년 거치기간)\n□ 접수 : 2026-12-01 ~ 2026-12-20"
        text = n.tidy_notice(raw)
        self.assertIn("연 2.5%(2년 거치기간)", text)
        self.assertIn("2026-12-01 ~ 2026-12-20", text)
        self.assertNotIn("ㅇ", text)
        self.assertNotIn("□", text)

    def test_empty_input(self):
        self.assertEqual(n.tidy_notice(""), "")
        self.assertEqual(n.tidy_notice(None), "")


class TidyListMarkTest(unittest.TestCase):
    """리스트 항목의 머리 기호 — HWP 표에서 `—`·`*` 로 시작하는 줄이 서류 칸에 그대로 남았다(2026-12-06)."""

    def test_strips_dash_and_asterisk_marks(self):
        items = n.tidy_list(["— 우수연구개발 혁신제품 기술의 혁신성 평가 신청서", "* 사업자등록증 사본", "- 매출증빙"])
        self.assertEqual(
            items,
            ["우수연구개발 혁신제품 기술의 혁신성 평가 신청서", "사업자등록증 사본", "매출증빙"],
        )


if __name__ == "__main__":
    unittest.main()


class DoubleNumberAndRepeatTest(unittest.TestCase):
    """HWP 표를 글자로 풀면 번호가 두 번 붙고 같은 말이 되풀이된다 (2026-12-07).

    라이브: 서류 칸에 `1. 1 …`, `1. ૦ …`(글꼴이 남긴 구자라트 숫자), 지원 대상 칸에 `공고공고공고`.
    """

    def test_double_numbering_is_stripped(self):
        self.assertEqual(n.tidy_list_item("1. 1 공고문 및 사업계획서"), "공고문 및 사업계획서")
        self.assertEqual(n.tidy_list_item("1. ૦ 사업자등록증 사본"), "사업자등록증 사본")
        self.assertEqual(n.tidy_list_item("ž 2) 사업자등록증 사본"), "사업자등록증 사본")

    def test_ordinal_without_dot_is_stripped_only_when_it_is_a_number(self):
        self.assertEqual(n.tidy_list_item("3 사업자등록증 사본"), "사업자등록증 사본")
        # 단위가 따라오는 숫자는 번호가 아니다
        self.assertEqual(n.tidy_list_item("3 개월 이내 발급분"), "3 개월 이내 발급분")

    def test_repeated_phrase_is_collapsed(self):
        self.assertEqual(n.collapse_repeats("2026년 공고공고공고 안내"), "2026년 공고 안내")
        # 숫자·기호만 되풀이된 것은 값이다 — 깎지 않는다 (2026-12-10: 1,000,000원 → 1,000원 으로 나갔다)
        for value in ("지원금 1,000,000원", "문의 02-000-0000 (평일)", "2026.11.11 까지", "사업자등록번호 111-11-11111", "1010번째 줄"):
            self.assertEqual(n.collapse_repeats(value), value)
        self.assertEqual(
            n.tidy_list_item("참여기업 모집 공고(3차)참여기업 모집 공고(3차)참여기업 모집 공고(3차)"),
            "참여기업 모집 공고(3차)",
        )
        self.assertEqual(n.tidy_notice("사업자등록증사업자등록증"), "사업자등록증")


class TidyHashtagsTest(unittest.TestCase):
    """키워드는 8개까지만, 전국 공고에서는 지역 태그를 뺀다 (2026-12-10 `128274` 등)."""

    ALL_REGIONS = ["서울", "부산", "대구", "인천", "전남광주", "대전", "울산", "세종",
                   "경기", "강원", "충북", "충남", "전북", "경북", "경남", "제주"]

    def test_national_notice_drops_region_tags(self):
        tags = ["경영"] + self.ALL_REGIONS + ["상가임대차", "퇴직금", "현장상담", "소상공인"]
        tidied = n.tidy_hashtags(tags, "전국")
        self.assertLessEqual(len(tidied), n.HASHTAG_LIMIT)
        for region in self.ALL_REGIONS:
            self.assertNotIn(region, tidied)

    def test_local_notice_keeps_one_region_tag(self):
        tidied = n.tidy_hashtags(["금융", "강원", "강원특별자치도", "산재보험", "고용보험"], "강원")
        self.assertEqual(tidied.count("강원"), 1)
        self.assertNotIn("강원특별자치도", tidied)

    def test_duplicates_are_removed_in_order(self):
        self.assertEqual(n.tidy_hashtags(["창업", "경기", "청년", "경기", " 창업 "], "경기"), ["창업", "경기", "청년"])
