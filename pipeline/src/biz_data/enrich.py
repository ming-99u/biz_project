"""첨부 파일 내려받기·텍스트 추출 — 수집한 공고에 `attachment_text` 를 붙인다.

가드(기업마당 첨부는 수 MB 짜리 HWPX·PDF 가 흔하다):

  * 공고당 파일 수(max_files, 기본 12개 — 읽을 수 있는 첨부는 전부) · 파일당 용량(max_file_bytes, 기본 8MB)
  * 파일당 타임아웃(timeout, 기본 30초) · 전체 시간 예산(budget_seconds, 기본 240초)
  * 글자수는 자르지 않는다 — 폭주 방지 상한만 둔다(파일당 attachments.MAX_TEXT_CHARS, 공고당 max_chars).
    상한에 걸린 파일은 meta 에 `truncated: true`
  * 읽은(또는 읽으려다 실패한) 파일의 meta 에는 `full: true` · `ok` 가 붙는다 — 옛 한도로 잘린 본문과 구분한다
  * 디스크 캐시(cache_dir) — 같은 파일을 다시 받지 않는다(토큰 만료에도 강함)
  * 같은 문서의 hwp·pdf 가 같이 올라왔을 때, hwp 추출이 부실(글꼴 깨짐·큰 파일인데 몇백 자)하면 pdf 를 더 읽어
    나은 쪽을 쓴다 — 배포용 HWP 가 일부만 풀려도 예전에는 pdf 를 건너뛰었다(2026-12-12)

첨부 URL 의 downloadToken 은 시간이 지나면 만료된다. 만료되면 공고 상세 페이지를
한 번 다시 받아 새 링크를 찾는다(웹 다운로드 링크의 atchFileId 로 매칭).

실패는 예외가 아니라 meta 의 warning 으로 남긴다 — 한 공고의 첨부가 깨져도
수집 전체가 멈추지 않아야 한다.
"""

from __future__ import annotations

import hashlib
import re
import time
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable

from . import attachments
from . import normalize
from .models import MAX_ATTACHMENT_CHARS, NormalizedProgram

USER_AGENT = attachments.USER_AGENT

# 첨부를 내려받았는데도 글자를 못 뽑는 공고(스캔 이미지 PDF 등)를 몇 번까지 다시 시도할지.
# 이만큼 실패하면 `extra.attach_skip` 을 달아 다음 수집부터 건너뛴다 — 매일 같은 파일을 받아
# 첨부 예산(시간·트래픽)을 쓰지 않게(2026-12-05).
SCAN_RETRY_LIMIT = 3

# 공고 하나에서 읽는 첨부 파일 수 상한
MAX_FILES = 12

# 부실 추출 판정 — 같은 문서에 pdf 가 같이 올라왔을 때 '이 hwp 부터 다시 읽어야 하나'를 가른다(2026-12-12).
# 글꼴이 깨진 배포용 HWP 는 파일은 멀쩡한데 글자가 100여 자만 풀린다 — 예전에는 글자가 조금이라도 나오면
# 같은 문서의 pdf 를 건너뛰어, 원본 pdf 를 영영 읽지 않았다.
MIN_USEFUL_CHARS = 400
BIG_FILE_BYTES = 40_000
_REPLACEMENT = re.compile(r"[\ufffd\u0000]")
_GARBLED_WARNING = re.compile(r"글꼴|인코딩|깨")


def _garbled(text: str) -> bool:
    """글자가 깨져 읽을 수 없는가 — 깨진 글자(·NUL)가 많거나, 한글이 거의 없을 때."""
    sample = (text or "")[:4000]
    if not sample.strip():
        return True
    if len(_REPLACEMENT.findall(sample)) / len(sample) > 0.02:
        return True
    letters = [ch for ch in sample if ch.isalpha()]
    if len(letters) >= 40:
        hangul = sum(1 for ch in letters if "가" <= ch <= "힣")
        if hangul / len(letters) < 0.35:
            return True
    return False


