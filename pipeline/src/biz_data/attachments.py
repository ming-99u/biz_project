"""첨부 공고문에서 텍스트를 꺼낸다.

기업마당 상세 HTML 에는 공고문 전문이 없고 `본문출력파일`(printFlpthNm) 안에 있다.
형식은 HWPX·PDF·HWP 가 섞여 온다.

  HWPX  = ZIP + OWPML(XML). 표준 라이브러리만으로 정확히 읽는다(가장 흔한 형식).
  PDF   = pypdf 가 있으면 정확히 읽는다. 없으면 내장 추출기(압축 스트림 + 텍스트 연산자)로
          시도한다 — 한글 CID 폰트는 글자가 깨질 수 있다.
  HWP   = 옛 바이너리(OLE) 형식. pyhwp 가 있으면 그것을 쓰고, 없으면 UTF-16 조각을 긁어
          모은다(부분 추출). 정확한 추출은 `hwp5txt`(pyhwp) 설치를 권한다.

추출에 실패해도 예외를 던지지 않고 warnings 에 이유를 남긴다 — 수집 전체가 멈추지 않게.
"""

from __future__ import annotations

import io
import re
import zipfile
import zlib
from dataclasses import dataclass, field
from xml.etree import ElementTree


@dataclass
class Extraction:
    text: str = ""
    method: str = ""
    warnings: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return bool(self.text.strip())


def kind_of(filename: str, data: bytes) -> str:
    name = (filename or "").lower()
    if data[:2] == b"PK":
        return "hwpx" if name.endswith(".hwpx") or b"Contents/section" in data[:4000] else "zip"
    if data[:5] == b"%PDF-":
        return "pdf"
    if data[:8] == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":
        return "hwp"
    if name.endswith(".hwpx"):
        return "hwpx"
    if name.endswith(".hwp"):
        return "hwp"
    if name.endswith(".pdf"):
        return "pdf"
    return "unknown"


def extract_text(filename: str, data: bytes) -> Extraction:
    kind = kind_of(filename, data)
    if kind == "hwpx":
        return extract_hwpx(data)
    if kind == "pdf":
        return extract_pdf(data)
    if kind == "hwp":
        return extract_hwp(data)
    return Extraction(warnings=[f"지원하지 않는 형식입니다: {filename or '(이름 없음)'}"])


# ── HWPX ────────────────────────────────────────────────────
_HWPX_TEXT = re.compile(r"<(?:hp:)?t(?:\s[^>]*)?>(.*?)</(?:hp:)?t>", re.S)


def extract_hwpx(data: bytes) -> Extraction:
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        return Extraction(warnings=["HWPX 압축을 열지 못했습니다."])

    sections = sorted(
        name for name in archive.namelist() if re.match(r"Contents/section\d+\.xml$", name)
    )
    if not sections:
        return Extraction(warnings=["HWPX 안에 section XML 이 없습니다."])

    chunks: list[str] = []
    for name in sections:
        raw = archive.read(name)
        try:
            root = ElementTree.fromstring(raw)
        except ElementTree.ParseError:
            # 잘린 XML 이어도 본문 텍스트는 정규식으로 건질 수 있다
            text = _HWPX_TEXT.sub(lambda m: m.group(1), raw.decode("utf-8", errors="replace"))
            chunks.append(_strip_tags(text))
            continue
        paragraphs: list[str] = []
        for para in root.iter():
            if para.tag.rsplit("}", 1)[-1] != "p":
                continue
            texts = [node.text or "" for node in para.iter() if node.tag.rsplit("}", 1)[-1] == "t"]
            line = "".join(texts).strip()
            if line:
                paragraphs.append(line)
        chunks.append("\n".join(paragraphs))

    text = "\n\n".join(chunk for chunk in chunks if chunk.strip())
    return Extraction(text=text.strip(), method="hwpx", warnings=[] if text.strip() else ["HWPX 에서 텍스트를 찾지 못했습니다."])


