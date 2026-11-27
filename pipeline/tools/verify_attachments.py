"""첨부 추출기 실데이터 점검 — HWP·HWPX·PDF 가 깨지지 않고 읽히는지 확인한다.

  1) 폴더의 파일:
     python tools/verify_attachments.py samples/            # 파일마다 방식·글자수·표 개수
     python tools/verify_attachments.py samples/ --show 400 # 앞 400자까지 출력

  2) 기업마당 공고 번호(공개 웹에서 첨부를 직접 받는다 — API 키 불필요):
     python tools/verify_attachments.py --bizinfo PBLN_000000000127466 PBLN_000000000128155

종료 코드: 지원 형식(HWP/HWPX/PDF) 중 하나라도 글자를 못 뽑으면 1.
"""

from __future__ import annotations

import argparse
import re
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from biz_data import attachments  # noqa: E402

BASE = "https://www.bizinfo.go.kr"
UA = {"User-Agent": "Mozilla/5.0 (compatible; biz-data-verify/0.2)"}


def fetch(url: str) -> bytes:
    request = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(request, timeout=45) as response:
        return response.read()


def bizinfo_files(pblanc_id: str) -> list[tuple[str, bytes]]:
    """공고 상세 페이지에서 첨부 파일을 받아 (이름, 바이트) 목록으로."""
    page_url = f"{BASE}/sii/siia/selectSIIA200Detail.do?pblancId={pblanc_id}"
    html = fetch(page_url).decode("utf-8", "replace")
    found = re.findall(r'href="(/cmm/fms/fileDown\.do\?[^"]+)"[^>]*title="첨부파일 ([^"]+?) 다운로드"', html)
    if not found:
        found = re.findall(r'href="([^"]*fileDown\.do\?[^"]+)"[^>]*title="[^"]*첨부파일 ([^"]+?)[^"]*"', html)
    files: list[tuple[str, bytes]] = []
    for href, name in found:
        url = BASE + href if href.startswith("/") else href
        request = urllib.request.Request(url, headers={**UA, "Referer": page_url})
        with urllib.request.urlopen(request, timeout=60) as response:
            files.append((name, response.read()))
    return files


def report(name: str, data: bytes, *, show: int = 0) -> bool:
    result = attachments.extract_text(name, data)
    kind = attachments.kind_of(name, data)
    supported = kind in ("hwp", "hwpx", "pdf")
    mark = "OK " if result.ok else ("!! " if supported else "-- ")
    print(f"{mark}{name[:60]:60} [{kind:9}] {result.method or '-':10} {len(result.text):6}자 표 {result.tables:2}개 {len(data)/1024:7.1f}KB")
    for warning in result.warnings[:2]:
        print(f"     · {warning}")
    if show and result.text:
        preview = result.text[:show].replace("\n", " ⏎ ")
        print(f"     → {preview}")
    return result.ok if supported else True


def main() -> int:
    parser = argparse.ArgumentParser(description="첨부 추출기 실데이터 점검")
    parser.add_argument("paths", nargs="*", help="파일 또는 폴더")
    parser.add_argument("--bizinfo", nargs="*", default=[], help="기업마당 공고 번호(PBLN_…)")
    parser.add_argument("--show", type=int, default=0, help="앞에서 몇 자까지 보여 줄지")
    parser.add_argument("--max-files", type=int, default=3, help="공고당 확인할 첨부 수")
    args = parser.parse_args()

    failures = 0
    checked = 0
    for path_text in args.paths:
        path = Path(path_text)
        files = sorted(p for p in path.rglob("*") if p.is_file()) if path.is_dir() else [path]
        for file in files:
            checked += 1
            if not report(file.name, file.read_bytes(), show=args.show):
                failures += 1

    for pblanc_id in args.bizinfo:
        print(f"\n== {pblanc_id}")
        try:
            found = bizinfo_files(pblanc_id)
        except Exception as error:  # noqa: BLE001 - 네트워크 문제는 보고만
            print(f"!! 첨부를 받지 못했습니다({type(error).__name__})")
            failures += 1
            continue
        if not found:
            print("!! 첨부 링크가 없습니다")
            continue
        for name, data in found[: args.max_files]:
            checked += 1
            if not report(name, data, show=args.show):
                failures += 1

    print(f"\n확인 {checked}개 · 글자 추출 실패 {failures}개")
    return 0 if failures == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
