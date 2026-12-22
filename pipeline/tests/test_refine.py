"""2차 가공 규칙 — 공고문 텍스트에서 한도·금리·서류·제외·함정을 뽑는지."""

from __future__ import annotations

import datetime as dt
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import pipeline, refine  # noqa: E402

NOTICE = """2026년 소상공인 시설개선 자금 지원 공고

소상공인의 노후 시설 교체 비용을 낮은 금리로 지원합니다.

사업개요
○ 신청기간: 2026. 12. 1. ~ 2026. 12. 20.
○ 지원규모: 총 100억원

지원내용
○ 업체당 최대 5,000만원 (자부담 30%)
○ 금리: 연 2.5% 고정

신청자격
○ 창업 3년 이상 소상공인
○ 연매출 5억원 이하 사업자

참여제한
- 국세·지방세 체납 기업
- 휴·폐업 중인 기업

제출서류
□ 사업자등록증명원
□ 시설개선 견적서
□ 납세증명서

유의사항
※ 예산 소진 시 조기 마감될 수 있습니다.
※ 동일 시설에 중복 지원은 불가합니다.
※ 허위 서류 제출 시 지원금 환수 및 참여 제한됩니다.

문의처
○ 소상공인지원센터 02-000-0000
"""


def program(**overrides):
    base = {
        "id": "bizinfo:PBLN_TEST",
        "name": "2026년 소상공인 시설개선 자금 지원",
        "provider": "중소벤처기업부",
        "summary": "",
        "target": "",
        "apply_method": "",
        "apply_start": "2026-12-01",
        "apply_end": "2026-12-20",
        "attachments": [{"name": "공고문.hwp", "url": "https://example.test/a.hwp"}],
        "attachment_text": f"[공고문.hwp]\n{NOTICE}",
        "attachment_meta": [{"name": "공고문.hwp", "chars": len(NOTICE)}],
    }
    base.update(overrides)
    return base


class ExtractTest(unittest.TestCase):
    def setUp(self):
        self.guide = refine.build_guide(program())

    def test_limit_uses_per_company_amount(self):
        self.assertEqual(self.guide["limit_text"], "5,000만원")

    def test_rate(self):
        self.assertEqual(self.guide["rate_text"], "연 2.5% 고정")

    def test_targets(self):
        joined = " ".join(self.guide["targets"])
        self.assertIn("창업 3년 이상", joined)
        self.assertIn("연매출 5억원", joined)

    def test_exclusions(self):
        joined = " ".join(self.guide["exclusions"])
        self.assertIn("체납", joined)
        self.assertIn("휴·폐업", joined)

    def test_documents_stripped(self):
        self.assertEqual(len(self.guide["documents"]), 3)
        self.assertIn("사업자등록증명원", self.guide["documents"])
        self.assertNotIn("□", " ".join(self.guide["documents"]))

    def test_pitfalls_top3(self):
        self.assertEqual(len(self.guide["pitfalls"]), 3)
        joined = " ".join(self.guide["pitfalls"])
        self.assertIn("조기 마감", joined)
        self.assertIn("중복", joined)

    def test_summary_lines(self):
        text = self.guide["attachment_summary"]
        self.assertIn("5,000만원", text)
        self.assertIn("연 2.5% 고정", text)

    def test_guide_is_readable_and_marks_missing(self):
        self.assertIn("지원 한도는 5,000만원", self.guide["guide_text"])
        self.assertEqual(self.guide["missing"], [])
        self.assertEqual(self.guide["source"], "attachment")

    def test_sections_preserved(self):
        titles = [section["title"] for section in self.guide["sections"]]
        self.assertIn("신청 자격", titles)
        self.assertIn("제출 서류", titles)


class MoneyTest(unittest.TestCase):
    def test_formats(self):
        self.assertEqual(refine._format_won(5_000 * 10_000), "5,000만원")
        self.assertEqual(refine._format_won(1_000 * 10_000), "1,000만원")
        self.assertEqual(refine._format_won(10 * 10**8), "10억원")
        self.assertEqual(refine._format_won(1_000_000), "100만원")

    def test_manwon_conversion(self):
        self.assertEqual(refine._amount_text("10,000", "천", None), "1,000만원")
        self.assertEqual(refine._amount_text("3", None, None), "", "단위 없는 숫자는 금액이 아니다")
        self.assertEqual(refine._amount_text("5,000", "만", "원"), "5,000만원")