def _weak(meta: dict, text: str) -> bool:
    """이 추출을 믿기 어려운가 — 읽히긴 했지만 부실하면 같은 문서의 다른 형식을 더 읽어 본다."""
    if not meta.get("ok") or not (text or "").strip():
        return True
    if meta.get("garbled"):
        return True  # 글꼴이 깨진 PDF 등 — 같은 문서의 HWP/HWPX 를 더 읽어 본다(2026-12-19)
    if meta.get("partial"):
        return True  # 줄이 토막난 PDF 추출(2026-12-20) — 같은 문서의 다른 형식을 더 읽어 본다
    if any(_GARBLED_WARNING.search(str(warning)) for warning in meta.get("warnings") or []):
        return True
    # 큰 파일에서 몇백 자밖에 안 나왔다 — 표·본문 대부분이 안 풀린 것으로 본다
    if int(meta.get("chars") or 0) < MIN_USEFUL_CHARS and int(meta.get("bytes") or 0) >= BIG_FILE_BYTES:
        return True
    return _garbled(text)


@dataclass
class AttachConfig:
    max_files: int = MAX_FILES
    max_file_bytes: int = 8_000_000
    max_chars: int = MAX_ATTACHMENT_CHARS
    timeout: float = 30
    budget_seconds: float = 240
    cache_dir: Path | None = None


@dataclass
class EnrichStats:
    programs: int = 0
    tried: int = 0
    ok: int = 0
    failed: int = 0
    skipped: int = 0
    chars: int = 0
    warnings: list[str] = field(default_factory=list)

    def as_dict(self) -> dict[str, object]:
        return {
            "programs": self.programs,
            "tried": self.tried,
            "ok": self.ok,
            "failed": self.failed,
            "skipped": self.skipped,
            "chars": self.chars,
        }


def enrich(
    programs: Iterable[NormalizedProgram],
    *,
    config: AttachConfig | None = None,
    limit: int = 0,
    only_missing: bool = True,
    progress=None,
) -> EnrichStats:
    """공고 목록에 첨부 본문 텍스트를 채운다. limit=0 이면 조건에 맞는 전부."""
    config = config or AttachConfig()
    stats = EnrichStats()
    started = time.monotonic()
    for program in programs:
        stats.programs += 1
        if not program.attachments:
            stats.skipped += 1
            continue
        if only_missing and (program.attachment_text or "").strip():
            _apply_notice_period(program)
            stats.skipped += 1
            continue
        # 스캔 이미지 PDF 처럼 글자를 못 뽑는 공고는 여러 번 실패한 뒤에는 받지 않는다
        if program.extra.get("attach_skip"):
            stats.skipped += 1
            continue
        if limit and stats.tried >= limit:
            stats.skipped += 1
            continue
        if time.monotonic() - started > config.budget_seconds:
            stats.skipped += 1
            stats.warnings.append(f"시간 예산({config.budget_seconds:.0f}초)을 넘어 남은 첨부는 건너뛰었습니다.")
            continue
        stats.tried += 1
        texts: list[str] = []
        metas: list[dict] = []
        # 본문을 채택한 문서(확장자 제외) — 같은 문서의 다른 형식으로 바꿔 끼울 수 있게 자리를 기억한다
        read: dict[str, dict] = {}
        length = 0
        for attachment in program.attachments:
            if len(metas) >= config.max_files or length > config.max_chars:
                break
            # 같은 문서의 hwp·pdf(이름이 같고 확장자만 다름)는 하나만 읽는다 — 앞의 것을 못 읽었거나
            # 부실하게 읽었을 때만 다음 것을 받는다(2026-12-12: 글꼴 깨진 hwp 가 160자만 풀려도 통과했다)
            stem = Path((attachment.get("name") or "").strip()).stem.lower()
            held = read.get(stem) if stem else None
            if held is not None and not _weak(held["meta"], held["text"]):
                continue
            meta = _one(program, attachment, config)
            text = meta.pop("_text", "")
            metas.append(meta)
            if text:
                entry = f"[{meta.get('name', '첨부')}]\n{text}"
                if held is None:
                    read[stem] = {"meta": meta, "index": len(texts), "text": text, "entry": entry}
                    texts.append(entry)
                    length += len(entry) + (2 if len(texts) > 1 else 0)
                elif len(text) > len(held["text"]):
                    # 같은 문서의 다른 형식(pdf)이 더 잘 읽혔다 — 앞의 부실 추출을 바꿔 끼우고 표시를 남긴다
                    texts[held["index"]] = entry
                    length += len(entry) - len(held["entry"])
                    held["meta"]["superseded"] = meta.get("name") or ""
                    read[stem] = {"meta": meta, "index": held["index"], "text": text, "entry": entry}
                if length > config.max_chars:
                    meta["truncated"] = True  # 공고당 상한에 걸려 이 파일(부터)이 잘린다
            if progress:
                progress(program, meta)
        program.attachment_meta = metas
        if texts:
            joined = "\n\n".join(texts)
            if len(joined) > config.max_chars:
                joined = joined[: config.max_chars].rstrip() + "…"
            # HWP 표를 글자로 풀면 같은 줄이 여러 번 이어 붙는다(`노원 청년가게 호점 및 호점 카페 …` 반복).
            # 화면 발췌·AI 해설이 그 쓰레기를 읽지 않게 저장 전에 한 번 줄인다(2026-12-09).
            program.attachment_text = _collapse_repeats_in_text(joined)
            stats.ok += 1
            stats.chars += len(program.attachment_text)
            _apply_notice_period(program)
        else:
            stats.failed += 1
            # 내려받기는 됐는데 글자를 못 뽑은 경우만 센다 — 링크 만료·일시 오류는 다시 시도할 값이 있다
            if metas and all(meta.get("bytes") for meta in metas):
                _note_extraction_failure(program)
    return stats