# ── PDF ─────────────────────────────────────────────────────
def extract_pdf(data: bytes) -> Extraction:
    try:
        from pypdf import PdfReader  # type: ignore
    except ImportError:
        return _extract_pdf_builtin(data)

    try:
        reader = PdfReader(io.BytesIO(data))
        pages = [(page.extract_text() or "").strip() for page in reader.pages]
    except Exception as error:  # 손상된 PDF — 내장 추출기로 한 번 더
        fallback = _extract_pdf_builtin(data)
        fallback.warnings.append(f"pypdf 로 읽지 못했습니다({type(error).__name__}).")
        return fallback

    text = "\n\n".join(page for page in pages if page)
    warnings = ["PDF 텍스트가 거의 없습니다 — 스캔 이미지 PDF일 수 있습니다."] if len(text.strip()) < 20 else []
    return Extraction(text=text.strip(), method="pypdf", warnings=warnings)


def _extract_pdf_builtin(data: bytes) -> Extraction:
    """pypdf 없이 — FlateDecode 스트림을 풀어 Tj/TJ 문자열만 모은다(한글 폰트는 깨질 수 있음)."""
    texts: list[str] = []
    for match in re.finditer(rb"stream\r?\n(.*?)endstream", data, re.S):
        chunk = match.group(1).strip(b"\r\n")
        try:
            chunk = zlib.decompress(chunk)
        except zlib.error:
            pass
        for raw in re.findall(rb"\((?:\\.|[^()\\])*\)", chunk):
            value = raw[1:-1]
            value = re.sub(rb"\\([()\\])", rb"\1", value)
            try:
                texts.append(value.decode("utf-8"))
            except UnicodeDecodeError:
                texts.append(value.decode("latin-1", errors="replace"))
    text = " ".join(part.strip() for part in texts if part.strip())
    return Extraction(
        text=text.strip(),
        method="builtin-pdf",
        warnings=["pypdf 가 없어 내장 추출기를 썼습니다 — 한글 글자가 깨질 수 있습니다."],
    )


# ── HWP (옛 바이너리) ────────────────────────────────────────
_HANGUL = re.compile(r"[가-힣]")


def extract_hwp(data: bytes) -> Extraction:
    try:  # pyhwp 가 있으면 정확하다
        from hwp5.hwp5txt import TextModel  # type: ignore
        from hwp5.xmlmodel import Hwp5File  # type: ignore
    except ImportError:
        return _extract_hwp_builtin(data)

    try:
        with Hwp5File(io.BytesIO(data)) as hwp:
            model = TextModel(hwp)
            text = "\n".join(model.texts())
        return Extraction(text=text.strip(), method="pyhwp", warnings=[] if text.strip() else ["HWP 에서 텍스트를 찾지 못했습니다."])
    except Exception as error:
        fallback = _extract_hwp_builtin(data)
        fallback.warnings.append(f"pyhwp 로 읽지 못했습니다({type(error).__name__}).")
        return fallback


def _extract_hwp_builtin(data: bytes) -> Extraction:
    """UTF-16LE 로 저장된 한글 조각을 긁어 모은다(부분 추출)."""
    text = data.decode("utf-16-le", errors="ignore")
    runs = re.findall(r"[가-힣A-Za-z0-9()\[\]{}.,%~·\-/·\s]{6,}", text)
    cleaned = [re.sub(r"\s{2,}", " ", run).strip() for run in runs]
    cleaned = [run for run in cleaned if len(_HANGUL.findall(run)) >= 2]
    joined = "\n".join(dict.fromkeys(cleaned))
    return Extraction(
        text=joined.strip(),
        method="builtin-hwp",
        warnings=["HWP 는 부분 추출입니다. 정확히 꺼내려면 pyhwp(hwp5txt)를 설치하세요."],
    )


def _strip_tags(text: str) -> str:
    return re.sub(r"<[^>]+>", "", text)