class NoticeOnlyTest(unittest.TestCase):
    def test_falls_back_to_notice_text_and_reports_missing(self):
        guide = refine.build_guide(
            program(
                attachment_text="",
                attachment_meta=[],
                summary="소상공인 시설 교체 비용을 지원합니다.",
                target="창업 3년 이상 소상공인",
            )
        )
        self.assertEqual(guide["source"], "notice")
        self.assertIn("지원한도", guide["missing"])
        self.assertIn("금리", guide["missing"])
        self.assertEqual(guide["headline"], "소상공인 시설 교체 비용을 지원합니다.")
        self.assertFalse(guide["limit_text"])

    def test_empty_program_does_not_crash(self):
        guide = refine.build_guide({"id": "x", "name": "이름만 있는 공고"})
        self.assertEqual(guide["source"], "none")
        self.assertEqual(guide["headline"], "이름만 있는 공고")

    def test_notice_only_does_not_invent_documents_or_exclusions(self):
        """첨부 본문이 없으면 서류·제외·함정을 뽑지 않는다.

        요약의 '지원 대상' 줄이 낱말(사업자등록증·중소기업) 때문에 제출서류·지원제외·놓치면 안 되는 조건으로
        둔갑해 라이브 화면이 틀린 안내를 하던 문제(2026-12-01). 추측값 대신 빈 칸으로 둔다.
        """
        guide = refine.build_guide(
            program(
                attachment_text="",
                attachment_meta=[],
                summary="관내 사업자등록증을 보유한 중소 제조업체의 온라인몰 입점을 지원합니다.",
                target="관내 사업자등록증을 보유한 중소 제조업체",
                apply_method="온라인 접수",
            )
        )
        self.assertEqual(guide["source"], "notice")
        self.assertEqual(guide["documents"], [])
        self.assertEqual(guide["exclusions"], [])
        self.assertEqual(guide["pitfalls"], [])
        # 못 뽑은 항목은 missing 에 남겨 화면이 "공고 확인"으로 표시하게 한다
        for key in ("제출서류", "제외조건", "유의사항"):
            self.assertIn(key, guide["missing"])

    def test_notice_only_still_reads_amount_from_summary(self):
        """금액·금리는 요약 문장에도 숫자와 근거가 함께 있으니 그대로 뽑는다."""
        guide = refine.build_guide(
            program(
                attachment_text="",
                attachment_meta=[],
                summary="업체당 최대 5,000만원을 연 2.5% 고정 금리로 융자 지원합니다.",
            )
        )
        self.assertEqual(guide["source"], "notice")
        self.assertEqual(guide["limit_text"], "5,000만원")
        self.assertEqual(guide["rate_text"], "연 2.5% 고정")

    def test_forms_are_taken_from_attachments(self):
        """첨부에서 서식을 뽑아 guide.forms 에 넣는다 — 자리표시 이름은 화면에 내보내지 않는다."""
        guide = refine.build_guide(
            program(
                attachments=[
                    {"name": "2026년 시설개선 신청서.hwp", "url": "https://www.bizinfo.go.kr/a.hwp"},
                    {"name": "첨부파일없음.hwp", "url": "https://www.bizinfo.go.kr/empty.hwp"},
                ]
            )
        )
        self.assertEqual([f["name"] for f in guide["forms"]], ["2026년 시설개선 신청서.hwp"])

    def test_forms_empty_without_attachments(self):
        self.assertEqual(refine.build_guide({"id": "x", "name": "공고"})["forms"], [])

    def test_columns_from_guide(self):
        guide = refine.build_guide(program())
        columns = refine.columns_from_guide(guide)
        self.assertIs(columns["guide"], guide)
        self.assertEqual(columns["limit_text"], "5,000만원")
        self.assertEqual(len(columns["documents"]), 3)


# 2026-12-03 수집분에서 화면에 그대로 나간 결함 — 조각·연락처·비서류 문장이 칸을 채웠다.
#   PBLN_000000000128092: 대상 칸에 '사업 참여 소상공인 2차 통합 공고'(문장 조각),
#                         제외 칸에 '한진 — 02-728-5526, 5899'(수행기관 연락처)
#   PBLN_000000000128098: 대상 칸에 '소상공인기본법｣'(조각), 서류 칸에 '비은행권: 저축은행…'
JUNK_NOTICE = """2026년 소상공인 정책자금 융자사업 변경 공고

중소벤처기업부공고 제2026–616호
｢
소상공인기본법｣
제2조 및 같은 법 시행령 제3조의 소상공인

신청자격
○ 신청일 기준 정상 영업 중인 소상공인
○ 사업 참여 소상공인 2차 통합 공고
○ 소상공인시장진흥공단 이사장

참여제한
- 국세·지방세 체납 기업
- 휴·폐업 중인 기업
□ 수행기관 현황
수행기관 — 문의처
한진 — 02-728-5526, 5899
○ 세부 지원 내용은 수행기관 직접 문의

제출서류
□ 사업자등록증 사본
□ 납세증명서
* 비은행권: 저축은행, 여신금융전문회사, 상호금융
(법무·세무 등 전문서비스, 금융 및 보험업 등)
○ 12·29 여객기참사 피해자 확인서를 발급받은 소상공인
"""


class JunkNoticeTest(unittest.TestCase):
    """칸마다 엉뚱한 줄이 올라가지 않는지 (2026-12-03 라이브 결함)."""

    def setUp(self):
        self.guide = refine.build_guide(
            program(
                name="2026년 소상공인 정책자금 융자사업 변경 공고",
                target="소상공인",
                attachments=[{"name": "공고문.pdf", "url": "https://example.test/a.pdf"}],
                attachment_text=f"[공고문.pdf]\n{JUNK_NOTICE}",
            )
        )

    def test_targets_drop_title_signature_and_fragments(self):
        joined = " ".join(self.guide["targets"])
        self.assertIn("정상 영업 중인 소상공인", joined)
        for junk in ("통합 공고", "이사장", "장관", "기본법｣", "제2026–616호", "8쪽"):
            self.assertNotIn(junk, joined, f"지원 대상에 조각 '{junk}' 이 남았다")

    def test_exclusions_drop_agency_contacts(self):
        joined = " ".join(self.guide["exclusions"])
        self.assertIn("체납", joined)
        self.assertIn("휴·폐업", joined)
        for junk in ("02-728-5526", "한진", "수행기관", "문의", "운영방식"):
            self.assertNotIn(junk, self.guide["exclusions"], f"제외 조건에 '{junk}' 이 섞였다")
            self.assertNotIn(junk, joined)

    def test_documents_drop_non_document_sentences(self):
        self.assertEqual(self.guide["documents"], ["사업자등록증 사본", "납세증명서"])
        joined = " ".join(self.guide["documents"])
        for junk in ("저축은행", "전문서비스", "발급받은"):
            self.assertNotIn(junk, joined, f"서류 칸에 비서류 문장 '{junk}' 이 남았다")

    def test_wrapped_law_name_is_joined(self):
        """PDF 가 '｢' / '소상공인기본법｣' 로 끊어도 한 줄로 잇는다."""
        self.assertEqual(refine._lines("｢\n소상공인기본법｣"), ["｢ 소상공인기본법｣"])


