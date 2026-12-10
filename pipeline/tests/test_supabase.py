"""Supabase REST 클라이언트 — 로컬 가짜 서버로 경로·헤더·payload·오류 가림을 검증."""

from __future__ import annotations

import json
import pathlib
import sys
import threading
import unittest
import unittest.mock
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data.supabase import Supabase, SupabaseError  # noqa: E402

KEY = "service-role-secret-0123456789"
DEFAULTS = {
    "rpc/biz_upsert_program": (200, "inserted"),
    "rpc/biz_apply_refined": (200, "applied"),
    "biz_refine_queue": (200, [{"id": "bizinfo:A"}]),
    "biz_collect_runs": (201, ""),
}


class Handler(BaseHTTPRequestHandler):
    calls: list[dict] = []
    reply: dict[str, tuple[int, object]] = {}

    def log_message(self, *args):  # 테스트 출력 조용히
        pass

    def _handle(self, method: str) -> None:
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length).decode("utf-8") if length else ""
        Handler.calls.append(
            {
                "method": method,
                "path": self.path,
                "apikey": self.headers.get("apikey"),
                "body": json.loads(body) if body else None,
            }
        )
        route = self.path.split("/rest/v1/", 1)[-1].split("?")[0]
        status, payload = Handler.reply.get(route) or DEFAULTS.get(route, (404, {"message": "not found"}))
        raw = payload if isinstance(payload, str) else json.dumps(payload, ensure_ascii=False)
        data = raw.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        self._handle("POST")

    def do_GET(self):
        self._handle("GET")

    def do_PATCH(self):
        self._handle("PATCH")


class SupabaseTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.url = f"http://127.0.0.1:{cls.server.server_address[1]}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        Handler.calls.clear()
        Handler.reply.clear()
        self.db = Supabase(self.url, KEY)

    def test_upsert_posts_rpc_payload(self):
        result = self.db.upsert_program({"id": "bizinfo:A", "name": "공고"})
        self.assertEqual(result, "inserted")
        call = Handler.calls[0]
        self.assertEqual(call["method"], "POST")
        self.assertEqual(call["path"], "/rest/v1/rpc/biz_upsert_program")
        self.assertEqual(call["apikey"], KEY)
        self.assertEqual(call["body"], {"payload": {"id": "bizinfo:A", "name": "공고"}})

    def test_apply_refined_posts(self):
        self.assertEqual(self.db.apply_refined({"id": "bizinfo:A"}), "applied")
        self.assertEqual(Handler.calls[0]["path"], "/rest/v1/rpc/biz_apply_refined")

    def test_pending_reads_view(self):
        rows = self.db.pending(5)
        self.assertEqual(rows[0]["id"], "bizinfo:A")
        self.assertIn("/rest/v1/biz_refine_queue?", Handler.calls[0]["path"])
        self.assertIn("limit=5", Handler.calls[0]["path"])

    def test_http_error_does_not_leak_key(self):
        Handler.reply["rpc/biz_upsert_program"] = (401, {"message": "JWT expired"})
        with self.assertRaises(SupabaseError) as ctx:
            self.db.upsert_program({"id": "x"})
        self.assertIn("401", str(ctx.exception))
        self.assertNotIn(KEY, str(ctx.exception))

    def test_log_run_swallows_errors(self):
        Handler.reply["biz_collect_runs"] = (500, {"message": "boom"})
        self.db.log_run({"source": "bizinfo", "ok": True})  # 예외 없이 끝나야 한다
        self.assertEqual(Handler.calls[0]["method"], "POST")

    def test_program_states_reads_only_asked_ids(self):
        Handler.reply["biz_programs"] = (200, [{"id": "bizinfo:A", "status": "pending", "refined_by": None}])
        found = self.db.program_states(["bizinfo:A", "bizinfo:B"])
        self.assertEqual([state["id"] for state in found], ["bizinfo:A"])
        self.assertIn("id=in.(bizinfo%3AA,bizinfo%3AB)", Handler.calls[0]["path"])
        self.assertIn("refined_by:guide-%3E%3Erefined_by", Handler.calls[0]["path"])

    def test_program_states_without_ids_skips_closed_and_skipped(self):
        Handler.reply["biz_programs"] = (200, [])
        self.assertEqual(self.db.program_states(), [])
        self.assertIn("status=not.in.(closed,skipped)", Handler.calls[0]["path"])

    def test_patch_program_writes_only_when_content_hash_matches(self):
        Handler.reply["biz_programs"] = (200, [])
        self.assertFalse(self.db.patch_program("bizinfo:A", {"status": "open"}, content_hash="h1"))
        call = Handler.calls[0]
        self.assertEqual(call["method"], "PATCH")
        self.assertIn("content_hash=eq.h1", call["path"])
        self.assertEqual(call["body"], {"status": "open"})

    def test_count_created_since_reads_created_at(self):
        Handler.reply["biz_programs"] = (200, [{"id": "bizinfo:A"}, {"id": "bizinfo:B"}])
        self.assertEqual(self.db.count_created_since("2026-12-01T15:00:00+00:00"), 2)
        self.assertIn("created_at=gte.", Handler.calls[0]["path"])

    def test_expire_programs_patches_past_end_only(self):
        Handler.reply["biz_programs"] = (200, [{"id": "bizinfo:A"}, {"id": "bizinfo:B"}])
        count = self.db.expire_programs("2026-12-02")
        self.assertEqual(count, 2)
        get_call, patch_call = Handler.calls[0], Handler.calls[1]
        self.assertEqual(get_call["method"], "GET")
        self.assertIn("apply_end=lt.2026-12-02", get_call["path"])
        # AI 를 기다리는 글(pending·skipped)은 내리지 않는다 — closed 가 되면 마감 글로 화면에 나온다
        self.assertIn("status=not.in.%28closed%2Cpending%2Cskipped%29", get_call["path"])
        self.assertEqual(patch_call["method"], "PATCH")
        self.assertIn("apply_end=lt.2026-12-02", patch_call["path"])
        self.assertEqual(patch_call["body"], {"status": "closed"})

    def test_expire_programs_also_prunes_sources_of_closed_programs(self):
        Handler.reply["biz_programs"] = (200, [])
        self.assertEqual(self.db.expire_programs("2026-12-02"), 0)
        # 내릴 글이 없어도 정리는 돈다. 007 을 실행하지 않은 DB(404)여도 마감 처리는 실패하지 않는다
        self.assertEqual([(call["method"], call["path"]) for call in Handler.calls[1:]],
                         [("POST", "/rest/v1/rpc/biz_prune_program_sources")])

    def test_sources_table(self):
        # 007 을 실행하지 않은 DB(표 없음 = 404) — 전문이 없는 것으로 본다
        self.assertEqual(self.db.source_states(), [])
        self.assertEqual(self.db.sources_by_ids(["bizinfo:A"]), [])
        # 그 밖의 실패는 그대로 올린다 — 전문이 있는데 발췌로 쓰게 두지 않는다
        Handler.reply["biz_program_sources"] = (500, {"message": "boom"})
        with self.assertRaises(SupabaseError):
            self.db.sources_by_ids(["bizinfo:A"])

        Handler.reply["biz_program_sources"] = (200, [{"program_id": "bizinfo:A", "text": "본문"}])
        Handler.calls.clear()
        ids = [f"bizinfo:{index}" for index in range(7)]
        self.assertEqual(len(self.db.sources_by_ids(ids)), 2)
        self.assertEqual(len(Handler.calls), 2, "전문은 5건씩 읽는다")
        self.assertIn("program_id=in.(bizinfo%3A0,", Handler.calls[0]["path"])
        self.assertIn("select=program_id,attachment_hash,meta", (self.db.source_states(), Handler.calls[-1]["path"])[1])

        Handler.reply["biz_program_sources"] = (201, "")
        Handler.calls.clear()
        self.db.upsert_source({"program_id": "bizinfo:A", "text": "본문", "meta": [], "attachment_hash": "h"})
        body = Handler.calls[0]["body"]
        self.assertEqual({key: body[key] for key in ("program_id", "text", "attachment_hash")},
                         {"program_id": "bizinfo:A", "text": "본문", "attachment_hash": "h"})
        self.assertTrue(body["updated_at"])

    def test_expire_programs_dry_run_does_not_patch(self):
        Handler.reply["biz_programs"] = (200, [{"id": "bizinfo:A"}])
        self.assertEqual(self.db.expire_programs("2026-12-02", dry_run=True), 1)
        self.assertEqual([call["method"] for call in Handler.calls], ["GET"])

    def test_from_env_requires_both(self):
        with unittest.mock.patch.dict(
            "os.environ",
            {"SUPABASE_URL": self.url, "SUPABASE_SERVICE_ROLE_KEY": "", "NEXT_PUBLIC_SUPABASE_URL": ""},
            clear=False,
        ):
            self.assertIsNone(Supabase.from_env())

    def test_from_env_reads(self):
        with unittest.mock.patch.dict(
            "os.environ",
            {"SUPABASE_URL": self.url, "SUPABASE_SERVICE_ROLE_KEY": KEY},
            clear=False,
        ):
            db = Supabase.from_env()
            self.assertIsNotNone(db)
            self.assertEqual(db.url, self.url)


if __name__ == "__main__":
    unittest.main()
