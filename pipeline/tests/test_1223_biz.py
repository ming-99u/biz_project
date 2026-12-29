"""2026-12-23 점검 — 교원모아처럼 비즈모아도: 스냅샷 해설 내부 칸 선제 트림 · PDF 발췌 뒤섞임 · 128322 시작일."""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import ai_refine, quality, refine  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[1]

# 128485 (산업 패키지 바우처) · 128484 (긴급대응바우처 1차) 의 pypdf 발췌 첫 줄들 (2026-12-23 라이브)
GARBLED_128485 = (
    "- 1 -\n"
    "산업통상부 공고 제 호2026-757\n"
    "년도 수출지원기반활용사업 참여기업 모집공고2027\n"
    "산업통상부 소관 산업 패키지 바우처( ( ) )\n"
    "중소 중견기업의 해외진출 경쟁력 강화를 위한\n"
    "소 중견 기업이 자사의 업종 수출역량 애로 상황에 맞춰 수출\n"
    "지원 서비스를 자유롭게 선택하여 이용함으로써 수출시장 다변화\n"
)
GARBLED_128484 = (
    "산업통상부 소관 긴급대응바우처 차( 1 )\n"
    "중소 중견기업의 통상 애로 해소 지원을 위한 산업통상부 긴급\n"
    "대응바우처 차 참여기업 모집 계획을 다음과 같이 공고합니다\n"
    "이 사업은 수출기업의 통상 애로 해소를 지원합니다.\n"
)


def _active_row(index: int, status: str = "open") -> dict:
    """활성 글 — sections·forms·quality·evidence(해설 내부 칸)가 남아 있는 상태."""
    return {
        "id": f"s:{status}{index}",
        "name": "공고",
        "status": status,
        "apply_end": "2099-12-31" if status == "open" else "2026-01-01",
        "hashtags": ["소상공인", "자금"],
        "attachments": [{"name": "공고문.pdf", "url": "https://example.test/a.pdf"}],
        "guide": {
            "headline": "해설",
            "guide_text": "나" * 300,
            "limit_text": "최대 2억원",
            "attachment_summary": "요약 문장입니다.",
            "targets": ["중소기업"],
            "sections": [{"title": "사업 개요", "lines": ["가" * 400]} for _ in range(3)],
            "quality": {"ok": True, "filled": 5, "attachment_chars": 4000},
            "evidence": ["다" * 200, "라" * 200],
            "forms": [{"name": "신청서.hwp", "url": "https://example.test/a.hwp"}],
        },
    }


class SnapshotPreemptiveHeavyDropTest(unittest.TestCase):
    """상한과 무관하게 해설 내부 칸(sections·forms→hasForms·quality·evidence)을 전 행에 먼저 던다."""

    def test_active_rows_lose_heavy_fields_even_when_under_budget(self):
        rows = [_active_row(i) for i in range(5)] + [_active_row(i, "closed") for i in range(3)]
        before = ai_refine.snapshot_bytes(rows)
        trimmed, note = ai_refine.trim_snapshot(rows, budget=before * 10)  # 예산 여유가 아주 커도
        self.assertIn("해설 내부 칸 8건 뺌", note)
        for row in trimmed:
            guide = row["guide"]
            for key in ("sections", "quality", "evidence", "forms"):
                self.assertNotIn(key, guide)
            self.assertTrue(guide.get("hasForms"), "forms 는 hasForms 불리언으로 남긴다")
            # 목록·카드·상세 폴백이 쓰는 필수 칸은 그대로
            if row["status"] == "closed":
                # 2026-12-29: 마감 행의 해설 본문은 선제 단계에서 던진다
                self.assertNotIn("guide_text", guide, "마감 행 guide_text 는 선제로 뺀다")
            else:
                self.assertEqual(guide["guide_text"], "나" * 300)
            self.assertEqual(guide["headline"], "해설")
            self.assertEqual(guide["limit_text"], "최대 2억원")
            self.assertEqual(row["hashtags"], ["소상공인", "자금"])
            if row["status"] == "closed":
                # 2026-12-27: 마감 행은 첨부 목록을 예산과 무관하게 먼저 던진다
                self.assertNotIn("attachments", row)
            else:
                self.assertEqual(row["attachments"][0]["name"], "공고문.pdf")
                # 2026-12-27: 활성 행은 guide.attachment_summary 를 예산과 무관하게 먼저 던진다
                self.assertNotIn("attachment_summary", guide)
        self.assertEqual(len(trimmed), len(rows), "행 수는 그대로")
        self.assertLess(ai_refine.snapshot_bytes(trimmed), before, "실제로 파일이 줄어든다")

    def test_trim_under_budget_still_keeps_guide_text(self):
        rows = [_active_row(i) for i in range(10)]
        before = ai_refine.snapshot_bytes(rows)
        trimmed, note = ai_refine.trim_snapshot(rows, budget=before - 1_500)
        self.assertLessEqual(ai_refine.snapshot_bytes(trimmed), before - 1_500)
        self.assertTrue(all(r["guide"].get("guide_text") for r in trimmed), f"해설 본문 보존: {note}")