class AttachmentPickTest(unittest.TestCase):
    def test_prefers_notice_block_over_form(self):
        form = "[신청서.hwp]\n신청서\n기업명 | 대표자명\n사업자등록번호 | 전화번호\n"
        guide = refine.build_guide(program(attachment_text=form + f"[공고문.hwp]\n{NOTICE}"))
        self.assertEqual(guide["limit_text"], "5,000만원")
        self.assertEqual(guide["source"], "attachment")


if __name__ == "__main__":
    unittest.main()


MARKS_NOTICE = """2026년 소상공인 시설개선 자금 지원 공고
ㅇ 지원규모: 총 20억원
지원내용
ㅇ 업체당 최대 3,000만원 (자부담 30%)
신청자격
ㅇ 「중소기업기본법」 제2조에 따른 중소기업** 또는 수준확인기업***
ㅇ 창업 3년 이상 소상공인
참여제한
ㅇ 국세·지방세 체납 기업
ㅇ 제출서류의 내용이 허위로 확인되면 선정을 취소한다
제출서류
□ 사업자등록증 사본
ㅇ 제출서류의 내용이 허위로 확인되면 선정을 취소한다
유의사항
※ 예산 소진 시 조기 마감될 수 있습니다.
ㅇ 제출서류의 내용이 허위로 확인되면 선정을 취소한다
"""


class MarksAndDuplicatesTest(unittest.TestCase):
    """HWP 글머리표(ㅇ·❍)·각주 별표·칸 사이 문장 중복 (2026-12-05 라이브 결함)."""

    def setUp(self):
        self.guide = refine.build_guide(
            program(
                name="2026년 소상공인 시설개선 자금 지원",
                summary="소상공인 노후 시설 교체 비용을 낮은 금리로 지원합니다.",
                attachment_text=f"[공고문.hwp]\n{MARKS_NOTICE}",
                attachment_meta=[{"name": "공고문.hwp", "chars": len(MARKS_NOTICE)}],
            )
        )

    def _fields(self):
        out = []
        for key in ("targets", "exclusions", "documents", "pitfalls"):
            out.extend(self.guide[key])
        return out

    def test_ieung_bullets_are_stripped(self):
        for item in self._fields():
            self.assertFalse(item.startswith(("ㅇ", "❍")), f"글머리표가 남았다: {item}")

    def test_footnote_asterisks_are_stripped(self):
        joined = " ".join(self.guide["targets"])
        self.assertIn("중소기업 또는 수준확인기업", joined)
        self.assertNotIn("*", joined)
        # 각주 별표는 마크다운이 아니다 — 이 때문에 공개가 보류되면 안 된다
        self.assertTrue(self.guide["quality"]["ok"], self.guide["quality"]["problems"])

    def test_same_sentence_is_not_in_two_fields(self):
        sentence = "제출서류의 내용이 허위로 확인되면 선정을 취소한다"
        where = [
            key
            for key in ("targets", "exclusions", "documents", "pitfalls")
            if any(sentence in item for item in self.guide[key])
        ]
        self.assertEqual(where, ["exclusions"], f"같은 문장이 여러 칸에 있다: {where}")

    def test_headline_drops_announcement_frame(self):
        guide = refine.build_guide(
            program(
                summary="「2026년 소상공인 온라인 홍보 지원사업」을 다음과 같이 공고하오니 많은 참여 바랍니다.",
            )
        )
        self.assertEqual(guide["headline"], "「2026년 소상공인 온라인 홍보 지원사업」")
        for junk in ("다음과 같이", "공고하오니", "바랍니다"):
            self.assertNotIn(junk, guide["headline"])

    def test_headline_falls_back_to_name_when_only_announcement(self):
        guide = refine.build_guide(
            program(
                name="2027년 벼 곡물건조기 지원사업 신청 공고",
                summary="2027년 벼 곡물건조기 지원사업 신청에 필요한 사항을 공고합니다.",
                attachment_text="",
                attachment_meta=[],
            )
        )
        self.assertEqual(guide["headline"], "2027년 벼 곡물건조기 지원사업 신청 공고")

    def test_headline_falls_back_to_name_when_sentence_keeps_announcement_frame(self):
        """`…공고(3차)합니다.`·`…다음과 같이` 처럼 도입부가 남은 문장은 제목으로 쓰지 않는다.

        본문 줄에서 다시 찾으면 표·서식 이름 조각이 뽑혔다(2026-12-06 라이브).
        """
        for summary in (
            "「2026년 우리동네 맑은공기 패키지 지원사업」 참여 사업자를 모집하고자 다음과 같이 공고(3차)합니다.",
            "제주관광공사에서 다음과 같이 < 2026 그린 MICE 인센티브 지원 > 추가 모집을 진행합니다.",
        ):
            guide = refine.build_guide(
                program(
                    name="[경남] 김해시 2026년 3차 우리동네 맑은공기 패키지 지원사업 참여 사업자 모집 공고",
                    summary=summary,
                    attachment_text="○ 지원내용 : 시설 설치비\n○ 지원한도 : 1,000만원\n○ 제출서류 : 신청서 1부",
                    attachment_meta=[],
                )
            )
            self.assertEqual(guide["headline"], "[경남] 김해시 2026년 3차 우리동네 맑은공기 패키지 지원사업 참여 사업자 모집 공고")

    def test_headline_keeps_short_statement_sentence(self):
        """사업을 한 줄로 말하는 문장(`…을 지원합니다`)은 도입부가 아니므로 그대로 둔다."""
        guide = refine.build_guide(
            program(
                name="다른 이름의 공고",
                summary="소상공인 시설 교체 비용을 지원합니다.",
                attachment_text="",
                attachment_meta=[],
            )
        )
        self.assertEqual(guide["headline"], "소상공인 시설 교체 비용을 지원합니다.")

