"""계산기·금리표 기준값 — 파일 검증·병합·DB 반영(biz_calc_rules)."""

from __future__ import annotations

import json
import pathlib
import sys
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import calc_rules


class FakeDb:
    """Supabase 대신 쓰는 기록기 — 어떤 slug·payload 가 들어갔는지만 남긴다."""

    def __init__(self, existing: dict | None = None):
        self.existing = existing or {}
        self.written: list[dict] = []

    def calc_rule(self, slug: str):
        return self.existing.get(slug)

    def upsert_calc_rule(self, slug, payload, *, effective_from=None, verified_at=None, source_url=None, note=None):
        self.written.append(
            {
                "slug": slug,
                "payload": payload,
                "effective_from": effective_from,
                "verified_at": verified_at,
                "source_url": source_url,
                "note": note,
            }
        )


class LoadRulesTests(unittest.TestCase):
    def test_default_file_has_all_slugs(self):
        rules = calc_rules.load_rules()
        self.assertEqual(sorted(rules), ["funds", "refinance", "repay", "self-check"])
        self.assertEqual(rules["funds"]["baseRate"], 4.12)
        self.assertEqual(len(rules["funds"]["products"]), 18)
        self.assertEqual(rules["refinance"]["rate"], 4.5)
        self.assertEqual(rules["self-check"]["creditWeakMax"], 839)
        self.assertEqual(rules["repay"]["standard"]["splitRatio"], 0.7)

    def test_comments_are_stripped(self):
        for body in calc_rules.load_rules().values():
            self.assertNotIn("_comment", body)
            self.assertNotIn("$comment", body)

    def test_missing_slug_is_rejected(self):
        raw = json.loads(calc_rules.DEFAULT_PATH.read_text(encoding="utf-8"))
        raw.pop("repay")
        with self.assertRaises(calc_rules.CalcRulesError):
            calc_rules.validate(raw)

    def test_bad_base_rate_is_rejected(self):
        raw = json.loads(calc_rules.DEFAULT_PATH.read_text(encoding="utf-8"))
        raw["funds"]["baseRate"] = "4.12"
        with self.assertRaises(calc_rules.CalcRulesError):
            calc_rules.validate(raw)

    def test_product_without_rate_is_rejected(self):
        raw = json.loads(calc_rules.DEFAULT_PATH.read_text(encoding="utf-8"))
        raw["funds"]["products"][0].pop("rate")
        with self.assertRaises(calc_rules.CalcRulesError):
            calc_rules.validate(raw)

    def test_broken_json_reports_path(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "calc-rules.json"
            path.write_text("{", encoding="utf-8")
            with self.assertRaises(calc_rules.CalcRulesError):
                calc_rules.load_rules(path)


class MergeTests(unittest.TestCase):
    def test_object_merge_keeps_other_keys(self):
        merged = calc_rules.merge_payload(
            {"refinance": {"rate": 4.5, "note": "옛 안내"}},
            {"refinance": {"rate": 4.2}},
        )
        self.assertEqual(merged["refinance"], {"rate": 4.2, "note": "옛 안내"})

    def test_products_merge_by_id(self):
        base = {"products": [{"id": "a", "rate": 4.5}, {"id": "b", "rate": 5.7}]}
        merged = calc_rules.merge_payload(base, {"products": [{"id": "b", "rate": 5.2}]})
        self.assertEqual(merged["products"][0]["rate"], 4.5)
        self.assertEqual(merged["products"][1]["rate"], 5.2)


class SyncTests(unittest.TestCase):
    def test_dry_run_writes_nothing(self):
        db = FakeDb()
        done = calc_rules.sync_rules(db, calc_rules.load_rules(), dry_run=True)
        self.assertEqual(len(done), 4)
        self.assertTrue(all(not entry["wrote"] for entry in done))
        self.assertEqual(db.written, [])

    def test_apply_writes_all_slugs_with_dates(self):
        db = FakeDb()
        calc_rules.sync_rules(db, calc_rules.load_rules())
        by_slug = {row["slug"]: row for row in db.written}
        self.assertEqual(sorted(by_slug), ["funds", "refinance", "repay", "self-check"])
        self.assertEqual(by_slug["funds"]["verified_at"], "2026-11-27")
        self.assertEqual(by_slug["funds"]["effective_from"], "2026-10-06")
        self.assertEqual(by_slug["funds"]["source_url"], "https://semas.or.kr/web/SUP01/SUP0103/SUP010301.kmdc")
        self.assertEqual(by_slug["funds"]["note"], "2026년 4분기")

    def test_merge_uses_existing_payload(self):
        db = FakeDb(existing={"refinance": {"payload": {"rate": 9.9, "legacyField": "옛 값"}}})
        done = calc_rules.sync_rules(db, calc_rules.load_rules(), merge=True)
        refinance = next(item for item in done if item["slug"] == "refinance")
        self.assertTrue(refinance["merged"])
        written = next(row["payload"] for row in db.written if row["slug"] == "refinance")
        self.assertEqual(written["rate"], 4.5)
        self.assertEqual(written["legacyField"], "옛 값")

    def test_apply_without_db_raises(self):
        with self.assertRaises(calc_rules.SupabaseError):
            calc_rules.sync_rules(None, calc_rules.load_rules())


class CliTests(unittest.TestCase):
    def test_dry_run_ok(self):
        from biz_data import cli

        self.assertEqual(cli.main(["rules", "--dry-run"]), 0)

    def test_unknown_slug_exits_with_error(self):
        from biz_data import cli

        self.assertEqual(cli.main(["rules", "--dry-run", "--slug", "nope"]), 2)

    def test_apply_refined_syncs_calc_rules(self):
        from biz_data import cli, pipeline

        db = FakeDb()
        original_env = cli.Supabase.from_env
        original_apply = pipeline.apply_refined
        cli.Supabase.from_env = classmethod(lambda cls: db)
        pipeline.apply_refined = lambda rows, db, **kwargs: {
            "uploaded": len(rows),
            "inserted": 0,
            "refined": 0,
            "stale": 0,
            "missing": 0,
            "errors": 0,
            "rejected": 0,
            "deferred": 0,
            "posts_created": 0,
            "posts_updated": 0,
            "posts_hidden": 0,
            "posts_skipped": 0,
        }
        original_expire = pipeline.expire_programs
        pipeline.expire_programs = lambda db, **kwargs: 0
        try:
            with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as handle:
                json.dump([{"id": "bizinfo:1"}], handle, ensure_ascii=False)
                path = handle.name
            code = cli.main(["apply-refined", "--in", path])
        finally:
            cli.Supabase.from_env = original_env
            pipeline.apply_refined = original_apply
            pipeline.expire_programs = original_expire
        self.assertEqual(code, 0)
        self.assertEqual(sorted(row["slug"] for row in db.written), ["funds", "refinance", "repay", "self-check"])


if __name__ == "__main__":
    unittest.main()
