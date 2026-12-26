"""2차 가공 검증·공개 게이트 — '수집 후 바로 공개하지 않는다'를 지키는지."""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import pipeline, quality, refine  # noqa: E402

NOTICE = """2026년 소상공인 시설개선 자금 지원 공고

사업개요
○ 신청기간: 2026. 12. 1. ~ 2026. 12. 20.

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

유의사항
※ 예산 소진 시 조기 마감될 수 있습니다.
※ 허위 서류 제출 시 지원금 환수 및 참여 제한됩니다.

문의처
○ 소상공인지원센터 02-000-0000 (평일 09:00~18:00)
"""


def program(**overrides):
    base = {
        "id": "bizinfo:PBLN_TEST",
        "source": "bizinfo",
        "source_id": "PBLN_TEST",
        "name": "2026년 소상공인 시설개선 자금 지원 공고",
        "url": "https://www.bizinfo.go.kr/a",
        "category": "금융",
        "region": "전국",
        "provider": "중소벤처기업부",
        "summary": "소상공인 시설 교체 비용을 낮은 금리로 지원합니다.",
        "apply_start": "2026-12-01",
        "apply_end": "2099-12-31",  # 시험이 오늘 날짜에 따라 마감으로 바뀌지 않게 먼 날짜
        "status": "open",
        "views": 7,
        "hashtags": [],
        "attachments": [{"name": "공고문.hwp", "url": "https://www.bizinfo.go.kr/a.hwp"}],
        "attachment_text": "[공고문.hwp]\n" + NOTICE,
        "attachment_meta": [{"name": "공고문.hwp", "chars": len(NOTICE)}],
        "attachment_hash": "att-1",
        "content_hash": "hash-1",
        "extra": {},
    }
    base.update(overrides)
    return base


class CheckTest(unittest.TestCase):
    def test_read_notice_is_publishable(self):
        guide = refine.build_guide(program())
        self.assertTrue(guide["quality"]["ok"], guide["quality"]["problems"])
        self.assertTrue(quality.publishable(guide))

    def test_notice_only_is_held_back(self):
        """첨부를 못 읽었으면 공개하지 않는다 — 화면이 '공고 확인'만 늘어놓는 글을 올리지 않는다."""
        guide = refine.build_guide(
            program(attachment_text="", attachment_meta=[], summary="관내 중소기업의 입점을 지원합니다.")
        )
        self.assertFalse(guide["quality"]["ok"])
        self.assertFalse(quality.publishable(guide))
        self.assertIn("첨부", quality.pending_reason(guide))

    def test_missing_quality_is_not_publishable(self):
        self.assertFalse(quality.publishable({"headline": "요약"}))
        self.assertFalse(quality.publishable(None))

    def test_long_headline_is_a_problem(self):
        guide = refine.build_guide(program())
        guide["headline"] = "가" * 200
        self.assertFalse(quality.check(guide)["ok"])

    def test_html_and_markdown_are_problems(self):
        guide = refine.build_guide(program())
        guide["pitfalls"] = ["<b>예산</b> 소진 시 마감"]
        self.assertFalse(quality.check(guide)["ok"])
        guide["pitfalls"] = ["**중복** 지원 불가"]
        self.assertFalse(quality.check(guide)["ok"])

    def test_footnote_asterisks_are_not_markup(self):
        """공고문 각주(`기업**`, `완료기술*을`)는 마크다운이 아니다 — 2026-12-04 오탐으로 5건이 막혔다."""
        guide = refine.build_guide(program())
        guide["targets"] = [
            "국내 제조기업 중 '중간1' 이상 스마트공장 구축기업** 또는 수준확인기업***",
            "접수마감일 기준 5년 이내 연구개발사업 완료기술*을 사업화한** 제품 보유기업",
        ]
        guide["pitfalls"] = ["지원금의 지급목적과 다른 용도로 사용한 경우 환수 ** 예산부족 시 중단"]
        guide["attachment_summary"] = "대상 오송 소재기업으로 바이오헬스** 관련 중견·중소기업"
        checked = quality.check(guide, attachment_chars=5000)
        self.assertNotIn("targets 항목에 HTML·마크다운 기호", checked["problems"])
        self.assertNotIn("pitfalls 항목에 HTML·마크다운 기호", checked["problems"])
        self.assertNotIn("attachment_summary 에 HTML·마크다운 기호", checked["problems"])
        self.assertTrue(checked["ok"], checked["problems"])

    def test_markdown_bullet_is_still_a_problem(self):
        guide = refine.build_guide(program())
        guide["documents"] = ["** 제출서류 목록은 아래와 같습니다"]
        self.assertFalse(quality.check(guide)["ok"])

    def test_non_https_form_is_a_problem(self):
        guide = refine.build_guide(program())
        guide["forms"] = [{"name": "신청서.hwp", "url": "http://www.bizinfo.go.kr/a.hwp"}]
        self.assertFalse(quality.check(guide)["ok"])

    def test_third_person_review_is_a_problem(self):
        guide = refine.build_guide(program())
        guide["reviews"] = [
            {
                "summary": "서류를 캡처로 냈다가 보완을 요청받았어요.",
                "headline": "캡처로 냈다가 보완",
                "site": "네이버 블로그",
                "url": "https://blog.naver.com/a/1",
                "date": "2026-05",
            }
        ]
        self.assertTrue(quality.check(guide)["ok"], "규격에 맞는 후기는 통과해야 한다")
        guide["reviews"][0]["summary"] = "서류를 캡처로 냈다가 보완을 요청받았다는 후기예요."
        self.assertFalse(quality.check(guide)["ok"])