class TotalScaleLimitTest(unittest.TestCase):
    """한도는 '기업당' 금액이어야 한다 — 전체 융자 규모를 한도로 올리면 사장님이 판단을 망친다(2026-12-06)."""

    def test_total_pool_is_not_per_company_limit(self):
        notice = (
            "3. 인증기업 혜택\n"
            "○ (자금) 융자금 한도 상향 및 이자지원 우대 * 중 소 기 업 육 성 자 금 4,000억 원 운 용\n"
            "- 융자한도 상향 : 시설자금(15 → 20억 원), 운영자금(3 → 6억 원)\n"
        )
        guide = refine.build_guide(program(attachment_text=f"[공고문.hwp]\n{notice}"))
        self.assertEqual(guide["limit_text"], "20억원")
        self.assertNotIn("4,000억", guide["limit_text"])

    def test_per_company_amount_beats_loan_pool(self):
        notice = (
            "지원내용\n"
            "□ 융자금액 : 74억원\n"
            "□ 추천한도 : 매출 규모에 따라 차등\n"
            "ㅇ 일반업체 : 3억원 이내\n"
            "ㅇ 우대업체 : 5억원 이내\n"
        )
        guide = refine.build_guide(program(attachment_text=f"[공고문.hwp]\n{notice}"))
        self.assertEqual(guide["limit_text"], "3억원")

    def test_per_company_limit_with_pool_in_same_line(self):
        notice = "지원내용\n○ (융자한도) 대출 잔액과 신규 대출을 합산하여 기업당 60억원 이내에서 운용\n"
        guide = refine.build_guide(program(attachment_text=f"[공고문.hwp]\n{notice}"))
        self.assertEqual(guide["limit_text"], "60억원")

    def test_per_task_amount_with_total_project_cost(self):
        """'과제당 총 사업비의 50%' 는 받는 돈이다 — 총사업비로 오판해 한도를 비우지 않는다(2026-12-13).

        라이브: 128359 '과제당 총 사업비의 50%(최대 9.5천만원)' 가 limit_text 없이 '총사업비의 절반 이내 지원'
        율로 나갔다(128358·128091 도 같다).
        """
        notice = "지원내용\n○ 과제당 총 사업비의 50% 이내(최대 9.5천만원) 지원\n"
        guide = refine.build_guide(program(attachment_text=f"[공고문.hwp]\n{notice}"))
        self.assertEqual(guide["limit_text"], "9,500만원")