def _collapse_repeats_in_text(text: str) -> str:
    """첨부 본문의 줄마다 바로 이어서 되풀이된 말을 한 번만 남긴다(normalize.collapse_repeats)."""
    if not text:
        return text
    return "\n".join(normalize.collapse_repeats(line) for line in text.splitlines())


def _apply_notice_period(program: NormalizedProgram) -> bool:
    """원문 신청기간 칸이 비었거나 엉뚱하면 공고문의 '신청기간' 줄로 바로잡는다.

    2026-12-09 라이브: 화성시 안전-Up(127492)은 기업마당 신청기간 칸이 `2026.10.26 ~ 2027.11.30`
    으로 와서(사업기간을 잘못 적은 것으로 보임) 이미 끝난 공고가 '접수중'으로 나갔다.
    공고문에 적힌 기간을 확인할 수 있을 때만 바꾼다 — 없으면 그대로 둔다.
    """
    start, end = program.apply_start, program.apply_end
    needs_fix = not end or normalize.implausible_period(start, end)
    if not needs_fix:
        return False
    found = normalize.period_from_notice(program.attachment_text)
    if not found:
        return False
    new_start, new_end = found
    # 2027-01-02: 128631 — 원문 기간 표가 두 자리 연도(`’27. 1. 6. ~ 1. 20.`)일 때 시작일을 못 읽고
    # 끝 날짜만(`2028-01-20`) 돌려받아 그대로 덮었다. 시작·끝이 둘 다 있고 기간이 정상일 때만 바꾼다.
    if not new_start or not new_end or normalize.implausible_period(new_start, new_end):
        return False
    program.apply_start, program.apply_end = new_start, new_end
    program.status = normalize.recruit_status(new_start, new_end)
    program.extra["period_from"] = "attachment"
    return True


def _note_extraction_failure(program: NormalizedProgram) -> None:
    """글자를 못 뽑은 횟수를 program.extra 에 쌓고, 한도에 닿으면 영구 보류로 표시한다."""
    failures = int(program.extra.get("attach_fail") or 0) + 1
    program.extra["attach_fail"] = failures
    if failures >= SCAN_RETRY_LIMIT:
        program.extra["attach_skip"] = True


