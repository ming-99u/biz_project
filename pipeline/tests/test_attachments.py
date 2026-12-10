"""첨부 텍스트 추출 — HWPX(zip+xml)·HWPML(옛 한글 XML)·PDF·HWP(부분 추출) 각 경로.

gov_project(mcp/gov_data)와 같은 파서를 쓴다 — 두 저장소의 attachments.py 는 같은 파일이다.
HWPML 은 복지로·기업마당 첨부에 지금도 섞여 오므로 표(행=셀 | 셀)까지 읽히는지 고정한다.
"""

from __future__ import annotations

import io
import pathlib
import sys
import unittest
import zipfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import attachments  # noqa: E402

FIXTURES = pathlib.Path(__file__).parent / "fixtures"

HWPX_SECTION = """<?xml version="1.0" encoding="UTF-8"?>
<hp:sec xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph">
  <hp:p><hp:run><hp:t>2026년 소상공인 정책자금 공고문</hp:t></hp:run></hp:p>
  <hp:p><hp:run><hp:t>일반경영안정자금 대출한도는 연간 7천만원입니다.</hp:t></hp:run></hp:p>
</hp:sec>
"""


HWPML_DOC = """<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE HWPML [
    <!ENTITY nbsp "&#160;">
]>
<HWPML Version="2.1"><HEAD SecCnt="1"><DOCSUMMARY><TITLE></TITLE></DOCSUMMARY></HEAD>
<BODY><SECTION Id="0">
<P ParaShape="16"><TEXT CharShape="10"><CHAR>소상공인 정책자금 지원 조례</CHAR></TEXT></P>
<P ParaShape="23"><TEXT CharShape="6"><CHAR>제4조(지원의 종류)</CHAR></TEXT><TEXT CharShape="5"><CHAR> 일반경영안정자금, 창업기반지원자금&nbsp;등</CHAR></TEXT></P>
<TABLE><ROW><CELL><P><TEXT><CHAR>구분</CHAR></TEXT></P></CELL><CELL><P><TEXT><CHAR>지원 한도</CHAR></TEXT></P></CELL></ROW>
<ROW><CELL><P><TEXT><CHAR>일반경영안정</CHAR></TEXT></P></CELL><CELL><P><TEXT><CHAR>연 7천만원</CHAR></TEXT></P></CELL></ROW></TABLE>
<P ParaShape="2"><TEXT CharShape="5"><CHAR>부칙 &lt;2026. 1. 1 조례1234 일괄개정&gt;</CHAR></TEXT></P>
</SECTION></BODY><TAIL></TAIL></HWPML>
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


class HwpmlTest(unittest.TestCase):
    def test_kind_by_content_and_extension(self):
        # 파일 이름이 없어도(attachment.bin) 내용으로 알아본다
        self.assertEqual(attachments.kind_of("download.do", HWPML_DOC.encode()), "hwpml")
        self.assertEqual(attachments.kind_of("조례.hwpml", b'<HWPML Version="2.1">'), "hwpml")
        self.assertEqual(attachments.kind_of("조례.hml", b'<HWPML Version="2.1">'), "hwpml")

    def test_extracts_text_table_and_entities(self):
        result = attachments.extract_text("download.do", HWPML_DOC.encode())
        self.assertEqual(result.method, "hwpml")
        self.assertTrue(result.ok)
        self.assertIn("소상공인 정책자금 지원 조례", result.text)
        self.assertIn("일반경영안정자금, 창업기반지원자금 등", result.text)  # &nbsp; → 공백
        self.assertIn("구분 | 지원 한도", result.text)  # 표는 행 단위로
        self.assertIn("부칙 <2026. 1. 1 조례1234 일괄개정>", result.text)
        self.assertTrue(result.tables >= 1)

    def test_parse_error_falls_back_to_characters(self):
        broken = HWPML_DOC.replace("</TEXT></P>\n<TABLE>", "</TEXT></P>\n<TABLE><BROKEN>")
        result = attachments.extract_text("download.do", broken.encode())
        self.assertEqual(result.method, "builtin-hwpml")
        self.assertIn("소상공인 정책자금 지원 조례", result.text)
        self.assertTrue(any("부분 추출" in why for why in result.warnings))

    def test_real_file_with_dtd_entities(self):
        # 실제 복지로 첨부(조례 HWPML, DTD 엔티티 포함) — 실패 없이 조문이 읽혀야 한다
        data = (FIXTURES / "hwpml_ordinance.hwpml").read_bytes()
        result = attachments.extract_text("download.do", data)
        self.assertEqual(result.method, "hwpml")
        self.assertEqual(result.warnings, [])
        self.assertIn("고창군 복지급여 등 지원에 관한 조례", result.text)
        self.assertIn("제1조(목적)", result.text)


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


class NulCharTest(unittest.TestCase):
    def test_drops_nul_that_database_would_reject(self):
        self.assertEqual(attachments.drop_nul("원본대조필\x00날인\x00"), "원본대조필날인")

    def test_extract_text_never_returns_nul(self):
        text = "중소기업 환경개선 지원 공고 원본대조필날인"
        data = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + text.encode("utf-16-le") + b"\x00\x00"
        result = attachments.extract_text("공고.hwp", data)
        self.assertNotIn("\x00", result.text)


class UnknownTest(unittest.TestCase):
    def test_unknown_extension(self):
        result = attachments.extract_text("공고.txt", b"plain")
        self.assertFalse(result.ok)
        self.assertTrue(result.warnings)


if __name__ == "__main__":
    unittest.main()