class ApplyPeriodTest(unittest.TestCase):
    """기업마당 API 기간이 빈 공고는 공고문의 신청기간 줄에서 읽는다(2026-12-06)."""

    def test_reads_range_from_attachment_when_api_is_empty(self):
        notice = "○ (신청기간) ‘26. 10. 23.(금) ~ 12. 24.(목) (연중 수시)\n○ (접수처) 전남광주통합특별시 중소기업과\n"
        guide = refine.build_guide(
            program(apply_start="", apply_end="", attachment_text=f"[공고문.hwp]\n{notice}")
        )
        self.assertEqual(guide["apply_start"], "2026-10-23")
        self.assertEqual(guide["apply_end"], "2026-12-24")
        self.assertEqual(guide["apply_status"], "")

    def test_budget_until_exhausted_becomes_always_open(self):
        notice = "□ 신청기간 : 2026. 10. 21.(수) ~ 자금 소진 시까지\n"
        guide = refine.build_guide(
            program(apply_start="", apply_end="", attachment_text=f"[공고문.hwp]\n{notice}")
        )
        self.assertEqual(guide["apply_start"], "2026-10-21")
        self.assertEqual(guide["apply_end"], "")
        self.assertEqual(guide["apply_status"], "always")
        self.assertIn("소진", guide["apply_note"])

    def test_first_come_without_dates_becomes_firstcome(self):
        """마감일 없이 '선착순·예산 소진'만 적은 공고 — 127733 이 '기간 확인'으로 밀렸다(2026-12-11)."""
        notice = (
            "○ 모집 규모 : 수산물 수출 초보기업 6개사(장흥 1·진도 1·완도 4)\n"
            "○ 접수 방법 : 이메일 접수(선착순 모집이라 예산이 소진되면 조기 마감될 수 있음)\n"
        )
        guide = refine.build_guide(
            program(apply_start="", apply_end="", attachment_text=f"[공고문.hwp]\n{notice}")
        )
        self.assertEqual(guide["apply_status"], "firstcome")
        self.assertEqual(guide["apply_note"], "예산 소진 시까지(선착순)")
        self.assertEqual(refine.columns_from_guide(guide)["status"], "firstcome")

    def test_first_come_does_not_touch_dated_notice(self):
        """날짜가 있는 공고는 선착순 문구가 섞여 있어도 그대로 — 화면이 D-day 로 센다."""
        notice = "○ 신청기간 : 2026. 12. 1. ~ 12. 20.\n○ 선착순 접수(예산 소진 시 조기 마감)\n"
        guide = refine.build_guide(
            program(apply_start="", apply_end="", attachment_text=f"[공고문.hwp]\n{notice}")
        )
        self.assertEqual(guide["apply_end"], "2026-12-20")
        self.assertEqual(guide["apply_status"], "")

    def test_api_dates_win_over_attachment(self):
        guide = refine.build_guide(
            program(attachment_text="[공고문.hwp]\n○ (신청기간) 2020. 1. 1. ~ 2020. 1. 31.\n")
        )
        self.assertEqual(guide["apply_start"], "2026-12-01")
        self.assertEqual(guide["apply_end"], "2026-12-20")
        self.assertEqual(guide["apply_status"], "")

    def test_columns_and_payload_carry_period(self):
        notice = "□ 신청기간 : 2026. 10. 21.(수) ~ 자금 소진 시까지\n"
        item = {
            "id": "bizinfo:PBLN_PERIOD",
            "name": "김천시 중소기업운전자금 공고",
            "apply_start": "",
            "apply_end": "",
            "status": "unknown",
            "content_hash": "h",
            "attachment_hash": "a",
            "attachment_text": f"[공고문.hwp]\n{notice}\n지원내용\n○ 업체당 최대 3억원 이내\n",
        }
        guide = refine.build_guide(item)
        columns = refine.columns_from_guide(guide)
        self.assertEqual(columns["apply_start"], "2026-10-21")
        self.assertEqual(columns["status"], "always")

    def test_equal_start_end_with_budget_until_exhausted_becomes_firstcome(self):
        """2026-12-20 — 128390: API 가 2027-01-04~2027-01-04 로 와도 공고문이 '소진 시까지'면 firstcome + 종료일 없음."""
        guide = refine.build_guide(
            program(
                apply_start="2027-01-04",
                apply_end="2027-01-04",
                attachment_text="[공고문.hwp]\n□ 접수기간: 2027. 1. 4.(월) ∼ 지원금 소진시까지\n○ 장비 활용 지원\n",
            )
        )
        self.assertEqual(guide["apply_start"], "2027-01-04")
        self.assertEqual(guide["apply_end"], "")
        self.assertEqual(guide["apply_status"], "firstcome")
        self.assertIn("소진", guide["apply_note"])
        columns = refine.columns_from_guide(guide)
        self.assertEqual(columns["status"], "firstcome")
        self.assertTrue(columns.get("clear_apply_end"), "DB 에서 종료일을 지우도록 표시한다")

    def test_equal_start_end_without_budget_phrase_is_kept(self):
        guide = refine.build_guide(
            program(
                apply_start="2026-12-21",
                apply_end="2026-12-21",
                attachment_text="[공고문.hwp]\n□ 접수기간: 2026. 12. 21.(월) 하루\n",
            )
        )
        self.assertEqual(guide["apply_end"], "2026-12-21")
        self.assertEqual(guide["apply_status"], "")
        self.assertFalse(refine.columns_from_guide(guide).get("clear_apply_end"))

    def test_monthly_schedule_reads_earliest_upcoming_window(self):
        """2026-12-20 — 128463: 라벨 줄 없이 `온라인신청 | 01.04.~ 01.08. | …` 월별 일정 표만 있어도 기간을 읽는다."""
        today = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=9)).date()
        year = today.year + 1
        notice = (
            f"2 | | {year}년 벤처나라 상품 지정 신청 일정\n"
            f"지정 회차 | {year}년\n"
            "온라인신청 | | 03.02.~ 03.08. | | | 01.04.~ 01.08. | | | 02.01.~ 02.05.\n"
            "※ 온라인신청은 신청 종료일 18시에 마감합니다.\n"
        )
        guide = refine.build_guide(
            {
                "id": "bizinfo:PBLN_SCHEDULE",
                "name": f"{year}년 벤처나라제품 지정 신청 공고",
                "apply_start": "",
                "apply_end": "",
                "status": "unknown",
                "attachment_text": f"[공고문.hwpx]\n{notice}",
            }
        )
        self.assertEqual(guide["apply_start"], f"{year}-01-04", "가장 이른 회차를 고른다")
        self.assertEqual(guide["apply_end"], f"{year}-01-08")


