"""2026-12-27 점검 — 스냅샷 선제 경량화 · export_pending 트림 행 제외 · 소상공인 무관 키워드 3개.

* 스냅샷 여유 71,001B(3.2%) — 예산과 무관하게 ① 마감 행 attachments ② 마감 행 summary 100자 축약
  ③ 활성 행 guide.attachment_summary 를 먼저 던져 여유를 36만B(16%)로 넓힌다. documents·hashtags 는 남긴다.
* apply-refined 대기열의 트림 스냅샷 행(bucket 1)이 needs_refine() 때문에 늘 후보로 올라와 --limit 창을 채웠다
  → export_pending 에서 bucket 1 을 아예 뺀다.
* selection.py OUT_OF_SCOPE_KEYWORDS: 농업기술보급 · 분산에너지 특화지역 · 농산물 유통분야 (공동영농은 제외).
"""

from __future__ import annotations

import datetime as dt
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import ai_refine, pipeline, selection  # noqa: E402


def _snapshot_row(index: int, status: str, *, end: str) -> dict:
    return {
        "id": f"bizinfo:{status}{index}",
        "name": f"공고 {index}",
        "status": status,
        "apply_end": end,
        "summary": "가" * 250 if index % 2 == 0 else "짧은 요약",
        "attachments": [{"name": "공고문.hwp", "url": "https://example.test/a.hwp"}],
        "hashtags": ["소상공인", "자금"],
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


class SnapshotPreTrimWindowTest(unittest.TestCase):
    def test_pre_trim_runs_even_with_huge_budget(self):
        rows = [_snapshot_row(i, "closed", end="2026-01-01") for i in range(4)] + [
            _snapshot_row(i, "open", end="2099-12-31") for i in range(4)
        ]
        before = ai_refine.snapshot_bytes(rows)
        trimmed, note = ai_refine.trim_snapshot(rows, budget=before * 10)  # 예산 여유가 아주 커도
        self.assertIn("마감 글 첨부·긴 요약 4건 뺌", note)
        self.assertIn("활성 글 첨부 요약 4건 뺌", note)
        closed = [r for r in trimmed if r["status"] == "closed"]
        active = [r for r in trimmed if r["status"] == "open"]
        for row in closed:
            self.assertNotIn("attachments", row, "마감 행 attachments 제거")
            self.assertLessEqual(len(row["summary"]), ai_refine._CLOSED_SUMMARY_CHARS)
            self.assertEqual(row["hashtags"], ["소상공인", "자금"], "해시태그는 남긴다(무관 공고 판정)")
            self.assertNotIn("guide_text", row["guide"], "2026-12-29: 마감 행 해설 본문은 선제로 던진다")
            self.assertTrue(row["guide"].get("headline"), "마감 행 headline 은 남긴다")
        # 100자 이하의 짧은 요약은 그대로
        self.assertEqual(closed[1]["summary"], "짧은 요약")
        self.assertEqual(len(closed[0]["summary"]), ai_refine._CLOSED_SUMMARY_CHARS)
        for row in active:
            guide = row["guide"]
            self.assertEqual(guide.get("documents"), ["사업자등록증명"], "서류 배지가 읽는 documents 는 남긴다")
            self.assertEqual(row["attachments"][0]["name"], "공고문.hwp", "활성 행 attachments 는 남긴다")
            self.assertNotIn("attachment_summary", guide, "활성 행 guide.attachment_summary 제거")
            # 2026-12-28: 활성 행 targets·pitfalls·exclusions 도 예산과 무관하게 먼저 던다(test_1228_biz.py)
            self.assertNotIn("targets", guide)
            self.assertNotIn("pitfalls", guide)
            self.assertNotIn("exclusions", guide)
        self.assertLess(ai_refine.snapshot_bytes(trimmed), before)
        self.assertEqual(len(trimmed), len(rows), "행 수는 그대로")


def _queue_row(source_id: str, *, views: int, guide: dict | None) -> dict:
    row = {
        "id": f"bizinfo:PBLN_{source_id}",
        "source_id": source_id,
        "name": f"공고 {source_id}",
        "status": "open",
        "apply_end": "2099-12-31",
        "views": views,
        "attachment_hash": "att-" + source_id,
        "content_hash": "hash-" + source_id,
    }
    if guide is not None:
        row["guide"] = guide
    return row


class ExportPendingTrimmedWindowTest(unittest.TestCase):
    TRIMMED = {"headline": "스냅샷 해설"}  # 스냅샷 트림 행 — quality·attachment_hash 가 없다
    PUBLISHABLE = {"headline": "검증 통과", "attachment_hash": "att-Q1", "quality": {"ok": True}}
    REJECTED = {"headline": "검증 미달", "attachment_hash": "att-R1", "quality": {"ok": False, "problems": ["한도 없음"]}}

    def test_trimmed_rows_do_not_fill_the_window(self):
        rows = [_queue_row(f"S{i}", views=900 - i, guide=self.TRIMMED) for i in range(30)]
        rows += [_queue_row("Q1", views=5, guide=self.PUBLISHABLE), _queue_row("N1", views=1, guide=None)]
        # 스냅샷 행은 needs_refine() 이 True(attachment_hash 없음)지만 bucket 1 이라 창에서 빠진다
        for only_missing in (True, False):
            picked = pipeline.export_pending(rows, limit=200, only_missing=only_missing, today=dt.date(2026, 12, 27))
            ids = [item["source_id"] for item in picked]
            self.assertNotIn("S0", ids, f"only_missing={only_missing}")
            if only_missing:
                self.assertEqual(ids, ["N1"], "해설 없는 새 행만 남는다")
            else:
                self.assertEqual(ids, ["Q1", "N1"], "검증 통과 행과 새 행만 남는다")

    def test_rejected_queue_row_is_also_excluded(self):
        rows = [_queue_row("R1", views=50, guide=self.REJECTED), _queue_row("N1", views=1, guide=None)]
        picked = pipeline.export_pending(rows, limit=200, only_missing=False, today=dt.date(2026, 12, 27))
        self.assertEqual([item["source_id"] for item in picked], ["N1"])


class OutOfScopeKeywordTest(unittest.TestCase):
    def test_new_agriculture_energy_keywords_are_out_of_scope(self):
        for name, topic in (
            ("[전남광주] 여수시 2027년 농업기술보급 시범사업 신청 공고", "농업기술보급"),
            ("[경남] 진주시 2027년 농산물 유통분야 지원사업 추진계획 공고", "농산물 유통분야"),
            ("2026년 3차 AI 기반 분산에너지 특화지역 지원 사업 공고", "분산에너지 특화지역"),
        ):
            row = {"name": name, "target": "", "hashtags": [], "subcategory": ""}
            self.assertEqual(selection.out_of_scope_reason(row), topic, name)
            self.assertTrue(selection.is_out_of_scope(row))
            # 대상 칸에 '농업인'이 있어도 여전히 무관 공고로 본다
            self.assertTrue(selection.is_out_of_scope({**row, "target": "농업인"}), name)

    def test_shared_spaces_do_not_drop_public_notices(self):
        # 공동영농은 공개 128370(2027년 공동영농 확산지원)이 함께 빠지므로 넣지 않는다
        self.assertNotIn("공동영농", selection.OUT_OF_SCOPE_KEYWORDS)
        self.assertFalse(selection.is_out_of_scope({"name": "[충남] 2027년 공동영농 확산지원 사업 공고", "hashtags": []}))
        # `농산물 유통`·`분산에너지` 만으로는 공개 공고(128110 공주시 유통시설, 127418)를 거르지 않는다
        self.assertFalse(selection.is_out_of_scope({"name": "[충남] 공주시 농산물 유통시설 현대화 지원 공고", "hashtags": []}))
        self.assertFalse(selection.is_out_of_scope({"name": "분산에너지 활성화 특별법 시행 안내", "hashtags": []}))
        # 소상공인 낱말이 있으면 남긴다
        self.assertFalse(selection.is_out_of_scope({"name": "소상공인 농산물 유통분야 판로 지원", "hashtags": []}))

    def test_web_filter_has_the_same_words(self):
        source = (pathlib.Path(__file__).resolve().parents[2] / "web" / "lib" / "program-filter.ts").read_text(
            encoding="utf-8"
        )
        for word in ("농업기술보급", "분산에너지 특화지역", "농산물 유통분야"):
            self.assertIn(f'"{word}"', source)
        self.assertNotIn('"공동영농"', source)


if __name__ == "__main__":
    unittest.main()
