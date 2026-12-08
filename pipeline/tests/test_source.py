"""공고문 전문을 조각으로 나누기 — 조각·확인표·전문 표시(source.py)."""

from __future__ import annotations

import hashlib
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import source  # noqa: E402

LONG = "\n".join(
    f"{n}. 소상공인 시설개선 자금 지원 안내 {n}번째 줄입니다." + ("\n" if n % 7 == 0 else "") for n in range(1, 1800)
)


class SplitTest(unittest.TestCase):
    def test_parts_join_back_to_the_original(self):
        found = source.split(LONG)
        self.assertGreater(len(found), 2)
        self.assertEqual("".join(found), LONG.strip(), "이어 붙이면 원문(앞뒤 공백 제외)")
        self.assertTrue(all(0 < len(part) <= source.PART_CHARS for part in found))
        # 줄 가운데가 아니라 줄 경계에서 끊는다
        self.assertTrue(all(part.endswith("\n") for part in found[:-1]))

    def test_only_an_overlong_line_is_cut_by_force(self):
        text = "첫 줄\n" + "가" * (source.PART_CHARS * 2 + 10) + "\n끝 줄"
        found = source.split(text)
        self.assertEqual("".join(found), text)
        self.assertTrue(all(len(part) <= source.PART_CHARS for part in found))
        self.assertEqual(found[0], "첫 줄\n")

    def test_outer_whitespace_only_differs_and_empty_text_has_no_parts(self):
        self.assertEqual(source.split("\n\n 본문 한 줄 \n\n"), ["본문 한 줄"])
        self.assertEqual(source.split(""), [])
        self.assertEqual(source.split(" \n\t\n"), [])

    def test_short_text_is_one_part(self):
        self.assertEqual(source.split("한 줄\n두 줄"), ["한 줄\n두 줄"])


class ReceiptTest(unittest.TestCase):
    def test_receipt_is_bound_to_id_number_and_text(self):
        value = source.receipt("bizinfo:1", 2, "본문")
        self.assertEqual(value, hashlib.sha256("bizinfo:1\n2\n본문".encode("utf-8")).hexdigest()[:10])
        others = {source.receipt("bizinfo:2", 2, "본문"), source.receipt("bizinfo:1", 1, "본문"), source.receipt("bizinfo:1", 2, "본문.")}
        self.assertNotIn(value, others)
        self.assertEqual(len(others), 3)

    def test_parts_are_numbered_from_one(self):
        found = source.parts("bizinfo:1", LONG)
        self.assertEqual([part["n"] for part in found], list(range(1, len(found) + 1)))
        self.assertEqual([part["text"] for part in found], source.split(LONG))
        self.assertTrue(all(part["receipt"] == source.receipt("bizinfo:1", part["n"], part["text"]) for part in found))
        self.assertEqual(source.parts("bizinfo:1", ""), [])


class InfoTest(unittest.TestCase):
    def test_info_lists_files_and_unread_ones(self):
        meta = [
            {"name": "공고문.hwp", "chars": 90211, "full": True, "ok": True},
            {"name": "스캔본.pdf", "chars": 0, "full": True, "ok": False, "warning": "스캔 이미지 PDF", "truncated": True},
            {"name": "옛 meta.hwp", "chars": 800},
        ]
        info = source.info(LONG, meta)
        self.assertEqual(info["chars"], len(LONG))
        self.assertEqual(info["parts"], len(source.split(LONG)))
        self.assertEqual(
            info["files"],
            [
                {"name": "공고문.hwp", "chars": 90211, "ok": True},
                {"name": "스캔본.pdf", "chars": 0, "ok": False, "warning": "스캔 이미지 PDF"},
                {"name": "옛 meta.hwp", "chars": 800, "ok": True},
            ],
        )
        self.assertTrue(info["truncated"])
        self.assertEqual(source.info("", None), {"chars": 0, "parts": 0, "files": [], "truncated": False})


class IsFullTest(unittest.TestCase):
    def test_full_means_no_attachment_or_every_file_read_the_new_way(self):
        attached = [{"name": "공고문.hwp", "url": "https://example.test/a.hwp"}]
        self.assertTrue(source.is_full({"attachments": [], "attachment_meta": []}))
        self.assertFalse(source.is_full({"attachments": attached}), "첨부가 있는데 읽은 기록이 없다")
        self.assertFalse(source.is_full({"attachments": attached, "attachment_meta": [{"name": "공고문.hwp", "chars": 8001}]}))
        self.assertTrue(source.is_full({"attachments": attached, "attachment_meta": [{"full": True, "ok": False}]}))
        self.assertFalse(source.is_full({"attachments": attached, "attachment_meta": [{"full": True}, {"chars": 10}]}))


if __name__ == "__main__":
    unittest.main()
