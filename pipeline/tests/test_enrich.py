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


    def test_garbled_pdf_is_retried_with_the_hwp_of_the_same_document(self):
        """2026-12-19 — 글꼴 깨진 PDF 발췌를 그대로 싣지 않고 같은 문서의 HWP 를 더 읽는다."""
        item = program("G1", files=0)
        item.attachments = [
            {"name": "공고문.pdf", "url": "https://example.test/g1.pdf"},
            {"name": "공고문.hwp", "url": "https://example.test/g1.hwp"},
        ]
        good = "소상공인 정책자금 융자사업 공고\n○ 신청기간 2026.12.1~12.20\n○ 지원한도 5,000만원, 금리 연 2.5%"
        calls: list[str] = []

        def fake_extract(name, data, **_kwargs):
            calls.append(name)
            if name.endswith(".pdf"):
                return attachments.Extraction(text="일본 치바 ¶çﬂb‡¶ç‡/˜b·", method="pdf", garbled=True)
            return attachments.Extraction(text=good, method="hwp5")

        with mock.patch("biz_data.attachments.extract_text", side_effect=fake_extract):
            enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
        self.assertEqual(calls, ["공고문.pdf", "공고문.hwp"], "깨진 pdf 뒤에 같은 문서 hwp 를 읽는다")
        self.assertIn("지원한도", item.attachment_text)
        meta = {row["name"]: row for row in item.attachment_meta}
        self.assertTrue(meta["공고문.pdf"].get("garbled"), "깨진 파일은 meta 에 표시를 남긴다")

    def test_sets_program_fields(self):
        item = program("A")
        with mock.patch("biz_data.attachments.extract_text") as extract:
            extract.return_value = attachments.Extraction(text="본문 텍스트", method="hwpx", tables=0)
            enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
        self.assertEqual(item.attachment_text, "[공고문0.hwp]\n본문 텍스트")
        self.assertEqual(item.attachment_meta[0]["method"], "hwpx")
        self.assertTrue(item.attachment_hash())

    def test_collapses_repeated_table_fragments(self):
        # HWP 표를 글자로 풀면 같은 어구가 여러 번 이어 붙는다 — 저장 전에 줄인다(2026-12-09)
        item = program("A")
        with mock.patch("biz_data.attachments.extract_text") as extract:
            extract.return_value = attachments.Extraction(text="청년창업자 모집 공고" * 8 + "\n지원 대상별 서류가 다릅니다.", method="hwp5")
            enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
        self.assertIn("청년창업자 모집 공고\n", item.attachment_text)
        self.assertNotIn("청년창업자 모집 공고청년창업자", item.attachment_text)

    def test_fixes_wrong_period_from_notice(self):
        # 127492 — 원문 수입기간 칸이 사업기간(1년)으로 와서 '접수중'으로 보이던 공고
        item = program("A", apply_start="2026-10-26", apply_end="2027-11-30", status="open")
        with mock.patch("biz_data.attachments.extract_text") as extract:
            extract.return_value = attachments.Extraction(
                text="ㅇ 신청기간 : 2026. 4. 17.(금) ~ 7. 31.(금) 18:00\nㅇ 사업기간 : 2026. 4. ~ 2027. 11. 30.",
                method="hwp5",
            )
            enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
        self.assertEqual((item.apply_start, item.apply_end), ("2026-04-17", "2026-07-31"))
        self.assertEqual(item.status, "closed")
        self.assertEqual(item.extra.get("period_from"), "attachment")

    def test_keeps_good_period(self):
        item = program("A", apply_start="2026-12-01", apply_end="2026-12-20", status="open")
        with mock.patch("biz_data.attachments.extract_text") as extract:
            extract.return_value = attachments.Extraction(text="신청기간 : 2026. 11. 1. ~ 11. 10.", method="hwp5")
            enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
        self.assertEqual((item.apply_start, item.apply_end), ("2026-12-01", "2026-12-20"))
        self.assertEqual(item.status, "open")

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

    def test_long_file_is_stored_whole_and_marked_full(self):
        """전문 저장 — 예전 한도(파일당·공고당 8,000자)로 자르지 않는다. 읽은 파일에는 full·ok 표시가 붙는다."""
        body = "".join(f"{n}번째 줄입니다.\n" for n in range(6000))
        with mock.patch("biz_data.attachments.extract_text") as extract:
            extract.return_value = attachments.Extraction(text=body, method="hwpx")
            item = program("A")
            enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
        self.assertGreater(len(body), 50_000)
        self.assertEqual(item.attachment_text, "[공고문0.hwp]\n" + body.rstrip("\n"))  # 줄 정리(_collapse_repeats_in_text)가 끝 줄바꿈을 뗀다
        meta = item.attachment_meta[0]
        self.assertEqual((meta["full"], meta["ok"], meta["chars"]), (True, True, len(body)))
        self.assertNotIn("truncated", meta)
        self.assertEqual(extract.call_args.kwargs, {}, "파일당 상한은 attachments.MAX_TEXT_CHARS(폭주 방지)뿐이다")
        self.assertEqual((attachments.MAX_TEXT_CHARS, enrich.AttachConfig().max_chars, enrich.AttachConfig().max_files), (300_000, 600_000, 12))

    def test_reads_every_file(self):
        item = program("A", files=5)
        with mock.patch("biz_data.attachments.extract_text") as extract:
            extract.return_value = attachments.Extraction(text="본문", method="hwpx")
            enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
        self.assertEqual(self.fetch.call_count, 5)
        self.assertEqual([meta["name"] for meta in item.attachment_meta], [f"공고문{i}.hwp" for i in range(5)])
        self.assertEqual(item.attachment_text.count("본문"), 5)

    def test_same_document_in_another_format_is_read_only_if_the_first_failed(self):
        names = ["공고문.hwp", "공고문.pdf", "신청서.hwp"]
        files = [{"name": name, "url": f"https://example.test/{index}"} for index, name in enumerate(names)]
        with mock.patch("biz_data.attachments.extract_text") as extract:
            extract.return_value = attachments.Extraction(text="본문", method="hwpx")
            item = program("A", attachments=files)
            enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
            self.assertEqual([meta["name"] for meta in item.attachment_meta], ["공고문.hwp", "신청서.hwp"])
            # 앞의 것(hwp)을 못 읽었으면 같은 문서의 pdf 를 읽는다 — 못 읽은 파일도 처리했으니 full, ok 만 false
            extract.side_effect = [attachments.Extraction(warnings=["깨진 파일"]), extract.return_value, extract.return_value]
            item = program("B", attachments=files)
            enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
        self.assertEqual([(meta["name"], meta["full"], meta["ok"]) for meta in item.attachment_meta],
                         [("공고문.hwp", True, False), ("공고문.pdf", True, True), ("신청서.hwp", True, True)])
        self.assertEqual(item.attachment_meta[0]["warning"], "깨진 파일")

    def test_broken_hwp_is_replaced_by_the_pdf_of_the_same_document(self):
        # 배포용 HWP 는 파일은 멀쩡한데 글꼴이 깨져 160자만 풀린다 — 같은 문서의 pdf 원본을 더 읽어 고른다(2026-12-12)
        files = [
            {"name": "공고문.hwp", "url": "https://example.test/1"},
            {"name": "공고문.pdf", "url": "https://example.test/2"},
        ]
        self.fetch.return_value = attachments.Downloaded(
            name="공고문.hwp", data=b"x" * 60_000, content_type="application/octet-stream", url="https://example.test/1"
        )
        with mock.patch("biz_data.attachments.extract_text") as extract:
            extract.side_effect = [
                attachments.Extraction(text="지원 한도는 " + "가" * 150, method="hwp5"),
                attachments.Extraction(text="지원 한도는 개소당 6억원 이내(50% 지원)\n" * 40, method="pypdf"),
            ]
            item = program("A", attachments=files)
            enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
        self.assertIn("[공고문.pdf]", item.attachment_text)
        self.assertNotIn("가가가", item.attachment_text, "부실 추출 본문은 저장하지 않는다")
        self.assertEqual([meta["name"] for meta in item.attachment_meta], ["공고문.hwp", "공고문.pdf"])
        self.assertEqual(item.attachment_meta[0]["superseded"], "공고문.pdf")
        self.assertEqual(item.attachment_meta[1]["method"], "pypdf")

    def test_healthy_hwp_keeps_the_pdf_unread(self):
        # 멀쩡히 읽힌 hwp 는 그대로 쓴다 — 같은 문서의 pdf 를 또 받아 트래픽을 쓰지 않는다
        files = [
            {"name": "공고문.hwp", "url": "https://example.test/1"},
            {"name": "공고문.pdf", "url": "https://example.test/2"},
        ]
        self.fetch.return_value = attachments.Downloaded(
            name="공고문.hwp", data=b"x" * 60_000, content_type="application/octet-stream", url="https://example.test/1"
        )
        body = "지원 한도는 개소당 6억원 이내입니다. 신청 기간은 2026. 12. 1. ~ 12. 22. 까지입니다.\n" * 20
        with mock.patch("biz_data.attachments.extract_text") as extract:
            extract.return_value = attachments.Extraction(text=body, method="hwp5")
            item = program("A", attachments=files)
            enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
        self.assertEqual([meta["name"] for meta in item.attachment_meta], ["공고문.hwp"])
        self.assertEqual(self.fetch.call_count, 1)
        self.assertIn("[공고문.hwp]", item.attachment_text)

    def test_caps_mark_truncated(self):
        with mock.patch("biz_data.attachments.extract_text") as extract:
            # 파일당 상한에 걸린 파일
            extract.return_value = attachments.Extraction(text="본문", method="hwpx", truncated=True)
            item = program("A")
            enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
            self.assertTrue(item.attachment_meta[0]["truncated"])
            # 공고당 상한 — 넘긴 파일에 표시하고, 그 뒤 파일은 받지 않는다
            extract.return_value = attachments.Extraction(text="가" * 80, method="hwpx")
            item = program("B", files=4)
            self.fetch.reset_mock()
            enrich.enrich([item], config=enrich.AttachConfig(max_chars=150, budget_seconds=5))
        self.assertEqual([meta.get("truncated", False) for meta in item.attachment_meta], [False, True])
        self.assertEqual(self.fetch.call_count, 2)
        self.assertLessEqual(len(item.attachment_text), 151)

    def test_download_failure_is_full_but_not_ok(self):
        self.fetch.side_effect = attachments.AttachmentError("HTTP 404 — https://example.test/a.hwp")
        item = program("A")
        enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
        self.assertEqual((item.attachment_meta[0]["full"], item.attachment_meta[0]["ok"]), (True, False))

    def test_skips_program_without_attachments(self):
        item = program("A", files=0)
        stats = enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
        self.assertEqual(stats.skipped, 1)

    def test_scan_pdf_held_after_three_failures(self):
        """스캔 PDF 처럼 글자를 못 뽑는 공고는 3번 실패하면 다음부터 받지 않는다(2026-12-05)."""
        item = program("A")
        with mock.patch("biz_data.attachments.extract_text") as extract:
            extract.return_value = attachments.Extraction(
                text="", method="pypdf", warnings=["PDF 텍스트가 거의 없습니다 — 스캔 이미지 PDF일 수 있습니다."]
            )
            for attempt in range(1, enrich.SCAN_RETRY_LIMIT + 1):
                stats = enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
                self.assertEqual(stats.failed, 1, f"{attempt}회차는 아직 시도한다")
                self.assertEqual(item.extra.get("attach_fail"), attempt)
        self.assertTrue(item.extra.get("attach_skip"), "3회 실패 뒤에는 영구 보류")
        downloads_before = self.fetch.call_count
        stats = enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
        self.assertEqual(stats.skipped, 1)
        self.assertEqual(self.fetch.call_count, downloads_before, "보류한 공고는 다시 받지 않는다")

    def test_download_failure_does_not_reach_the_hold(self):
        """링크 만료처럼 다시 시도할 값이 있는 실패는 횟수에 넣지 않는다."""
        self.fetch.side_effect = attachments.AttachmentError("HTTP 404 — https://example.test/a.hwp")
        item = program("A")
        for _ in range(enrich.SCAN_RETRY_LIMIT + 2):
            enrich.enrich([item], config=enrich.AttachConfig(budget_seconds=5))
        self.assertNotIn("attach_fail", item.extra)
        self.assertFalse(item.extra.get("attach_skip"))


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
