"""AI 2차 가공 — 새 글은 AI 가 쓴 뒤에만 공개되고, 피클 경로와 MCP 경로가 같은 함수를 탄다."""

from __future__ import annotations

import contextlib
import datetime as dt
import inspect
import io
import json
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import ai_refine, cli, pipeline  # noqa: E402
from biz_data.models import NormalizedProgram  # noqa: E402

TODAY = dt.date(2026, 12, 7)
SRC = pathlib.Path(__file__).resolve().parents[1] / "src" / "biz_data"

NOTICE = """[공고문.hwp]
2026년 소상공인 시설개선 자금 지원 사업을 아래와 같이 공고합니다.
지원내용은 업체당 최대 5,000만원이며 자부담 비율은 30%입니다.
금리는 연 2.5% 고정이고 대출 기간은 5년 이내입니다.
제출서류는 사업자등록증명원과 시설개선 견적서입니다.
예산이 소진되면 조기에 마감될 수 있으니 서둘러 신청하시기 바랍니다.
신청은 소상공인지원센터 누리집에서 온라인으로 접수하며 문의는 평일 근무 시간에 받습니다.
"""


def _row(program_id: str = "bizinfo:1", *, status: str = "pending", guide: dict | None = None) -> dict:
    return {
        "id": program_id,
        "source": "bizinfo",
        "source_id": program_id.split(":")[-1],
        "status": status,
        "name": "2026년 소상공인 시설개선 자금 지원 공고",
        "summary": "소상공인 시설 교체 비용을 낮은 금리로 지원합니다.",
        "apply_start": None,
        "apply_end": None,
        "content_hash": "h1",
        "attachment_hash": "a1",
        "attachment_text": NOTICE,
        "guide": guide
        if guide is not None
        else {
            "headline": "소상공인 시설개선 자금 지원 공고 규칙 초안",
            "limit_text": "5,000만원",
            "rate_text": "연 2.5% 고정",
            "documents": ["사업자등록증명원", "시설개선 견적서"],
            "forms": [{"name": "신청서.hwp", "url": "https://example.go.kr/a.hwp"}],
            "missing": ["지원대상", "제외조건", "유의사항"],
            "apply_status": "always",
            "quality": {"ok": True, "attachment_chars": 800},
        },
    }


def _item(program_id: str = "bizinfo:1", **guide) -> dict:
    written = {
        "headline": "소상공인 시설개선 자금, 업체당 최대 5천만원까지 빌려줘요",
        "limit_text": "업체당 최대 5천만원",
        "targets": ["시설을 바꾸려는 소상공인"],
    }
    written.update(guide)
    return {"id": program_id, "content_hash": "h1", "guide": written}


class FakeDb:
    def __init__(self, rows: list[dict]):
        self.rows = {row["id"]: row for row in rows}
        self.applied: list[dict] = []
        self.upserts: list[dict] = []

    def program_states(self, ids=None):
        return [
            {
                "id": row["id"],
                "status": row["status"],
                "views": row.get("views", 0),
                "apply_end": row.get("apply_end"),
                "content_hash": row.get("content_hash"),
                "attachment_hash": row.get("attachment_hash"),
                "refined_by": (row.get("guide") or {}).get("refined_by"),
                "ai_content_hash": (row.get("guide") or {}).get("content_hash"),
                "ai_attachment_hash": (row.get("guide") or {}).get("attachment_hash"),
            }
            for row in self.rows.values()
            if ids is None or row["id"] in ids
        ]

    def programs_by_ids(self, ids):
        return [dict(self.rows[i]) for i in ids if i in self.rows]

    def public_programs(self):
        """화면에 나가는 글 — pending·skipped 는 빼고, 실제 DB 처럼 모든 칸을 실어 준다."""
        return [dict(row) for row in self.rows.values() if row["status"] not in ("pending", "skipped")]

    def refine_rules(self):
        return {"version": 7, "body": "사장님 말로 쓴다"}

    def count_created_since(self, since):
        return 0

    def expire_programs(self, today, *, dry_run=False):
        return 0

    def upsert_program(self, payload):
        self.upserts.append(payload)
        new = payload["id"] not in self.rows
        row = self.rows.setdefault(payload["id"], {"id": payload["id"], "status": payload.get("status") or "unknown"})
        if payload.get("status"):
            row["status"] = payload["status"]
        row["content_hash"] = payload.get("content_hash") or row.get("content_hash")
        return "inserted" if new else "updated"

    def apply_refined(self, payload):
        # biz_apply_refined(005) 그대로 — status 가 비어 있지 않으면 그 값으로 바꾼다
        row = self.rows.get(payload["id"])
        if row is None:
            return "missing"
        if payload.get("content_hash") != row.get("content_hash"):
            return "stale"
        row["guide"] = payload["guide"]
        if payload.get("status"):
            row["status"] = payload["status"]
        self.applied.append(payload)
        return "applied"

    def patch_program(self, program_id, fields, *, content_hash):
        row = self.rows.get(program_id)
        if row is None or row.get("content_hash") != content_hash:
            return False
        row.update(fields)
        return True


