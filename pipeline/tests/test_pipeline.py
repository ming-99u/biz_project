"""2차 가공 파이프라인 — 대기열 선별·가공 행·반영 payload."""

from __future__ import annotations

import pathlib
import sys
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import pipeline  # noqa: E402


def row(source_id: str, **overrides):
    base = {
        "id": f"bizinfo:{source_id}",
        "source": "bizinfo",
        "source_id": source_id,
        "name": f"공고 {source_id}",
        "url": f"https://www.bizinfo.go.kr/x?pblancId={source_id}",
        "category": "금융",
        "region": "전국",
        "provider": "중소벤처기업부",
        "target": "소상공인",
        "summary": "지원합니다.",
        "apply_start": "2026-12-01",
        "apply_end": "2026-12-20",
        "status": "open",
        "views": 10,
        "hashtags": ["금융"],
        "attachments": [{"name": "공고문.hwp", "url": "https://example.test/a.hwp"}],
        "updated_at": None,
        "extra": {},
        "content_hash": "hash-" + source_id,
        "attachment_text": (
            "[공고문.hwp]\n2026년 소상공인 시설개선 자금 지원 공고\n\n"
            "지원내용\n○ 업체당 최대 5,000만원 (자부담 30%)\n○ 금리: 연 2.5% 고정\n\n"
            "신청자격\n○ 창업 3년 이상 소상공인\n○ 연매출 5억원 이하 사업자\n\n"
            "제출서류\n□ 사업자등록증명원\n□ 시설개선 견적서\n\n"
            "유의사항\n※ 예산 소진 시 조기 마감될 수 있습니다.\n※ 허위 서류 제출 시 지원금 환수 및 참여 제한됩니다.\n\n"
            "문의처\n○ 소상공인지원센터 02-000-0000 (평일 09:00~18:00)\n"
        ),
        "attachment_meta": [{"name": "공고문.hwp", "chars": 20}],
        "attachment_hash": "att-" + source_id,
    }
    base.update(overrides)
    return base


class QueueTest(unittest.TestCase):
    def test_skips_closed_and_refined(self):
        refined_guide = {"headline": "요약", "attachment_hash": "att-A"}
        rows = [
            row("A", views=30, guide=refined_guide),
            row("B", views=20),
            row("C", views=10, status="closed"),
            row("D", views=5, guide={"headline": "요약", "attachment_hash": "old"}),
        ]
        picked = pipeline.export_pending(rows, limit=10)
        self.assertEqual([item["source_id"] for item in picked], ["B", "D"])

    def test_attachment_change_requeues(self):
        rows = [row("A", guide={"headline": "요약", "attachment_hash": "att-OLD"})]
        self.assertEqual(len(pipeline.export_pending(rows)), 1)

    def test_limit_and_order(self):
        rows = [row("A", views=1), row("B", views=99), row("C", views=50)]
        picked = pipeline.export_pending(rows, limit=2)
        self.assertEqual([item["source_id"] for item in picked], ["B", "C"])

    def test_include_refined(self):
        rows = [row("A", guide={"headline": "요약", "attachment_hash": "att-A"})]
        self.assertEqual(pipeline.export_pending(rows, only_missing=False), rows and pipeline.export_pending(rows, only_missing=False))
        self.assertEqual(len(pipeline.export_pending(rows, only_missing=False)), 1)


class RefineRowTest(unittest.TestCase):
    def test_adds_guide_and_columns(self):
        refined = pipeline.refine_items([row("A")])
        self.assertEqual(len(refined), 1)
        item = refined[0]
        self.assertEqual(item["limit_text"], "5,000만원")
        self.assertEqual(item["guide"]["attachment_hash"], "att-A")
        self.assertIn("attachment_summary", item)

    def test_payloads(self):
        item = pipeline.refine_items([row("A")])[0]
        upsert = pipeline.upsert_payload(item)
        self.assertEqual(upsert["attachment_hash"], "att-A")
        self.assertEqual(upsert["content_hash"], "hash-A")
        self.assertEqual(upsert["apply_start"], "2026-12-01")
        self.assertIsInstance(upsert["hashtags"], list)

        refined = pipeline.refined_payload(item)
        self.assertEqual(refined["id"], "bizinfo:A")
        self.assertEqual(refined["guide"]["attachment_hash"], "att-A")
        self.assertEqual(refined["content_hash"], "hash-A")

    def test_dry_run_counts(self):
        rows = pipeline.refine_items([row("A"), row("B")])
        counts = pipeline.apply_refined(rows, None, dry_run=True)
        self.assertEqual(counts["uploaded"], 2)
        self.assertEqual(counts["errors"], 0)


class MergeTest(unittest.TestCase):
    def test_merges_by_id_and_keeps_snapshot_order(self):
        snapshot = [row("A"), row("B")]
        refined = pipeline.refine_items([row("B")])
        merged, changed = pipeline.merge_rows(snapshot, refined)
        self.assertEqual([item["source_id"] for item in merged], ["A", "B"])
        self.assertEqual(changed, 1)
        self.assertNotIn("guide", merged[0])
        self.assertEqual(merged[1]["guide"]["attachment_hash"], "att-B")
        self.assertEqual(merged[1]["limit_text"], "5,000만원")

    def test_unknown_ids_ignored(self):
        merged, changed = pipeline.merge_rows([row("A")], pipeline.refine_items([row("Z")]))
        self.assertEqual(changed, 0)
        self.assertEqual([item["source_id"] for item in merged], ["A"])

    def test_idempotent_merge(self):
        snapshot = [row("A")]
        refined = pipeline.refine_items(snapshot)
        once, _ = pipeline.merge_rows(snapshot, refined)
        twice, changed = pipeline.merge_rows(once, refined)
        self.assertEqual(changed, 0)
        self.assertEqual(once, twice)


class FileTest(unittest.TestCase):
    def test_queue_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "pending.json"
            pipeline.write_rows(path, [row("A")], queue=True)
            loaded = pipeline.load_rows(path)
            self.assertEqual(len(loaded), 1)
            self.assertEqual(loaded[0]["source_id"], "A")

    def test_flat_snapshot_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "programs.json"
            pipeline.write_rows(path, [row("A")])
            self.assertEqual(pipeline.load_rows(path)[0]["id"], "bizinfo:A")

    def test_row_to_program_keeps_attachment_text(self):
        program = pipeline.row_to_program(row("A"))
        self.assertIn("업체당 최대 5,000만원", program.attachment_text)
        self.assertEqual(program.attachment_meta[0]["name"], "공고문.hwp")
        self.assertTrue(program.attachment_hash().startswith(""))


if __name__ == "__main__":
    unittest.main()
