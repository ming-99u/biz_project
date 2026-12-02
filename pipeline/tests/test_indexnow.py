"""IndexNow — 새·갱신 공고 URL 을 보내는 규칙과, 웹 키 파일과의 일치."""

from __future__ import annotations

import json
import pathlib
import re
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from biz_data import indexnow  # noqa: E402


class PayloadTest(unittest.TestCase):
    def test_urls_use_encode_uri_component(self):
        urls = indexnow.program_urls(["bizinfo:PBLN_1"], "https://biz.mmooaa.com")
        self.assertEqual(urls, ["https://biz.mmooaa.com/programs/bizinfo%3APBLN_1"])

    def test_dedupes_and_caps(self):
        ids = [f"bizinfo:{i}" for i in range(indexnow.MAX_URLS + 20)] + ["bizinfo:0"]
        urls = indexnow.program_urls(ids, "https://biz.mmooaa.com")
        self.assertEqual(len(urls), indexnow.MAX_URLS)
        self.assertEqual(len(set(urls)), indexnow.MAX_URLS)

    def test_payload_shape(self):
        body = indexnow.payload(["https://biz.mmooaa.com/programs/a"], "https://biz.mmooaa.com")
        self.assertEqual(body["host"], "biz.mmooaa.com")
        self.assertEqual(body["key"], indexnow.KEY)
        self.assertEqual(body["keyLocation"], f"https://biz.mmooaa.com/{indexnow.KEY}.txt")
        self.assertEqual(body["urlList"], ["https://biz.mmooaa.com/programs/a"])


class SubmitTest(unittest.TestCase):
    def test_sends_once_and_reports_status(self):
        sent = []

        def sender(body):
            sent.append(body)
            return 202

        result = indexnow.submit(["bizinfo:A", "bizinfo:B"], base="https://biz.mmooaa.com", sender=sender)
        self.assertEqual(result["urls"], 2)
        self.assertEqual(result["status"], 202)
        self.assertIsNone(result["error"])
        self.assertEqual(len(sent), 1)

    def test_no_urls_skips_without_sending(self):
        called = []
        result = indexnow.submit([], base="https://biz.mmooaa.com", sender=lambda body: called.append(body) or 200)
        self.assertEqual(result["urls"], 0)
        self.assertIn("알릴", result["skipped"])
        self.assertEqual(called, [])

    def test_missing_site_is_skipped(self):
        result = indexnow.submit(["bizinfo:A"], base="")
        self.assertEqual(result["urls"], 0)
        self.assertIn("NEXT_PUBLIC_SITE_URL", result["skipped"])

    def test_http_error_is_reported_not_raised(self):
        result = indexnow.submit(["bizinfo:A"], base="https://biz.mmooaa.com", sender=lambda body: 403)
        self.assertEqual(result["status"], 403)
        self.assertIn("403", result["error"])

    def test_bad_key_is_refused(self):
        result = indexnow.submit(["bizinfo:A"], base="https://biz.mmooaa.com", key="짧음")
        self.assertEqual(result["urls"], 0)
        self.assertTrue(result["skipped"])


class WebKeyFileTest(unittest.TestCase):
    """파이프라인 KEY 와 웹 키 파일(`web/app/<KEY>.txt/route.ts`, `web/lib/indexnow.ts`)이 같아야 한다."""

    def test_web_key_matches(self):
        web = ROOT.parent / "web"
        lib = (web / "lib" / "indexnow.ts").read_text(encoding="utf-8")
        match = re.search(r'INDEXNOW_KEY\s*=\s*"([0-9a-f]{8,128})"', lib)
        self.assertIsNotNone(match, "web/lib/indexnow.ts 의 INDEXNOW_KEY 를 찾지 못했습니다")
        self.assertEqual(match.group(1), indexnow.KEY)
        route = web / "app" / f"{indexnow.KEY}.txt" / "route.ts"
        self.assertTrue(route.exists(), f"키 파일 라우트가 없습니다: {route}")
        body = route.read_text(encoding="utf-8")
        self.assertIn("INDEXNOW_KEY", body)
        self.assertTrue(json.dumps({}) == "{}")  # 형식 검사 없음 — 파일 존재·상수 대조만


if __name__ == "__main__":
    unittest.main()