class QueueTest(unittest.TestCase):
    def test_order_is_new_then_changed_then_upgrade(self):
        ai = {"refined_by": "ai", "content_hash": "h1", "attachment_hash": "a1"}
        db = FakeDb([
            _row("s:upgrade", status="open"),
            _row("s:done", status="open", guide=ai),
            _row("s:changed", status="always", guide={**ai, "content_hash": "old"}),
            _row("s:new"),
            {**_row("s:expired"), "apply_end": "2026-12-01"},
            _row("s:closed", status="closed"),
            _row("s:skipped", status="skipped"),
        ])
        payload = ai_refine.queue(db, limit=10, today=TODAY)
        self.assertEqual([(i["id"], i["reason"]) for i in payload["items"]],
                         [("s:new", "new"), ("s:changed", "changed"), ("s:upgrade", "upgrade")])
        self.assertEqual(payload["rules"], {"version": "7", "text": "사장님 말로 쓴다"})
        self.assertIn("content_hash", payload["spec"])
        self.assertNotIn("quality", payload["items"][0]["draft"])


class ApplyTest(unittest.TestCase):
    def test_new_row_is_published_only_after_ai_guide_passes(self):
        db = FakeDb([_row()])
        with mock.patch("biz_data.ai_refine.indexnow.submit", return_value={"urls": 1}) as submit:
            report = ai_refine.apply(db, {"items": [_item()]})
        self.assertEqual(report["published"], ["bizinfo:1"])
        submit.assert_called_once_with(["bizinfo:1"])
        row = db.rows["bizinfo:1"]
        # 공개 = pending 이 공고 상태로 바뀌는 것 (공고문이 '자금 소진 시까지'면 always)
        self.assertEqual(row["status"], "always")
        self.assertEqual(db.applied[0]["status"], "", "해설을 쓸 때는 status 를 보내지 않는다 — 조건부 쓰기로만 공개")
        self.assertEqual(row["guide"]["refined_by"], "ai")
        self.assertEqual(row["guide"]["content_hash"], "h1")
        self.assertEqual(row["guide"]["attachment_hash"], "a1")
        # AI 가 안 쓴 칸(금리·서식 링크)은 초안 값이 남고, 빠진 항목은 기계가 다시 센다
        self.assertEqual(row["guide"]["rate_text"], "연 2.5% 고정")
        self.assertEqual(row["guide"]["forms"][0]["name"], "신청서.hwp")
        self.assertEqual(row["guide"]["missing"], ["제외조건", "유의사항"])

    def test_publish_status_follows_the_notice_period(self):
        row = {"apply_start": "2026-12-01", "apply_end": "2026-12-20", "guide": {}}
        self.assertEqual(pipeline.publish_status(row, today=TODAY), "open")
        self.assertEqual(pipeline.publish_status({**row, "apply_end": "2026-12-10"}, today=TODAY), "soon")
        self.assertEqual(pipeline.publish_status({"guide": {}}, today=TODAY), "unknown")

    def test_failed_check_is_rejected_and_stays_hidden(self):
        db = FakeDb([_row()])
        report = ai_refine.apply(db, {"items": [_item(headline="<b>굵게</b> 표시한 한 줄 요약")]})
        self.assertEqual(report["counts"]["rejected"], 1)
        self.assertEqual(db.rows["bizinfo:1"]["status"], "pending")
        self.assertEqual(db.applied, [])

    def test_number_not_in_source_is_rejected(self):
        # 숫자는 근거와 함께 — 받은 글·초안에 없는 금액·금리는 받지 않는다. 표기만 다른 같은 값은 통과.
        db = FakeDb([_row()])
        report = ai_refine.apply(db, {"items": [_item(limit_text="업체당 최대 1억원", rate_text="연 1.9% 고정")]})
        problem = report["rejected"][0]["problems"][0]
        self.assertIn("1억원", problem)
        self.assertIn("1.9%", problem)
        self.assertEqual(db.rows["bizinfo:1"]["status"], "pending")
        self.assertEqual(set(ai_refine.figures("5,000만원 · 5천만원 · 연 2.5 %")), {"50000000원", "2.5%"})

    def test_cleared_number_is_marked_missing(self):
        db = FakeDb([_row()])
        ai_refine.apply(db, {"items": [_item(limit_text="", headline="소상공인 시설개선 자금을 낮은 금리로 빌려줘요")]})
        self.assertIn("지원한도", db.rows["bizinfo:1"]["guide"]["missing"])

    def test_unknown_or_misshapen_guide_key_is_rejected(self):
        report = ai_refine.apply(FakeDb([_row()]), {"items": [_item(forms=[])]})
        self.assertIn("forms", report["rejected"][0]["problems"][0])
        report = ai_refine.apply(FakeDb([_row()]), {"items": [_item(targets="소상공인")]})
        self.assertIn("targets", report["rejected"][0]["problems"][0])

    def test_changed_source_is_stale_not_overwritten(self):
        db = FakeDb([{**_row(), "content_hash": "h2"}])
        report = ai_refine.apply(db, {"items": [_item()]})
        self.assertEqual(report["stale"], ["bizinfo:1"])
        self.assertEqual(db.rows["bizinfo:1"]["status"], "pending")

    def test_public_row_keeps_its_status_when_rewritten(self):
        db = FakeDb([_row(status="soon")])
        report = ai_refine.apply(db, {"items": [_item()]})
        self.assertEqual((report["applied"], report["published"]), (["bizinfo:1"], []))
        self.assertEqual(db.rows["bizinfo:1"]["status"], "soon")

    def test_skip_hides_pending_row_but_not_published(self):
        db = FakeDb([_row("s:new"), _row("s:live", status="open")])
        report = ai_refine.apply(db, {"skipped": [
            {"id": "s:new", "content_hash": "h1", "reason": "소상공인 대상 아님"},
            {"id": "s:live", "content_hash": "h1"},
        ]})
        self.assertEqual(db.rows["s:new"]["status"], "skipped")
        self.assertEqual(db.rows["s:live"]["status"], "open")
        self.assertEqual(report["counts"]["rejected"], 1)

    def test_dry_run_writes_nothing(self):
        db = FakeDb([_row()])
        report = ai_refine.apply(db, {"items": [_item()]}, dry_run=True)
        self.assertEqual(report["applied"], ["bizinfo:1"])
        self.assertEqual(db.rows["bizinfo:1"]["status"], "pending")


