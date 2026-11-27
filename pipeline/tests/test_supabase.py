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