class PublishGateTest(unittest.TestCase):
    def test_split_keeps_previously_public_rows(self):
        public_row = pipeline.program_to_row(pipeline.row_to_program(program()), guide=refine.build_guide(program()))
        thin = program(
            id="bizinfo:PBLN_OLD",
            attachment_text="",
            attachment_meta=[],
            summary="관내 중소기업의 입점을 지원합니다.",
        )
        thin_row = pipeline.program_to_row(pipeline.row_to_program(thin), guide=refine.build_guide(thin))
        new_thin = dict(thin_row, id="bizinfo:PBLN_NEW")
        public, pending = pipeline.split_for_publish([public_row, thin_row, new_thin], previously_public={thin_row["id"]})
        self.assertEqual([row["id"] for row in public], [public_row["id"], thin_row["id"]])
        self.assertEqual([row["id"] for row in pending], ["bizinfo:PBLN_NEW"])

    def test_apply_refuses_rows_without_quality(self):
        row = {"id": "bizinfo:A", "guide": {"headline": "요약"}}
        counts = pipeline.apply_refined([row], None, dry_run=True)
        # 2026-12-26: guide 에 quality 칸 자체가 없는 행(스냅샷 트림)은 '검증 미달'이 아니라 skipped_trimmed 로 센다 — 업로드는 여전히 0
        self.assertEqual(counts["skipped_trimmed"], 1)
        self.assertEqual(counts["rejected"], 0)
        self.assertEqual(counts["uploaded"], 0)
        # 검증 기록이 있는데 통과하지 못한 해설은 그대로 rejected
        bad = {"id": "bizinfo:B", "guide": {"headline": "요약", "quality": {"ok": False, "problems": ["짧음"]}}}
        counts = pipeline.apply_refined([bad], None, dry_run=True)
        self.assertEqual(counts["rejected"], 1)
        self.assertEqual(counts["skipped_trimmed"], 0)
        self.assertEqual(counts["uploaded"], 0)

    def test_carry_over_restores_same_attachment_only(self):
        previous_rows = [pipeline.program_to_row(pipeline.row_to_program(program()))]
        kept = pipeline.row_to_program(program())
        kept.attachment_text = ""
        changed = pipeline.row_to_program(program(attachments=[{"name": "새공고문.hwp", "url": "https://x/새.hwp"}]))
        changed.attachment_text = ""
        restored = pipeline.carry_over_attachments([kept, changed], previous_rows)
        self.assertEqual(restored, 1)
        self.assertIn("5,000만원", kept.attachment_text)
        self.assertEqual(changed.attachment_text, "")


if __name__ == "__main__":
    unittest.main()


class FitListsTest(unittest.TestCase):
    """목록 상한 초과는 공고를 버리지 않고 잘라서 공개한다(2026-12-06).

    전에는 제외 11개·서류 13개처럼 살짝 넘기면 공고 전체가 rejected 돼
    마감 당일 공고(128168 김제 수출사다리)가 사이트에서 사라졌다.
    """

    def guide(self, documents=13, exclusions=10):
        return {
            "headline": "2026년 소상공인 수출 지원사업 참여기업 모집",
            "limit_text": "기업당 최대 1,000만원",
            "rate_text": "",
            "targets": ["관내 중소기업"],
            "exclusions": [f"제외 조건 {i}" for i in range(exclusions)],
            "documents": [f"제출서류 {i}" for i in range(documents)],
            "pitfalls": ["예산 소진 시 조기 마감"],
            "attachment_chars": 5000,
        }

    def test_annotate_trims_lists_before_check(self):
        guide = quality.annotate(self.guide())
        self.assertEqual(len(guide["documents"]), 12)
        self.assertEqual(len(guide["exclusions"]), 8)
        self.assertTrue(guide["quality"]["ok"], guide["quality"]["problems"])

    def test_fit_row_clears_only_list_problems(self):
        guide = self.guide()
        guide["quality"] = quality.check(guide)
        self.assertFalse(guide["quality"]["ok"])
        row = {"id": "bizinfo:PBLN_1", "guide": guide, "documents": guide["documents"]}
        notes = quality.fit_row(row)
        self.assertTrue(notes)
        self.assertEqual(len(row["documents"]), 12)
        self.assertTrue(row["guide"]["quality"]["ok"])
        self.assertTrue(quality.publishable(row["guide"]))

    def test_fit_row_keeps_other_problems(self):
        guide = self.guide()
        guide["headline"] = ""  # 다른 규격 위반은 그대로 남는다
        guide["quality"] = quality.check(guide)
        row = {"id": "bizinfo:PBLN_2", "guide": guide}
        quality.fit_row(row)
        self.assertFalse(row["guide"]["quality"]["ok"])
        self.assertTrue(any("headline" in item for item in row["guide"]["quality"]["problems"]))