def _one(program: NormalizedProgram, attachment: dict[str, str], config: AttachConfig) -> dict:
    name = (attachment.get("name") or "").strip()
    url = (attachment.get("url") or "").strip()
    # full = 옛 한도(8,000자·파일 2개)가 아닌 새 방식으로 처리했다는 표시. 못 읽은 파일도 처리했으면 full 이다(ok=false)
    meta: dict[str, object] = {"name": name, "url": url, "full": True, "ok": False}
    if not url:
        meta["warning"] = "첨부 URL 이 없습니다."
        return meta

    data, resolved, warning = _download(program, attachment, config)
    if data is None:
        meta["warning"] = warning or "내려받지 못했습니다."
        return meta

    meta["bytes"] = len(data)
    extraction = attachments.extract_text(name or resolved, data)
    meta["kind"] = attachments.kind_of(name or resolved, data)
    meta["method"] = extraction.method
    meta["chars"] = len(extraction.text)
    meta["tables"] = extraction.tables
    if extraction.warnings:
        meta["warnings"] = extraction.warnings[:4]
    if extraction.truncated:
        meta["truncated"] = True
    if extraction.garbled:
        # 화면·해설이 '원문에서 확인' 안내를 달 수 있게 표시를 남긴다
        meta["garbled"] = True
    if extraction.partial:
        # 2026-12-20: 글자는 읽히지만 줄이 토막난 PDF 추출 — 상세가 '일부 내용만 확인됨' 배지를 단다
        meta["partial"] = True
    if extraction.ok:
        meta["ok"] = True
        # 본문은 attachment_text 로 모으고 meta 에는 남기지 않는다. NUL 은 뺀다 — Postgres text 가 담지 못해 저장이 통째로 실패한다
        meta["_text"] = extraction.text.replace("\x00", "")
    else:
        meta["warning"] = (extraction.warnings[0] if extraction.warnings else "텍스트를 찾지 못했습니다.")
    return meta


def _download(program: NormalizedProgram, attachment: dict[str, str], config: AttachConfig) -> tuple[bytes | None, str, str | None]:
    url = attachment["url"]
    cached = _cache_path(program, attachment, config.cache_dir)
    if cached and cached.exists() and 0 < cached.stat().st_size <= config.max_file_bytes:
        return cached.read_bytes(), url, None

    errors: list[str] = []
    for candidate in [url, None]:  # 원래 링크 → (실패 시) 상세 페이지에서 새 링크
        target = candidate or _fresh_url(program, attachment)
        if not target:
            continue
        try:
            downloaded = attachments.fetch_attachment(
                target,
                max_bytes=config.max_file_bytes,
                timeout=config.timeout,
                referer=program.url or None,
            )
        except attachments.AttachmentError as error:
            errors.append(str(error))
            continue
        if cached:
            cached.parent.mkdir(parents=True, exist_ok=True)
            cached.write_bytes(downloaded.data)
        return downloaded.data, downloaded.url, None
    return None, url, " / ".join(errors[:2]) or "첨부를 받지 못했습니다."


def _cache_path(program: NormalizedProgram, attachment: dict[str, str], cache_dir: Path | None) -> Path | None:
    if not cache_dir:
        return None
    key = _atch_key(attachment.get("url", "")) or attachment.get("name", "file")
    digest = hashlib.sha1(f"{program.id}|{key}".encode("utf-8")).hexdigest()[:16]
    suffix = Path(attachment.get("name") or "file").suffix or ".bin"
    return Path(cache_dir) / f"{program.source}_{program.source_id}_{digest}{suffix}"


_ATCh = re.compile(r"atchFileId=([A-Za-z0-9_]+)")
_FILE_SN = re.compile(r"fileSn=(\d+)")


def _atch_key(url: str) -> str:
    match = _ATCh.search(url)
    if not match:
        return ""
    sn = _FILE_SN.search(url)
    return f"{match.group(1)}_{sn.group(1) if sn else '0'}"


def _fresh_url(program: NormalizedProgram, attachment: dict[str, str]) -> str | None:
    """상세 페이지에서 같은 atchFileId·fileSn 의 새 다운로드 링크를 찾는다."""
    key = _atch_key(attachment.get("url", ""))
    if not program.url or not key:
        return None
    try:
        request = urllib.request.Request(program.url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(request, timeout=30) as response:
            html = response.read().decode("utf-8", "replace")
    except Exception:  # noqa: BLE001 - 링크 재탐색 실패는 조용히 넘어간다
        return None
    atch_id, _, sn = key.partition("_")
    pattern = re.compile(
        r'href="([^"]*fileDown\.do\?[^"]*atchFileId=' + re.escape(atch_id) + r'&(?:amp;)?fileSn=' + re.escape(sn) + r'[^"]*)"',
    )
    match = pattern.search(html)
    if not match:
        return None
    href = match.group(1).replace("&amp;", "&")
    if href.startswith("/"):
        parts = urllib.parse.urlsplit(program.url)
        href = f"{parts.scheme}://{parts.netloc}{href}"
    return href
