"""HWP5 레코드 파서 — 합성 레코드로 본문·표·제어문자 처리를 검증한다.

실데이터(기업마당 공고문 .hwp)는 `pipeline/tools/verify_attachments.py` 로 확인한다
(테스트는 네트워크·바이너리 없이 돈다).
"""

from __future__ import annotations

import pathlib
import struct
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import hwp5  # noqa: E402

TAG_PARA_HEADER = hwp5.TAG_PARA_TEXT - 1


def record(tag: int, level: int, payload: bytes) -> bytes:
    size = len(payload)
    if size < 0xFFF:
        header = (size << 20) | (level << 10) | tag
        return struct.pack("<I", header) + payload
    header = (0xFFF << 20) | (level << 10) | tag
    return struct.pack("<II", header, size) + payload


def text_record(text: str, level: int = 1) -> bytes:
    return record(hwp5.TAG_PARA_TEXT, level, text.encode("utf-16-le"))


def table_record(rows: int, cols: int) -> bytes:
    # flags(4) rows(2) cols(2) cellspacing(2) …
    payload = struct.pack("<IHHH", 0, rows, cols, 0) + b"\x00" * 16
    return record(hwp5.TAG_TABLE, 2, payload)


def cell_record(col: int, row: int) -> bytes:
    # paragraphs(2) unknown(2) flags(4) col(2) row(2) colspan(2) rowspan(2) …
    payload = struct.pack("<HHIHHHH", 1, 0, 0, col, row, 1, 1) + b"\x00" * 8
    return record(hwp5.TAG_LIST_HEADER, 2, payload)


def table(cells: list[list[str]]) -> bytes:
    rows = len(cells)
    cols = max(len(row) for row in cells)
    out = table_record(rows, cols)
    for r, row in enumerate(cells):
        for c, value in enumerate(row):
            out += cell_record(c, r) + text_record(value + "\n", level=3)
    return out


class ParagraphTest(unittest.TestCase):
    def test_paragraph_text_and_breaks(self):
        section = hwp5.parse_section(text_record("첫 문단\n") + text_record("둘째 문단\n"))
        self.assertEqual(section.blocks, ["첫 문단", "둘째 문단"])
        self.assertEqual(section.paragraphs, 2)

    def test_control_characters_skipped(self):
        # 0x0B(표 개체)는 8코드유닛 — 뒤 7개 글자는 표 정보라 나오면 안 된다
        payload = "가".encode("utf-16-le") + struct.pack("<H", 0x0B) + "XXXXXXX".encode("utf-16-le") + "나".encode("utf-16-le")
        section = hwp5.parse_section(record(hwp5.TAG_PARA_TEXT, 1, payload))
        self.assertEqual(section.blocks, ["가나"])

    def test_tab_is_one_character(self):
        payload = "앞".encode("utf-16-le") + struct.pack("<H", 0x09) + "1234567".encode("utf-16-le") + "뒤".encode("utf-16-le")
        section = hwp5.parse_section(record(hwp5.TAG_PARA_TEXT, 1, payload))
        self.assertIn("앞", section.blocks[0])
        self.assertIn("뒤", section.blocks[0])
        self.assertNotIn("1234567", section.blocks[0])


class TableTest(unittest.TestCase):
    def test_table_rows_joined_with_pipe(self):
        data = text_record("지원내용\n") + table([["구분", "내용"], ["한도", "최대 1억원"]]) + text_record("끝 문단\n")
        section = hwp5.parse_section(data)
        self.assertEqual(section.tables, 1)
        lines = "\n".join(section.blocks).splitlines()
        self.assertIn("구분 | 내용", lines)
        self.assertIn("한도 | 최대 1억원", lines)
        self.assertEqual(section.blocks[0], "지원내용")
        self.assertEqual(section.blocks[-1], "끝 문단")

    def test_cell_order_follows_row_column(self):
        # 열을 뒤집어 넣어도 행/열 위치대로 정렬돼야 한다
        shuffled = table_record(2, 2)
        for col, row, value in [(1, 0, "A"), (0, 0, "B"), (1, 1, "C"), (0, 1, "D")]:
            shuffled += cell_record(col, row) + text_record(value + "\n", level=3)
        section = hwp5.parse_section(shuffled)
        lines = "\n".join(section.blocks).splitlines()
        self.assertIn("B | A", lines)
        self.assertIn("D | C", lines)

    def test_empty_cells_collapsed(self):
        data = table([["구분", ""], ["", ""], ["값", ""]])
        section = hwp5.parse_section(data)
        self.assertEqual(section.blocks, ["구분\n값"])


class ExtractTest(unittest.TestCase):
    def test_rejects_non_ole(self):
        result = hwp5.extract(b"%PDF-1.4 not hwp")
        self.assertFalse(result.ok)
        self.assertTrue(result.warnings)

    def test_rejects_broken_ole(self):
        result = hwp5.extract(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"broken" * 10)
        self.assertFalse(result.ok)
        self.assertTrue(result.warnings)

    def test_decompresses_raw_deflate(self):
        import zlib

        raw = text_record("압축된 본문\n")
        packed = zlib.compress(raw)[2:-4]  # raw deflate
        result = hwp5.Hwp5Text()
        self.assertEqual(hwp5._inflate(packed, result), raw)
        self.assertEqual(result.warnings, [])

    def test_private_use_glyphs_removed(self):
        section = hwp5.parse_section(text_record("\ue000 지원 프로그램\n"))
        self.assertEqual(section.blocks, ["지원 프로그램"])


if __name__ == "__main__":
    unittest.main()
