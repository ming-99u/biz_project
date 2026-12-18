"""2026-12-18 값 복구(repair-collapsed) — 증거가 있을 때만 덮어쓰고, 두 번 돌려도 같다.

배경: `_chk1218/report-2026-12-18.md` 1-2 · `reports/biz-2026-12-18-morning.md` 3-①
  화면 함수가 숫자·이메일을 접어 `5,000,000원 → 5,000원`, `jwjwjw@kead.or.kr → jw@kead.or.kr` 로 만들었다.
  파이프라인은 2026-12-10 에 고쳤지만 그 전 수집분은 DB 에 잘린 값이 들어가 있다 — 원문에서 되살린다.
"""

from __future__ import annotations

import unittest
from unittest import mock

from biz_data import repair
from biz_data.models import NormalizedProgram

FRESH_TEXT = """[공고문.hwp]
2027년 청년 창업 지원사업 공고
1명당 지원금 1,000,000원을 지급합니다.
신청은 이메일(jwjwjw@kead.or.kr)로만 받아요.
문의 02-000-0000 (평일 09:00~18:00) · 접수 2026.11.11 까지
"""


def program_row(**overrides):
    row = {
        "id": "bizinfo:PBLN_000000000127946",
        "source": "bizinfo",
        "source_id": "PBLN_000000000127946",
        "name": "2027년 청년 창업 지원사업",
        "summary": "1명당 1,000원 지원",
        "target": "광주 소재 50인 미만 사업장",
        "attachments": [{"name": "공고문.hwp", "url": "https://example.test/a.hwp"}],
        "attachment_text": "1명당 1,000원 지원",
        "attachment_hash": "oldhash",
        "content_hash": "hash123",
        "status": "open",
        "deleted_at": None,
    }
    row.update(overrides)
    return row


class FakeDB:
    """repair 가 쓰는 다섯 메서드만 흉내 내는 DB."""

    def __init__(self, rows, sources=None):
        self.rows = {row["id"]: dict(row) for row in rows}
        self.sources = dict(sources or {})
        self.source_writes = []
        self.patches = []
        self.before_calls = []

    def programs_before(self, day, *, cap=200):
        self.before_calls.append((day, cap))
        return list(self.rows.values())[:cap]

    def programs_by_ids(self, ids):
        return [self.rows[i] for i in ids if i in self.rows]

    def sources_by_ids(self, ids):
        return [{"program_id": i, "text": self.sources.get(i, "")} for i in ids]

    def upsert_source(self, row):
        self.source_writes.append(row)
        self.sources[row["program_id"]] = row["text"]

    def patch_program(self, program_id, fields, *, content_hash):
        assert content_hash == self.rows[program_id]["content_hash"], "조건부 쓰기(원문 지문) 확인"
        self.patches.append((program_id, dict(fields)))
        self.rows[program_id].update(fields)
        return True


def fake_enrich(texts):
    """enrich.enrich 대신 — 네트워크 없이 '다시 읽은 원문'을 넣는다."""

    def _enrich(programs, *, config=None, limit=0, only_missing=True, progress=None):
        for program in programs:
            program.attachment_text = texts.get(program.id, "")

    return _enrich


class NeedsRestoreTest(unittest.TestCase):
    def test_collapsed_number_is_restored(self):
        self.assertTrue(repair.needs_restore("1명당 1,000원 지원", "1명당 1,000,000원 지원"))

    def test_collapsed_email_is_restored(self):
        self.assertTrue(repair.needs_restore("신청은 이메일(jw@kead.or.kr)로만", "신청은 이메일(jwjwjw@kead.or.kr)로만"))

    def test_equal_values_need_nothing(self):
        self.assertFalse(repair.needs_restore("그대로", "그대로"))
        self.assertFalse(repair.needs_restore(None, "값"))
        self.assertFalse(repair.needs_restore("값", ""))

    def test_other_difference_is_left_alone(self):
        # 버그와 무관한 차이(예: 원문이 실제로 바뀐 경우)는 건드리지 않는다
        self.assertFalse(repair.needs_restore("새로 쓴 요약", "1명당 1,000,000원 지원"))

    def test_legacy_rule_matches_the_old_behaviour(self):
        self.assertEqual(repair.legacy_collapse("1명당 1,000,000원"), "1명당 1,000원")
        self.assertEqual(repair.legacy_collapse("jwjwjw@kead.or.kr"), "jw@kead.or.kr")
        # 지금 규칙은 그대로 둔다
        self.assertEqual(repair.excerpt("짧은 글"), "짧은 글")
        self.assertTrue(repair.excerpt("가" * 2000).endswith("…"))