class RulePathTest(unittest.TestCase):
    """규칙 경로(collect·apply-refined)는 글을 공개로 올리지 못하고, AI 가 쓴 해설을 덮어쓰지 못한다."""

    def setUp(self):
        patcher = mock.patch("biz_data.pipeline.reviews.sync_community_summary", return_value={})
        patcher.start()
        self.addCleanup(patcher.stop)

    def _rule_row(self, program_id: str) -> dict:
        return {**_row(program_id), "status": "open"}

    def test_new_row_goes_in_as_pending(self):
        db = FakeDb([])
        changed: list[str] = []
        pipeline.apply_refined([self._rule_row("s:1")], db, changed=changed)
        self.assertEqual(db.upserts[0]["status"], "pending")
        self.assertEqual(db.rows["s:1"]["status"], "pending", "해설 반영(biz_apply_refined)도 status 를 바꾸지 못한다")
        self.assertEqual(changed, [], "공개 전 주소는 검색 엔진에 알리지 않는다")

    def test_pending_row_is_not_promoted_by_rules(self):
        db = FakeDb([_row("s:1")])
        pipeline.apply_refined([self._rule_row("s:1")], db)
        self.assertNotIn("status", db.upserts[0])
        self.assertEqual(db.applied[0]["status"], "")
        self.assertEqual(db.rows["s:1"]["status"], "pending")

    def test_public_row_is_updated_and_announced_as_before(self):
        db = FakeDb([_row("s:1", status="unknown")])
        changed: list[str] = []
        pipeline.apply_refined([self._rule_row("s:1")], db, changed=changed)
        self.assertEqual(db.rows["s:1"]["status"], "open")
        self.assertEqual(changed, ["s:1"])

    def test_ai_guide_is_not_overwritten(self):
        ai_guide = {"headline": "AI 가 쓴 해설", "refined_by": "ai", "content_hash": "h1", "attachment_hash": "a1"}
        db = FakeDb([_row("s:1", status="open", guide=ai_guide)])
        counts = pipeline.apply_refined([self._rule_row("s:1")], db)
        self.assertEqual(counts["kept_ai"], 1)
        self.assertEqual(db.applied, [])
        self.assertEqual(db.rows["s:1"]["guide"]["headline"], "AI 가 쓴 해설")

    def test_skipped_row_returns_to_pending_when_source_changes(self):
        self.assertIsNone(pipeline.upsert_status({"status": "open", "content_hash": "h1"},
                                                 {"status": "skipped", "content_hash": "h1"}))
        self.assertEqual(pipeline.upsert_status({"status": "open", "content_hash": "h2"},
                                                {"status": "skipped", "content_hash": "h1"}), "pending")

    def test_new_row_never_enters_public_snapshot_by_rules(self):
        public, pending = pipeline.split_for_publish(
            [self._rule_row("s:new"), self._rule_row("s:old")], previously_public=["s:old"], today=TODAY
        )
        self.assertEqual([row["id"] for row in public], ["s:old"])
        self.assertEqual([row["id"] for row in pending], ["s:new"])

    def test_cli_announces_only_rows_that_are_public(self):
        # 새 글은 pending 으로 들어간다 — 공개 전 주소를 IndexNow 로 알리면 안 된다
        for status, expected in (("pending", []), ("open", ["s:1"])):
            db = FakeDb([_row("s:1", status=status)])
            with tempfile.TemporaryDirectory() as tmp:
                path = pathlib.Path(tmp) / "refined.json"
                path.write_text(json.dumps([self._rule_row("s:1")], ensure_ascii=False), encoding="utf-8")
                with (
                    mock.patch("biz_data.cli.Supabase.from_env", return_value=db),
                    mock.patch("biz_data.cli.indexnow.submit", return_value={"urls": 0, "status": None, "skipped": "테스트", "error": None}) as submit,
                    contextlib.redirect_stdout(io.StringIO()),
                ):
                    cli.main(["apply-refined", "--in", str(path), "--no-rules"])
            self.assertEqual(list(submit.call_args.args[0]), expected)


