"""첨부 텍스트 추출 — HWPX(zip+xml)·PDF·HWP(부분 추출) 각 경로."""

from __future__ import annotations

import io
import pathlib
import sys
import unittest
import zipfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import attachments  # noqa: E402

HWPX_SECTION = """<?xml version="1.0" encoding="UTF-8"?>
<hp:sec xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph">
  <hp:p><hp:run><hp:t>2026년 소상공인 정책자금 공고문</hp:t></hp:run></hp:p>
  <hp:p><hp:run><hp:t>일반경영안정자금 대출한도는 연간 7천만원입니다.</hp:t></hp:run></hp:p>
</hp:sec>
"""


def build_hwpx() -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("mimetype", "application/hwp+zip")
        archive.writestr("Contents/section0.xml", HWPX_SECTION)
    return buffer.getvalue()


def build_pdf(text: str = "Hello Policy Fund") -> bytes:
    content = f"BT /F1 12 Tf 20 100 Td ({text}) Tj ET".encode("latin-1")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length " + str(len(content)).encode() + b" >>\nstream\n" + content + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for index, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{index} 0 obj\n".encode() + body + b"\nendobj\n"
    xref_at = len(out)
    out += f"xref\n0 {len(objects) + 1}\n".encode()
    out += b"0000000000 65535 f \n"
    for offset in offsets:
        out += f"{offset:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_at}\n%%EOF\n".encode()
    return bytes(out)


class KindTest(unittest.TestCase):
    def test_kind_by_magic(self):
        self.assertEqual(attachments.kind_of("x.bin", build_hwpx()), "hwpx")
        self.assertEqual(attachments.kind_of("x.bin", build_pdf()), "pdf")
        self.assertEqual(attachments.kind_of("x.bin", b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1rest"), "hwp")
        self.assertEqual(attachments.kind_of("x.txt", b"hello"), "unknown")


class HwpxTest(unittest.TestCase):
    def test_extracts_korean_text(self):
        result = attachments.extract_hwpx(build_hwpx())
        self.assertEqual(result.method, "hwpx")
        self.assertIn("2026년 소상공인 정책자금 공고문", result.text)
        self.assertIn("7천만원", result.text)
        self.assertTrue(result.ok)

    def test_broken_zip_is_reported_not_raised(self):
        result = attachments.extract_text("공고.hwpx", b"PK not really a zip")
        self.assertFalse(result.ok)
        self.assertTrue(result.warnings)


class PdfTest(unittest.TestCase):
    def test_extracts_ascii_text(self):
        result = attachments.extract_text("공고.pdf", build_pdf())
        self.assertIn("Hello Policy Fund", result.text)
        self.assertTrue(result.ok)

    def test_garbage_pdf_reports(self):
        result = attachments.extract_text("공고.pdf", b"%PDF-1.4 broken")
        self.assertIn("pypdf", " ".join(result.warnings) + result.method)


class HwpTest(unittest.TestCase):
    def test_utf16_fragments(self):
        data = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + "소상공인 정책자금 대출 한도 안내".encode("utf-16-le")
        result = attachments.extract_text("공고.hwp", data)
        self.assertTrue(result.ok)
        self.assertIn("소상공인", result.text)
        self.assertTrue(any("부분 추출" in w for w in result.warnings))


class UnknownTest(unittest.TestCase):
    def test_unknown_extension(self):
        result = attachments.extract_text("공고.txt", b"plain")
        self.assertFalse(result.ok)
        self.assertTrue(result.warnings)


if __name__ == "__main__":
    unittest.main()