class RepairRunTest(unittest.TestCase):
    def setUp(self):
        self.stored_collapsed = repair.legacy_collapse(FRESH_TEXT)
        self.row = program_row(
            summary=repair.legacy_collapse("1명당 1,000,000원 지원합니다."),
            attachment_text=repair.legacy_collapse(repair.excerpt(FRESH_TEXT)),
        )
        self.db = FakeDB([self.row], sources={self.row["id"]: self.stored_collapsed})

    def run_repair(self, **kwargs):
        with mock.patch.object(repair.enrich, "enrich", fake_enrich({self.row["id"]: FRESH_TEXT})):
            return repair.repair(self.db, ids=[self.row["id"]], **kwargs)

    def test_dry_run_writes_nothing(self):
        report = self.run_repair(dry_run=True)
        self.assertEqual(len(report["restored"]), 1)
        self.assertEqual(self.db.patches, [])
        self.assertEqual(self.db.source_writes, [])
        fields = report["restored"][0]["fields"]
        self.assertIn("source_text", fields)
        self.assertIn("attachment_text", fields)

    def test_apply_restores_source_excerpt_and_hash(self):
        report = self.run_repair(dry_run=False)
        self.assertEqual(len(report["restored"]), 1)
        self.assertEqual(len(self.db.source_writes), 1)
        self.assertEqual(self.db.source_writes[0]["text"], FRESH_TEXT)
        program_id, fields = self.db.patches[0]
        self.assertEqual(program_id, self.row["id"])
        self.assertEqual(fields["attachment_text"], repair.excerpt(FRESH_TEXT.strip()))
        # 전문이 복구되면 지문도 바뀌어 다음 AI 2차 가공이 이 글을 다시 쓴다
        self.assertNotEqual(fields["attachment_hash"], "oldhash")
        # 한글 되풀이만 접는 지금 규칙 — 값(금액·이메일)은 그대로 남는다
        self.assertIn("1,000,000원", fields["attachment_text"])
        self.assertIn("jwjwjw@kead.or.kr", fields["attachment_text"])

    def test_second_run_changes_nothing(self):
        self.run_repair(dry_run=False)
        patches_before = len(self.db.patches)
        report = self.run_repair(dry_run=False)
        self.assertEqual(report["restored"], [])
        self.assertEqual(len(report["unchanged"]), 1)
        self.assertEqual(len(self.db.patches), patches_before, "멱등 — 두 번째는 쓰지 않는다")

    def test_untouched_when_original_is_already_correct(self):
        self.db.sources[self.row["id"]] = FRESH_TEXT
        self.db.rows[self.row["id"]]["attachment_text"] = repair.excerpt(FRESH_TEXT)
        self.db.rows[self.row["id"]]["summary"] = "1명당 1,000,000원 지원합니다."
        report = self.run_repair(dry_run=False)
        self.assertEqual(report["restored"], [])
        self.assertEqual(self.db.patches, [])

    def test_summary_and_target_from_source_api(self):
        daily = [
            NormalizedProgram(
                source="bizinfo",
                source_id=self.row["source_id"],
                name=self.row["name"],
                summary="1명당 1,000,000원 지원합니다.",
                target="광주 소재 50인 미만 사업장",
            ).to_dict()
        ]
        with mock.patch.object(repair.enrich, "enrich", fake_enrich({self.row["id"]: FRESH_TEXT})):
            report = repair.repair(self.db, ids=[self.row["id"]], dry_run=False, daily=daily)
        self.assertIn("summary", report["restored"][0]["fields"])
        changed = dict(self.db.patches[0][1])
        self.assertEqual(changed.get("summary"), "1명당 1,000,000원 지원합니다.")

    def test_missing_attachment_is_reported_not_guessed(self):
        with mock.patch.object(repair.enrich, "enrich", fake_enrich({})):
            report = repair.repair(self.db, ids=[self.row["id"]], dry_run=False)
        self.assertEqual(report["restored"], [])
        self.assertEqual(report["failed"][0]["id"], self.row["id"])
        self.assertEqual(self.db.patches, [])

    def test_targets_can_be_chosen_by_date(self):
        with mock.patch.object(repair.enrich, "enrich", fake_enrich({self.row["id"]: FRESH_TEXT})):
            report = repair.repair(self.db, before="2026-12-10", limit=10, dry_run=True)
        self.assertEqual(self.db.before_calls, [("2026-12-10", 10)])
        self.assertEqual(report["targets"], [self.row["id"]])

    def test_known_damage_ids_are_ready_to_run(self):
        ids = repair.known_damage_ids()
        self.assertIn("bizinfo:PBLN_000000000128033", ids)
        self.assertTrue(all(value.startswith("bizinfo:") for value in ids))


if __name__ == "__main__":
    unittest.main()