class SnapshotTest(unittest.TestCase):
    """공개 스냅샷(web/data/programs.json)에도 같은 문이 걸린다 — 화면이 DB 대신 이 파일을 읽을 때가 있다."""

    def test_snapshot_follows_db(self):
        ai_guide = {"headline": "AI 가 쓴 해설", "refined_by": "ai", "content_hash": "h1", "attachment_hash": "a1"}
        db = FakeDb([
            _row("s:rule", status="open"),
            _row("s:hidden"),
            {**_row("s:ai", status="open", guide=ai_guide), "limit_text": "AI 한도"},
            _row("s:new-ai", status="always", guide=ai_guide),
            _row("s:new-pending"),
            {**_row("s:ai-expired", status="open", guide=ai_guide), "apply_end": "2026-12-01"},
        ])
        public = [{"id": "s:rule"}, {"id": "s:hidden"}, {"id": "s:ai", "guide": {"headline": "규칙 해설"}}, {"id": "s:not-in-db"}]
        queue = [
            {"id": "s:ai"},
            {"id": "s:new-ai", "name": "새 공고"},
            {"id": "s:new-pending"},
            {"id": "s:ai-expired", "apply_end": "2026-12-01"},
        ]
        rows, counts = ai_refine.snapshot(db, public, queue, today=TODAY)
        # DB 에서 공개 중인 글은 마감(closed)도 스냅샷에 남는다 — 화면이 DB 대신 이 파일을 읽어도
        # 마감 공고 상세가 404 가 되지 않게(2026-12-09)
        self.assertEqual([row["id"] for row in rows], ["s:rule", "s:ai", "s:not-in-db", "s:new-ai", "s:ai-expired"])
        self.assertEqual(counts, {"removed": 1, "added": 2, "updated": 0})
        by_id = {row["id"]: row for row in rows}
        self.assertEqual(by_id["s:ai"]["guide"]["headline"], "AI 가 쓴 해설")
        self.assertEqual(by_id["s:ai"]["limit_text"], "AI 한도")
        self.assertEqual(by_id["s:new-ai"]["guide"]["refined_by"], "ai")
        # 공개된 글은 DB 행이 기준이다 — 수집분(대기열) 이름이 아니라 DB 에 저장된 이름이 나간다(2026-12-09)
        self.assertEqual(by_id["s:new-ai"]["name"], "2026년 소상공인 시설개선 자금 지원 공고")

    def test_snapshot_holds_every_public_row_in_db(self):
        """2026-12-09: 지난 파일에 없던 공개 글도 스냅샷에 들어와야 한다(공개 198건 vs 파일 32건)."""
        ai_guide = {"headline": "AI 가 쓴 해설", "refined_by": "ai", "content_hash": "h1", "attachment_hash": "a1"}
        db = FakeDb([
            {**_row("s:old-in-file", status="open"), "name": "지난 파일에 있던 글"},
            {**_row("s:only-in-db", status="open"), "name": "DB 에만 있던 글"},
            {**_row("s:ai-only-in-db", status="always", guide=ai_guide), "name": "AI 공개 글"},
            _row("s:pending", status="pending"),
        ])
        rows, counts = ai_refine.snapshot(db, [{"id": "s:old-in-file"}, {"id": "s:gone"}], [], today=TODAY)
        # DB 에 없는 옛 글(s:gone)은 그대로 두고, DB 에만 있던 공개 글을 뒤에 붙인다
        self.assertEqual(
            [row["id"] for row in rows], ["s:old-in-file", "s:gone", "s:only-in-db", "s:ai-only-in-db"]
        )
        by_id = {row["id"]: row for row in rows}
        self.assertEqual(by_id["s:only-in-db"]["name"], "DB 에만 있던 글")
        self.assertEqual(counts["added"], 2)
        self.assertNotIn("s:pending", by_id, "AI 가 쓰지 않은 글은 공개 스냅샷에 들어가지 않는다")

    def test_trim_snapshot_keeps_file_small(self):
        """파일은 웹 번들에 들어간다 — 상한을 넘으면 본문부터 던다(목록에 필요한 칸은 지킨다)."""
        heavy = [
            {
                "id": f"s:{index}",
                "name": "공고",
                "apply_end": "2026-12-31",
                "attachment_text": "가" * 2000,
                "attachment_meta": [{"name": "공고문.hwp"}],
                "guide": {"headline": "해설", "guide_text": "나" * 1500, "limit_text": "5,000만원"},
            }
            for index in range(50)
        ]
        rows, trimmed = ai_refine.trim_snapshot(heavy, budget=50_000)
        self.assertEqual(len(rows), 50, "행 수는 줄이지 않는다 — 목록이 비면 안 된다")
        self.assertTrue(all("attachment_text" not in row for row in rows))
        self.assertEqual(rows[0]["guide"]["limit_text"], "5,000만원", "한도·기간 같은 사실은 남긴다")
        self.assertIn("뺌", trimmed)
        small, note = ai_refine.trim_snapshot([{"id": "s:1", "name": "공고"}], budget=50_000)
        self.assertEqual(note, "그대로")

        """수집(collect)은 스냅샷의 AI 해설을 규칙 해설로 덮지 않고, 새 글을 공개 스냅샷에 넣지 않는다."""

        class Source:
            def collect(self, **kwargs):
                return [
                    NormalizedProgram(source="bizinfo", source_id=source_id, name="2026년 소상공인 시설개선 자금 지원 공고",
                                      url="https://example.test", attachment_text=NOTICE)
                    for source_id in ("OLD", "NEW")
                ]

        ai_guide = {"headline": "AI 가 쓴 해설", "refined_by": "ai", "attachment_hash": "a1", "quality": {"ok": True}}
        with tempfile.TemporaryDirectory() as tmp:
            base = pathlib.Path(tmp)
            out, queue = base / "programs.json", base / "queue.json"
            out.write_text(json.dumps([{"id": "bizinfo:OLD", "guide": ai_guide}], ensure_ascii=False), encoding="utf-8")
            with mock.patch("biz_data.cli.adapter", return_value=Source()), contextlib.redirect_stdout(io.StringIO()):
                code = cli.main(["collect", "--force", "--source", "bizinfo", "--out", str(out), "--queue-out", str(queue),
                                 "--state", str(base / "state.json"), "--today", "2026-12-07"])
            public = json.loads(out.read_text(encoding="utf-8"))
            queued = {row["id"]: row for row in json.loads(queue.read_text(encoding="utf-8"))}
        self.assertEqual(code, 0)
        self.assertEqual([row["id"] for row in public], ["bizinfo:OLD"])
        self.assertEqual(public[0]["guide"], ai_guide)
        self.assertTrue(queued["bizinfo:NEW"]["guide"]["quality"]["ok"], "규칙 해설이 검증을 통과해도 새 글은 공개 스냅샷에 없다")
        self.assertNotIn("refined_by", queued["bizinfo:NEW"]["guide"])