class RoundPeriodAndDeadlineTimeTest(unittest.TestCase):
    """2026-12-21 — 회차 합산 기간 보정(128425)과 마감 시각(HH:MM) 추출."""

    def test_multi_round_summed_period_uses_first_upcoming_round(self):
        today = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=9)).date()
        y = today.year + 1
        notice = (
            "2. 신청서류 제출기간\n"
            "회 별 | 제 출 기 간\n"
            f"제1회 | {y}. 01. 04. ∼ {y}. 01. 22.\n"
            f"제2회 | {y}. 05. 04. ∼ {y}. 05. 21.\n"
            f"제3회 | {y}. 09. 01. ∼ {y}. 09. 17.\n"
            "○ 회차별 신청기간 동안에만 신청이 가능합니다.\n"
        )
        guide = refine.build_guide(
            program(
                name=f"{y}년 우수조달공동상표 물품 지정계획 공고",
                apply_start=f"{y}-01-04",
                apply_end=f"{y}-09-17",
                attachment_text=f"[공고문.hwpx]\n{notice}",
            )
        )
        self.assertEqual(guide["apply_start"], f"{y}-01-04")
        self.assertEqual(guide["apply_end"], f"{y}-01-22", "1회차 기간을 대표 기간으로 잡는다")
        self.assertEqual([r["round"] for r in guide["apply_rounds"]], [1, 2, 3])
        self.assertIn(f"1회차 {y}-01-04~{y}-01-22", guide["apply_note"])
        self.assertIn(f"3회차 {y}-09-01~{y}-09-17", guide["apply_note"])

    def test_short_period_with_round_words_is_not_rewritten(self):
        notice = "제1회 | 2026. 12. 17. ∼ 2026. 12. 24.\n"
        guide = refine.build_guide(
            program(apply_start="2026-12-17", apply_end="2026-12-24", attachment_text=f"[공고문.hwp]\n{notice}")
        )
        self.assertEqual(guide["apply_end"], "2026-12-24", "120일을 넘지 않으면 회차로 다시 잡지 않는다")
        self.assertNotIn("apply_rounds", guide)

    def test_deadline_time_from_period_line_when_api_empty(self):
        notice = "○ 신청기간 : 2026. 12. 17.(금) ∼ 12. 24.(목) 17:00까지\n"
        guide = refine.build_guide(
            program(apply_start="", apply_end="", attachment_text=f"[공고문.hwp]\n{notice}")
        )
        self.assertEqual(guide["apply_end"], "2026-12-24")
        self.assertEqual(guide["deadline_time"], "17:00")
        self.assertEqual(guide["apply_note"], "17:00 마감")

    def test_deadline_time_from_attachment_when_api_has_dates(self):
        notice = "□ 접수기간: 2026. 12. 14.(월) ∼ 2027. 1. 8.(금), 13:00까지\n"
        guide = refine.build_guide(
            program(
                apply_start="2026-12-14",
                apply_end="2027-01-08",
                attachment_text=f"[공고문.hwp]\n{notice}",
            )
        )
        self.assertEqual(guide["deadline_time"], "13:00")
        self.assertIn("13:00 마감", guide["apply_note"])

    def test_phone_hours_are_not_a_deadline_time(self):
        notice = "○ 신청기간: 2026. 12. 17. ~ 12. 24.\n○ 문의처: 02-000-0000 (평일 09:00~18:00)\n"
        guide = refine.build_guide(
            program(apply_start="2026-12-17", apply_end="2026-12-24", attachment_text=f"[공고문.hwp]\n{notice}")
        )
        self.assertEqual(guide["deadline_time"], "")

    def test_deadline_time_is_copied_to_extra(self):
        notice = "○ 신청기간 : 2026. 12. 17.(금) ∼ 12. 24.(목) 17:00까지\n"
        rows = pipeline.refine_items(
            [program(apply_start="2026-12-17", apply_end="2026-12-24", attachment_text=f"[공고문.hwp]\n{notice}")]
        )
        self.assertEqual(rows[0]["extra"]["deadline_time"], "17:00")
        self.assertEqual(rows[0]["guide"]["deadline_time"], "17:00")


class LabelAndDocumentNoiseTest(unittest.TestCase):
    """지원 대상 라벨 조각·서류 칸 유의사항 혼입 정리(2026-12-06)."""

    def test_target_label_fragment_is_dropped(self):
        notice = (
            "지원대상\n"
            "○ 지원 대상․상품 : ｢ 소상공인기본법｣\n"
            "○ 소상공인기본법 제2조에 따른 소상공인 및 소상공인 상품을 취급하는 사업자\n"
        )
        guide = refine.build_guide(program(attachment_text=f"[공고문.hwp]\n{notice}"))
        joined = " ".join(guide["targets"])
        self.assertNotIn("사 업 명", joined)
        self.assertNotIn("｢", joined)
        self.assertIn("소상공인 상품을 취급하는 사업자", joined)

    def test_documents_drop_cautions_and_use_submission_label(self):
        notice = (
            "제출서류\n"
            "○ (제출서류) 사업자등록증명원, 소상공인확인서, 납세증명서\n"
            "유의사항\n"
            "○ 제출 서류의 내용을 허위로 기재한 경우 선정 취소\n"
            "○ 제출 서류 미제출 또는 미비 시 심사 대상에서 제외\n"
            "○ 제출 방식 : 판판대로 홈페이지에서 온라인 제출\n"
        )
        guide = refine.build_guide(program(attachment_text=f"[공고문.hwp]\n{notice}"))
        joined = " ".join(guide["documents"])
        self.assertIn("사업자등록증명원", joined)
        self.assertIn("소상공인확인서", joined)
        for noise in ("허위", "미제출", "제출 방식"):
            self.assertNotIn(noise, joined)


class UnitRateLimitTest(unittest.TestCase):
    """단가(1인당·월 임금)를 지원 한도로 올리지 않는다 (2026-12-07 4개 사이트 통합 점검).

    라이브: 사회연대경제 청년 일경험 공고가 '234만원'(참여청년 월 임금), 진주시 단체관광객 공고가
    '8,000원'(1인당 버스임차비)을 '지원 금액'으로 보여 주고 있었다.
    """

    def test_per_person_amount_is_not_a_limit(self):
        notice = (
            "지원내용\n"
            "○ 참여청년 임금 : 월 최대 234만원*(세전), 5개월간 지급\n"
            "○ 기업 운영비 : 월 20만원\n"
        )
        guide = refine.build_guide(program(attachment_text=f"[공고문.hwp]\n{notice}"))
        self.assertNotIn("234만", guide["limit_text"])
        self.assertNotIn("20만", guide["limit_text"])

    def test_per_person_ticket_price_is_not_a_limit(self):
        notice = (
            "지원내용\n"
            "□ 버스임차비 : 한도 내 지원 | 1인 8,000원 | 1박 1인 10,000원\n"
            "□ 포상적 지원금 : 최대 100만원\n"
        )
        guide = refine.build_guide(program(attachment_text=f"[공고문.hwp]\n{notice}"))
        self.assertNotIn("8,000원", guide["limit_text"])
        self.assertIn("100만원", guide["limit_text"])

    def test_per_company_limit_still_wins(self):
        notice = "지원내용\n○ (기업당 최대 100만원) 시설 개선비\n"
        guide = refine.build_guide(program(attachment_text=f"[공고문.hwp]\n{notice}"))
        self.assertEqual(guide["limit_text"], "100만원")