class PdfExcerptScrambledTest(unittest.TestCase):
    """128485·128484 PDF 발췌 뒤섞인 줄(연도 붙음·빈 괄호·숫자 위치)은 보여 주지 않는다."""

    def test_scrambled_lines_are_detected(self):
        for line in (
            "년도 수출지원기반활용사업 참여기업 모집공고2027",
            "산업통상부 소관 산업 패키지 바우처( ( ) )",
            "산업통상부 소관 긴급대응바우처 차( 1 )",
            "산업통상부 공고 제 호2026-756",
            "소 중견 기업이 자사의 업종 수출역량 애로 상황에 맞춰 수출",
        ):
            self.assertTrue(quality.scrambled_line(line), line)
        for line in (
            "지원 서비스를 자유롭게 선택하여 이용함으로써 수출시장 다변화",
            "이 사업은 수출기업의 통상 애로 해소를 지원합니다.",
            "대응바우처 차 참여기업 모집 계획을 다음과 같이 공고합니다",
        ):
            self.assertFalse(quality.scrambled_line(line), line)

    def test_display_lines_skips_scrambled_lines(self):
        lines = quality.display_lines(GARBLED_128485)
        self.assertNotIn("년도 수출지원기반활용사업 참여기업 모집공고2027", lines)
        self.assertFalse(any("( ( ) )" in line for line in lines))
        self.assertIn("중소 중견기업의 해외진출 경쟁력 강화를 위한", lines)
        self.assertIn("지원 서비스를 자유롭게 선택하여 이용함으로써 수출시장 다변화", lines)
        for text in (GARBLED_128485, GARBLED_128484):
            self.assertEqual(quality.excerpt_problems(text), [], "걸러 낸 뒤에는 발췌 문제로 막지 않는다")

    def test_clean_lines_before_are_untouched(self):
        lines = quality.display_lines(GARBLED_128484)
        self.assertFalse(any("차( 1 )" in line for line in lines))
        self.assertIn("이 사업은 수출기업의 통상 애로 해소를 지원합니다.", lines)


class WiderAnnouncementStartTest(unittest.TestCase):
    """128322 인천 예비마을기업 — 접수기간 줄이 시작일만 적어 카드가 12.21~12.23 으로 좁아졌다."""

    TEXT = (
        "◯ 공모기간 : 2026. 12. 9.(수) ~ 2026. 12. 23.(수) [14일]\n"
        "◯ 접수기간 : 2026. 12. 21.(월)\n"
        "◯ 접수처 : 소재지 관할 군·구\n"
    )

    def test_wider_announcement_start_is_used(self):
        guide = {"apply_start": "2026-12-21", "apply_end": "2026-12-23", "apply_note": ""}
        out = refine.normalize_period(guide, text=self.TEXT)
        self.assertEqual(out["apply_start"], "2026-12-09")
        self.assertEqual(out["apply_end"], "2026-12-23", "끝 날짜는 그대로")
        self.assertIn("공모기간 시작일 2026-12-09", out["apply_note"])

    def test_no_change_without_wider_period(self):
        guide = {"apply_start": "2026-12-21", "apply_end": "2026-12-23", "apply_note": ""}
        out = refine.normalize_period(guide, text="◯ 접수기간 : 2026. 12. 21.(월)\n")
        self.assertEqual(out["apply_start"], "2026-12-21")

    def test_no_change_when_end_differs(self):
        text = "◯ 공모기간 : 2026. 12. 9. ~ 2026. 12. 30.\n◯ 접수기간 : 2026. 12. 21.(월)"
        guide = {"apply_start": "2026-12-21", "apply_end": "2026-12-23", "apply_note": ""}
        out = refine.normalize_period(guide, text=text)
        self.assertEqual(out["apply_start"], "2026-12-21", "끝이 다른 공모기간은 가져오지 않는다")


class FixSqlRecordTest(unittest.TestCase):
    def test_fix_sql_exists_and_is_guarded(self):
        sql = (ROOT / "tools" / "fix_1223_biz_128322.sql").read_text(encoding="utf-8")
        self.assertIn("'bizinfo:PBLN_000000000128322'", sql)
        self.assertIn("apply_start = '2026-12-09'", sql)
        self.assertIn("AND apply_start = '2026-12-21'", sql)


if __name__ == "__main__":
    unittest.main()