class PairTest(unittest.TestCase):
    """피클 경로(cli)와 Claude 경로(MCP)는 ai_refine.queue·apply 만 부른다 — 한쪽에만 판단을 넣지 않는다."""

    def test_cli_calls_core(self):
        self.assertIn("ai_refine.queue(", inspect.getsource(cli.cmd_ai_export))
        self.assertIn("ai_refine.apply(", inspect.getsource(cli.cmd_ai_apply))
        self.assertIn("ai_refine.snapshot(", inspect.getsource(cli.cmd_ai_snapshot))

    def test_mcp_calls_core_and_nothing_else(self):
        source = (SRC / "mcp_server.py").read_text(encoding="utf-8")
        self.assertIn("return ai_refine.queue(_db(), limit=limit)", source)
        self.assertIn("return ai_refine.apply(_db(),", source)
        for word in ("quality", "pipeline", "refine."):
            self.assertNotIn(f"import {word}", source)
            self.assertNotIn(f"{word}check", source)

    def test_mcp_tools_register(self):
        try:
            from biz_data import mcp_server
        except ImportError:
            self.skipTest("mcp 패키지가 없다 (pip install 'mcp>=2.3,<3')")
        self.assertTrue(callable(mcp_server.refine_next) and callable(mcp_server.refine_save))


if __name__ == "__main__":
    unittest.main()
