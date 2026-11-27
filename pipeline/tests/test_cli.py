"""CLI 왕복 — 대기열 뽑기 → 가공 → 합치기 → (드라이런) 반영. 키·네트워크 없이."""

from __future__ import annotations

import contextlib
import io
import json
import pathlib
import sys
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import cli  # noqa: E402


def row(source_id: str, views: int = 5) -> dict:
    return {
        "id": f"bizinfo:{source_id}",
        "source": "bizinfo",
        "source_id": source_id,
        "name": f"공고 {source_id}",
        "url": "https://example.test",
        "category": "금융",
        "region": "전국",
        "provider": "중소벤처기업부",
        "summary": "지원합니다.",
        "apply_start": "2026-12-01",
        "apply_end": "2026-12-20",
        "status": "open",
        "views": views,
        "hashtags": [],
        "attachments": [{"name": "공고문.hwp", "url": "https://example.test/a.hwp"}],
        "attachment_text": "[공고문.hwp]\n지원내용\n○ 업체당 최대 5,000만원\n○ 금리: 연 2.5% 고정\n\n제출서류\n□ 사업자등록증명원\n",
        "attachment_meta": [{"name": "공고문.hwp", "chars": 60}],
        "attachment_hash": "att-" + source_id,
        "content_hash": "hash-" + source_id,
        "extra": {},
        "updated_at": None,
    }


class CliRoundTripTest(unittest.TestCase):
    def test_export_refine_merge_apply(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = pathlib.Path(tmp)
            snapshot = base / "programs.json"
            snapshot.write_text(json.dumps([row("A"), row("B", views=1)], ensure_ascii=False), encoding="utf-8")

            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                self.assertEqual(cli.main(["export-pending", "--in", str(snapshot), "--out", str(base / "pending.json"), "--limit", "1"]), 0)
                self.assertEqual(cli.main(["refine", "--in", str(base / "pending.json"), "--out", str(base / "refined.json")]), 0)
                self.assertEqual(cli.main(["merge-refined", "--snapshot", str(snapshot), "--refined", str(base / "refined.json")]), 0)
                self.assertEqual(cli.main(["apply-refined", "--in", str(base / "refined.json"), "--dry-run"]), 0)

            pending = json.loads((base / "pending.json").read_text(encoding="utf-8"))
            self.assertEqual(pending["count"], 1)
            self.assertEqual(pending["items"][0]["source_id"], "A", "조회수가 큰 공고부터")

            refined = json.loads((base / "refined.json").read_text(encoding="utf-8"))
            self.assertEqual(refined["items"][0]["limit_text"], "5,000만원")
            self.assertEqual(refined["items"][0]["guide"]["attachment_hash"], "att-A")

            rows = json.loads(snapshot.read_text(encoding="utf-8"))
            self.assertEqual(rows[0]["limit_text"], "5,000만원")
            self.assertIn("guide", rows[0])
            self.assertNotIn("guide", rows[1], "대기열에 없던 공고는 그대로")

    def test_apply_without_secrets_fails_clearly(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "refined.json"
            path.write_text(json.dumps({"items": [row("A")]}, ensure_ascii=False), encoding="utf-8")
            err = io.StringIO()
            with contextlib.redirect_stderr(err):
                code = cli.main(["apply-refined", "--in", str(path)])
            self.assertEqual(code, 2)
            self.assertIn("SUPABASE", err.getvalue())

    def test_export_pending_without_db_or_file(self):
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            code = cli.main(["export-pending", "--out", "/tmp/none.json"])
        self.assertEqual(code, 2)
        self.assertIn("--in", err.getvalue())


if __name__ == "__main__":
    unittest.main()
