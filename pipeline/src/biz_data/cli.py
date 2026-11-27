"""수집 CLI.

  python -m biz_data collect --source bizinfo --pages 3 --out ../web/data/programs.json
  python -m biz_data collect --source kstartup --pages 1 --out ../web/data/kstartup.json
  python -m biz_data extract downloads/공고문.hwpx          # 첨부 텍스트 확인
  python -m biz_data fetch-attachment <url> --name 공고문.hwpx  # 받아서 텍스트까지

환경변수: BIZINFO_API_KEY(기업마당), GOV_API_KEY(K-Startup). 키는 출력에 남기지 않는다.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.request
from pathlib import Path

from . import config
from .attachments import extract_text
from .sources import adapter


def _write(path: Path, payload: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def cmd_collect(args: argparse.Namespace) -> int:
    source = adapter(args.source)
    if args.source == "bizinfo":
        programs = source.collect(pages=args.pages, category=args.category)
    else:
        programs = source.collect(pages=args.pages)
    programs.sort(key=lambda p: (-p.views, p.apply_end or "9999-12-31"))
    if args.limit:
        programs = programs[: args.limit]
    rows = [p.to_dict() for p in programs]
    if args.out:
        _write(Path(args.out), rows)
        print(f"{len(rows)}건 → {args.out}")
    else:
        print(json.dumps(rows, ensure_ascii=False, indent=2))
    counts: dict[str, int] = {}
    for row in rows:
        counts[row["status"]] = counts.get(row["status"], 0) + 1
    print("상태:", ", ".join(f"{k} {v}" for k, v in sorted(counts.items())))
    return 0


def cmd_extract(args: argparse.Namespace) -> int:
    path = Path(args.path)
    result = extract_text(path.name, path.read_bytes())
    print(f"[{result.method or '실패'}] {len(result.text)}자")
    for warning in result.warnings:
        print("주의:", warning)
    print("-----")
    print(result.text[: args.chars])
    return 0 if result.ok else 1


def cmd_fetch_attachment(args: argparse.Namespace) -> int:
    request = urllib.request.Request(args.url, headers={"User-Agent": "biz-data/0.1"})
    with urllib.request.urlopen(request, timeout=60) as response:
        data = response.read()
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    saved = out_dir / (args.name or "attachment.bin")
    saved.write_bytes(data)
    result = extract_text(saved.name, data)
    print(f"{saved} ({len(data):,} bytes) — [{result.method or '실패'}] {len(result.text)}자")
    for warning in result.warnings:
        print("주의:", warning)
    print("-----")
    print(result.text[: args.chars])
    return 0 if result.ok else 1


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="biz-data", description="사장님 정책자금 알리미 수집 도구")
    sub = parser.add_subparsers(dest="command", required=True)

    collect = sub.add_parser("collect", help="공고를 받아 JSON 으로 저장")
    collect.add_argument("--source", default="bizinfo", choices=["bizinfo", "kstartup"])
    collect.add_argument("--pages", type=int, default=1)
    collect.add_argument("--limit", type=int, default=0, help="저장할 최대 건수(0=전부)")
    collect.add_argument("--category", default=None, help="기업마당 분야 코드(01 금융, 06 창업, 07 경영 …)")
    collect.add_argument("--out", default=None)
    collect.set_defaults(func=cmd_collect)

    extract = sub.add_parser("extract", help="첨부 파일에서 텍스트 추출")
    extract.add_argument("path")
    extract.add_argument("--chars", type=int, default=2000)
    extract.set_defaults(func=cmd_extract)

    fetch = sub.add_parser("fetch-attachment", help="첨부 URL 을 받아 텍스트 추출")
    fetch.add_argument("url")
    fetch.add_argument("--name", default=None)
    fetch.add_argument("--out-dir", default="downloads")
    fetch.add_argument("--chars", type=int, default=2000)
    fetch.set_defaults(func=cmd_fetch_attachment)

    args = parser.parse_args(argv)
    try:
        return args.func(args)
    except RuntimeError as error:
        print(f"오류: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
