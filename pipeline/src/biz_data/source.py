"""공고문 전문(첨부에서 뽑은 글자)을 조각으로 나눠 읽기 — 조각·확인표·전문 표시.

AI 는 긴 원문을 조각(`parts`)으로 끊어 1번부터 끝까지 읽고, 읽은 조각의 확인표(`receipt`)를 순서대로 돌려준다.
ai_refine.apply 가 지금 DB 전문으로 같은 확인표를 다시 계산해 맞춰 본다(모아 시리즈 공통 — 이름·동작이 같다).
"""

from __future__ import annotations

import hashlib
from typing import Any

PART_CHARS = 15_000


def split(text: str) -> list[str]:
    """줄 경계에서 PART_CHARS 이하로 나눈다. 한 줄이 더 길면 그 줄만 강제로 자른다. 이어 붙이면 원문(앞뒤 공백 제외)이다."""
    out: list[str] = []
    part = ""
    for line in (text or "").strip().splitlines(keepends=True):
        if part and len(part) + len(line) > PART_CHARS:
            out.append(part)
            part = ""
        while len(line) > PART_CHARS:
            out.append(line[:PART_CHARS])
            line = line[PART_CHARS:]
        part += line
    if part:
        out.append(part)
    return out


def receipt(program_id: str, n: int, text: str) -> str:
    """조각 하나의 확인표 — 그 조각 본문을 받아야만 알 수 있다."""
    return hashlib.sha256(f"{program_id}\n{n}\n{text}".encode("utf-8")).hexdigest()[:10]


def parts(program_id: str, text: str) -> list[dict[str, Any]]:
    return [
        {"n": n, "receipt": receipt(program_id, n, chunk), "text": chunk}
        for n, chunk in enumerate(split(text), start=1)
    ]


def info(text: str, meta: list[dict[str, Any]] | None) -> dict[str, Any]:
    """원문 한 건의 크기·파일 목록 — 못 읽은 파일(ok=false)은 warning 과 함께 싣는다."""
    files: list[dict[str, Any]] = []
    for item in meta or []:
        chars = int(item.get("chars") or 0)
        entry: dict[str, Any] = {
            "name": str(item.get("name") or ""),
            "chars": chars,
            # 옛 meta 에는 ok 가 없다 — 글자를 뽑았으면 읽은 것으로 본다
            "ok": bool(item["ok"]) if "ok" in item else chars > 0,
        }
        if item.get("warning"):
            entry["warning"] = str(item["warning"])
        files.append(entry)
    return {
        "chars": len(text or ""),
        "parts": len(split(text)),
        "files": files,
        "truncated": any(bool(item.get("truncated")) for item in meta or []),
    }


def is_full(row: dict[str, Any]) -> bool:
    """전문이 채워졌나 — 첨부가 없거나, attachment_meta 의 모든 항목이 새 방식(full=true)으로 읽은 것."""
    if not row.get("attachments"):
        return True
    meta = row.get("attachment_meta") or []
    return bool(meta) and all(bool(item.get("full")) for item in meta)