class TargetFileAndLabelTest(unittest.TestCase):
    """지원 대상 칸에 첨부 파일명·다른 칸 라벨이 섞이지 않는다 (2026-12-07)."""

    def test_attachment_file_name_is_not_a_target(self):
        notice = (
            "신청자격\n"
            "○ [[공고문 및 서식]2026년 12월 구미시 중소기업 시설자금 융자지원 계획.hwpx] 2026년 구미시 12월 중소기업 시설자금 융자지원 계획\n"
            "○ 구리시 소재 중소기업\n"
        )
        guide = refine.build_guide(program(attachment_text=f"[공고문.hwp]\n{notice}"))
        joined = " ".join(guide["targets"])
        self.assertNotIn(".hwpx", joined)
        self.assertNotIn("[[", joined)
        self.assertIn("구리시 소재 중소기업", joined)

    def test_other_field_label_is_not_a_target(self):
        notice = "신청자격\n○ 구비서류 — 1. 관광객 시설 이용 확인서 1부. 2. 사업자등록증 사본 1부.\n○ 여행업에 등록된 사업자\n"
        guide = refine.build_guide(program(attachment_text=f"[공고문.hwp]\n{notice}"))
        joined = " ".join(guide["targets"])
        self.assertNotIn("구비서류", joined)
        self.assertIn("여행업에 등록된 사업자", joined)


class ConsultationFieldTargetTest(unittest.TestCase):
    """상담·접수 분야 목록과 연락처는 '지원 대상'이 아니다 (2026-12-14 통합 점검).

    라이브: 127845 소상공인 법률·노무 상담 공고의 지원 대상이
    "법률 부문 : 상가임대차 분쟁, 불공정 거래, 법률 계약서 검토 및 제반 법률 자문 등 소상공인 이메일 접수 (cabeceo@kfme.or.kr)"
    로 나갔다. 상담 분야 목록에 담당자 이메일까지 붙은 값이라 대상이 아니며, 같은 문장이 요약·JSON-LD 로도 나갔다.
    """

    def test_consultation_field_list_is_not_a_target(self):
        notice = (
            "지원대상\n"
            "○ 법률 부문 : 상가임대차 분쟁, 불공정 거래, 법률 계약서 검토 및 제반 법률 자문 등 소상공인 이메일 접수 (cabeceo@kfme.or.kr)\n"
            "○ 소상공인기본법 제2조에 따른 소상공인\n"
        )
        guide = refine.build_guide(program(attachment_text=f"[공고문.hwp]\n{notice}"))
        joined = " ".join(guide["targets"])
        self.assertNotIn("@", joined)
        self.assertNotIn("부문 :", joined)
        self.assertIn("소상공인기본법 제2조에 따른 소상공인", joined)

    def test_receipt_tail_alone_is_not_a_target(self):
        notice = "신청자격\n○ 관내 사업자등록을 마친 소상공인 이메일 접수\n"
        guide = refine.build_guide(program(attachment_text=f"[공고문.hwp]\n{notice}"))
        self.assertNotIn("이메일 접수", " ".join(guide["targets"]))


class DocumentNoiseTest(unittest.TestCase):
    """서류 체크리스트에 머리말·서식 입력칸·조건문이 올라가지 않는다 (2026-12-07)."""

    def test_header_and_condition_sentence_are_dropped(self):
        notice = (
            "제출서류\n"
            "□ ⦁ 융자일로부터 1년 이내에 사업을 완료하고 완료일로부터 1월 이내 사업 완료보고서[별지 제4호 서식] 제출\n"
            "□ 구비서류\n"
            "□ 사업자등록번호 — 법인등록번호\n"
            "□ 구미시 중소기업시설자금 융자신청서\n"
        )
        guide = refine.build_guide(program(attachment_text=f"[공고문.hwp]\n{notice}"))
        joined = " ".join(guide["documents"])
        self.assertIn("융자신청서", joined)
        self.assertNotIn("구비서류", joined)
        self.assertNotIn("융자일로부터", joined)
        self.assertNotIn("법인등록번호", joined)


