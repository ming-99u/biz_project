"""첨부 내려받기·텍스트 추출 오케스트레이션 — 가드와 실패 처리(네트워크 없이)."""

from __future__ import annotations

import pathlib
import sys
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import attachments, enrich  # noqa: E402
from biz_data.models import NormalizedProgram  # noqa: E402


def program(source_id: str, files: int = 1, **overrides) -> NormalizedProgram:
    base = dict(
        source="bizinfo",
        source_id=source_id,
        name=f"공고 {source_id}",
        url=f"https://www.bizinfo.go.kr/x?pblancId={source_id}",
        attachments=[{"name": f"공고문{i}.hwp", "url": f"https://example.test/{source_id}-{i}.hwp"} for i in range(files)],
    )
    base.update(overrides)
    return NormalizedProgram(**base)


class EnrichTest(unittest.TestCase):
    def setUp(self):
        patcher = mock.patch("biz_data.attachments.fetch_attachment")
        self.fetch = patcher.start()
        self.addCleanup(patcher.stop)
        self.fetch.return_value = attachments.Downloaded(
            name="공고문0.hwp", data=b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1fake", content_type="application/octet-stream", url="https://example.test/a.hwp"
        )

    def test_extracts_text_and_meta(self):
        with mock.patch("biz_data.attachments.extract_text") as extract:
            extract.return_value = attachments.Extraction(
                text="업체당 최대 5,000만원\n신청기간 2026.12.1~12.20", method="hwp5", tables=2
            )
            stats = enrich.enrich([program("A")], config=enrich.AttachConfig(budget_seconds=5))
        self.assertEqual(stats.ok, 1)
        self.assertEqual(stats.failed, 0)

    def test_sets_program_fields(self):
        item = program("A")
        with mock.patch("biz_data.attachments.extract_text") as extract:
            extract.return_value = attachments.Extraction(text="본문 텍스트", method="hwpx", tables=0)
            enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
        self.assertEqual(item.attachment_text, "[공고문0.hwp]\n본문 텍스트")
        self.assertEqual(item.attachment_meta[0]["method"], "hwpx")
        self.assertTrue(item.attachment_hash())

    def test_max_files_guard(self):
        item = program("A", files=4)
        with mock.patch("biz_data.attachments.extract_text") as extract:
            extract.return_value = attachments.Extraction(text="본문", method="hwpx")
            enrich.enrich([item], config=enrich.AttachConfig(max_files=2, budget_seconds=5))
        self.assertEqual(len(item.attachment_meta), 2)
        self.assertEqual(self.fetch.call_count, 2)

    def test_only_missing_skips_existing(self):
        item = program("A")
        item.attachment_text = "이미 있음"
        stats = enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
        self.assertEqual(stats.skipped, 1)
        self.assertEqual(self.fetch.call_count, 0)

    def test_limit_caps_downloads(self):
        items = [program("A"), program("B"), program("C")]
        with mock.patch("biz_data.attachments.extract_text") as extract:
            extract.return_value = attachments.Extraction(text="본문", method="hwpx")
            stats = enrich.enrich(items, config=enrich.AttachConfig(budget_seconds=5), limit=2)
        self.assertEqual(stats.tried, 2)
        self.assertEqual(stats.skipped, 1)

    def test_download_failure_is_warning_not_exception(self):
        self.fetch.side_effect = attachments.AttachmentError("HTTP 404 — https://example.test/a.hwp")
        item = program("A")
        stats = enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
        self.assertEqual(stats.failed, 1)
        self.assertFalse(item.attachment_text)
        self.assertIn("404", item.attachment_meta[0]["warning"])

    def test_extraction_warning_recorded(self):
        with mock.patch("biz_data.attachments.extract_text") as extract:
            extract.return_value = attachments.Extraction(
                text="", method="pypdf", warnings=["PDF 텍스트가 거의 없습니다 — 스캔 이미지 PDF일 수 있습니다."]
            )
            item = program("A")
            stats = enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
        self.assertEqual(stats.failed, 1)
        self.assertIn("스캔", item.attachment_meta[0]["warning"])

    def test_chars_cap(self):
        with mock.patch("biz_data.attachments.extract_text") as extract:
            extract.return_value = attachments.Extraction(text="가" * 5000, method="hwpx")
            item = program("A")
            enrich.enrich([item], config=enrich.AttachConfig(max_chars=100, budget_seconds=5))
        self.assertLessEqual(len(item.attachment_text), 130)

    def test_skips_program_without_attachments(self):
        item = program("A", files=0)
        stats = enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
        self.assertEqual(stats.skipped, 1)


class DownloadGuardTest(unittest.TestCase):
    def test_rejects_non_http(self):
        with self.assertRaises(attachments.AttachmentError):
            attachments.fetch_attachment("file:///etc/passwd")

    def test_rejects_html(self):
        response = mock.MagicMock()
        response.headers.get.return_value = None
        response.headers.get_content_type.return_value = "text/html"
        response.read.side_effect = [b"<!DOCTYPE html><html>login</html>", b""]
        cm = mock.MagicMock()
        cm.__enter__.return_value = response
        with mock.patch("urllib.request.urlopen", return_value=cm):
            with self.assertRaises(attachments.AttachmentError) as ctx:
                attachments.fetch_attachment("https://example.test/a.hwp")
        self.assertIn("HTML", str(ctx.exception))

    def test_content_length_guard(self):
        response = mock.MagicMock()
        response.headers.get.side_effect = lambda key, default=None: "999999999" if key == "Content-Length" else None
        response.headers.get_content_type.return_value = "application/octet-stream"
        cm = mock.MagicMock()
        cm.__enter__.return_value = response
        with mock.patch("urllib.request.urlopen", return_value=cm):
            with self.assertRaises(attachments.AttachmentError) as ctx:
                attachments.fetch_attachment("https://example.test/a.hwp", max_bytes=1000)
        self.assertIn("용량", str(ctx.exception))


class FilenameTest(unittest.TestCase):
    def test_filename_star(self):
        name = attachments._filename_from("attachment; filename*=UTF-8''%EA%B3%B5%EA%B3%A0%EB%AC%B8.hwp", "https://x/y")
        self.assertEqual(name, "공고문.hwp")

    def test_filename_plain(self):
        self.assertEqual(attachments._filename_from('attachment; filename="a.hwp"', "https://x/y"), "a.hwp")

    def test_fallback_to_url(self):
        self.assertEqual(attachments._filename_from(None, "https://x/file.pdf?token=1"), "file.pdf")


if __name__ == "__main__":
    unittest.main()