class CostLabelLimitTest(unittest.TestCase):
    """비용·분담금·총사업비를 지원 한도로 올리지 않는다 (2026-12-10 통합 점검).

    라이브: 삼척 '월 사무관리비 50만원'(실제 1,000만원), 경남 '기업부담금 167만원'(월 120만원),
    하동 '총사업비 140억원'(실제 기업당 6억원)이 카드의 '지원 금액'으로 나갔다.
    """

    def test_monthly_admin_cost_is_not_a_limit(self):
        notice = (
            "지원내용\n"
            "○ 월 사무관리비 50만원, 지원금은 기업당 최대 1,000만원\n"
        )
        guide = refine.build_guide(program(attachment_text=f"[공고문.hwp]\n{notice}"))
        self.assertEqual(guide["limit_text"], "1,000만원")

    def test_company_share_is_not_a_limit(self):
        notice = "지원내용\n○ 기업부담금 167만원, 지원금은 월 120만원\n"
        guide = refine.build_guide(program(attachment_text=f"[공고문.hwp]\n{notice}"))
        self.assertEqual(guide["limit_text"], "120만원")

    def test_total_project_cost_is_not_a_limit(self):
        notice = "지원내용\n○ 총사업비 140억원, 기업당 지원 한도 6억원\n"
        guide = refine.build_guide(program(attachment_text=f"[공고문.hwp]\n{notice}"))
        self.assertEqual(guide["limit_text"], "6억원")

    def test_cost_only_line_leaves_limit_empty(self):
        # 한도가 없으면 '공고 확인'으로 비워 두는 것이 맞다 — 비용을 한도로 쓰지 않는다
        notice = "사업개요\n○ 월 사무관리비 50만원\n"
        guide = refine.build_guide(program(attachment_text=f"[공고문.hwp]\n{notice}"))
        self.assertEqual(guide["limit_text"], "")

    def test_limit_labeled_amount_is_a_limit_even_when_the_same_value_is_a_budget(self):
        """같은 금액이 총사업비로도 적힌 공고 — '한도' 라벨이 붙은 곳은 받는 돈이다(2026-12-15).

        라이브 128340: 「(주민창업) 연 50,000천 원 한도 지원」 + 「총사업비: 5,000만원」.
        """
        notice = "지원내용\n○ 총사업비: 5,000만원(부가세 포함)\n○ (주민창업) 연 50,000천 원 한도 지원\n"
        guide = refine.build_guide(program(attachment_text=f"[공고문.hwp]\n{notice}"))
        self.assertIn("5,000만원", guide["limit_text"])

    def test_example_table_amount_is_not_a_limit(self):
        """'(예시) 5,500만원(공급가액 5,000만원+부가세)' 는 계산 예시다 — 한도 칸에 쓰지 않는다(2026-12-15)."""
        notice = "지원내용\n○ 총사업비(예시) | (예시) 5,500만원(공급가액 5,000만원+부가세)\n"
        guide = refine.build_guide(program(attachment_text=f"[공고문.hwp]\n{notice}"))
        self.assertEqual(guide["limit_text"], "")


class Audit1222Test(unittest.TestCase):
    """2026-12-22 점검 — 상시만 적은 신청기간, 날짜 없는 마감 시각 문형."""

    def test_always_only_period_without_dates_is_always(self):
        """128443 한국교통안전공단 — 공고문 `ㅇ 신청기간 상시 :` 만 있고 날짜가 없다."""
        notice = (
            "ㅇ 신청방법 기술 목록 붙임 을 참조하여 신청 : [ ]\n"
            "ㅇ 신청기간 상시 : \n"
            "ㅇ 신청서류 총 종의 서류 필수적 신청 : 4\n"
        )
        guide = refine.build_guide(
            program(apply_start="", apply_end="", attachment_text=f"[공고문.hwp]\n{notice}")
        )
        self.assertEqual(guide["apply_status"], "always")
        self.assertEqual(guide["apply_note"], "상시 접수")

    def test_deadline_hour_until_pattern(self):
        """128453 대구 동구 — `접수마감일 18시까지` → 18:00."""
        notice = (
            "❍ 접수마감일 18시까지 접수처 전자메일에 수신된 서류에 한하여 접수함\n"
            "❍ 접수기간 : 2026. 12. 17.(목) ~ 2027. 1. 4.(월)\n"
        )
        guide = refine.build_guide(
            program(apply_start="2026-12-17", apply_end="2027-01-04", attachment_text=f"[공고문.hwp]\n{notice}")
        )
        self.assertEqual(guide["deadline_time"], "18:00")
        self.assertIn("18:00 마감", guide["apply_note"])

    def test_deadline_before_clause_pattern(self):
        """128402 전남 HDPE — `접수마감일 17:00 이후 전자접수가 마감되므로` → 17:00."""
        notice = (
            "ㅇ (접수기간) ‘26. 12. 14. ~ ’26. 12. 29.\n"
            " - 접수마감일 17:00 이후 전자접수가 마감되므로 마감시간 준수 \n"
        )
        guide = refine.build_guide(
            program(apply_start="2026-12-14", apply_end="2026-12-29", attachment_text=f"[공고문.hwp]\n{notice}")
        )
        self.assertEqual(guide["deadline_time"], "17:00")

    def test_deadline_time_range_after_end_date(self):
        """128321 인천 마을기업 — `2026. 12. 23.(수), 09:00 ~ 18:00` → 끝 시각 18:00."""
        notice = "◯ 접수기간 : 2026. 12. 21.(월) ~ 2026. 12. 23.(수), 09:00 ~ 18:00\n"
        guide = refine.build_guide(
            program(apply_start="2026-12-21", apply_end="2026-12-23", attachment_text=f"[공고문.hwp]\n{notice}")
        )
        self.assertEqual(guide["deadline_time"], "18:00")

    def test_phone_hours_still_not_a_deadline_time(self):
        notice = "○ 신청기간: 2026. 12. 17. ~ 12. 24.\n○ 문의처: 02-000-0000 (평일 09:00~18:00)\n"
        guide = refine.build_guide(
            program(apply_start="2026-12-17", apply_end="2026-12-24", attachment_text=f"[공고문.hwp]\n{notice}")
        )
        self.assertEqual(guide["deadline_time"], "")
