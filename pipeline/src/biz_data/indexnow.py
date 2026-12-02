"""IndexNow — 새로 올라온 공고 URL 을 검색엔진에 바로 알린다.

구글은 신생 도메인의 색인이 며칠~몇 주 걸리지만, ChatGPT Search 는 Bing 인덱스를 쓴다.
매일 아침 2차 가공·반영이 끝나면 그날 새로 들어온(또는 내용이 바뀐) 공고 URL 을
`https://api.indexnow.org/indexnow` 로 보내, 당일 후보에 오르게 한다(2026-12-02).

키 파일: `{사이트}/{(KEY)}.txt` 가 KEY 와 같은 글자를 돌려줘야 한다 — 웹 쪽은
`web/app/<KEY>.txt/route.ts` 이고, 값은 `web/lib/indexnow.ts` 의 `INDEXNOW_KEY` 와 같아야 한다
(`pipeline/tests/test_indexnow.py` 가 두 값을 대조한다).

환경변수
  NEXT_PUBLIC_SITE_URL (또는 INDEXNOW_SITE) — 알릴 사이트의 기준 주소. 없으면 보내지 않는다
  (도메인을 코드에 박지 않는다 — CLAUDE.md 규칙 1).
"""

from __future__ import annotations

import json
import re
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Callable, Iterable

from . import config

API = "https://api.indexnow.org/indexnow"

# 웹 `web/lib/indexnow.ts` 와 같은 값이어야 한다(테스트가 대조한다). 8~128자 16진수.
KEY = "b4c9e5a17d3f2608b1c4e7a9d2f50618"
KEY_PATTERN = re.compile(r"^[0-9a-f]{8,128}$")

# 한 번에 보내는 URL 수 — 남는 것은 다음 실행이 어차피 보낸다(과호출 방지)
MAX_URLS = 200

USER_AGENT = "biz-data/0.3 (+https://mmooaa.com)"


class IndexNowError(RuntimeError):
    pass


def site_base() -> str | None:
    """알릴 사이트 주소 — 환경변수에서만 읽고 끝의 `/` 를 뗀다."""
    raw = config.get("INDEXNOW_SITE") or config.get("NEXT_PUBLIC_SITE_URL") or config.get("SITE_URL")
    if not raw:
        return None
    raw = raw.strip().rstrip("/")
    if not raw.startswith(("https://", "http://")):
        return None
    return raw


def program_urls(ids: Iterable[str], base: str | None = None) -> list[str]:
    """공고 id 목록 → 상세 URL 목록. 중복은 한 번만, 최대 MAX_URLS."""
    root = (base or site_base() or "").rstrip("/")
    if not root:
        return []
    urls: list[str] = []
    seen: set[str] = set()
    for program_id in ids:
        pid = str(program_id or "").strip()
        if not pid:
            continue
        # 사이트맵·화면 링크와 같은 인코딩(encodeURIComponent)을 쓴다
        url = f"{root}/programs/{urllib.parse.quote(pid, safe='')}"
        if url in seen:
            continue
        seen.add(url)
        urls.append(url)
        if len(urls) >= MAX_URLS:
            break
    return urls


def payload(urls: list[str], base: str | None = None, key: str = KEY) -> dict[str, Any]:
    """IndexNow 요청 본문 — host·key·keyLocation·urlList."""
    root = (base or site_base() or "").rstrip("/")
    if not root:
        raise IndexNowError("사이트 주소(NEXT_PUBLIC_SITE_URL)가 없습니다")
    host = urllib.parse.urlsplit(root).hostname or ""
    if not host:
        raise IndexNowError("사이트 주소에서 호스트를 읽지 못했습니다")
    return {
        "host": host,
        "key": key,
        "keyLocation": f"{root}/{key}.txt",
        "urlList": urls,
    }


def _post(body: dict[str, Any], *, timeout: float = 20) -> int:
    data = json.dumps(body, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(
        API,
        data=data,
        headers={"Content-Type": "application/json; charset=utf-8", "User-Agent": USER_AGENT},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status
    except urllib.error.HTTPError as error:
        # 202 Accepted·200 OK 가 정상. 4xx 는 키·본문 문제 — 상태 코드만 남긴다
        return error.code
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        raise IndexNowError(f"IndexNow 전송 실패({type(error).__name__})") from error


def submit(
    ids: Iterable[str],
    *,
    base: str | None = None,
    key: str = KEY,
    sender: Callable[[dict[str, Any]], int] | None = None,
) -> dict[str, Any]:
    """새·갱신 공고 id 를 IndexNow 로 보낸다. 실패해도 예외를 올리지 않고 결과에 담는다.

    돌려주는 값: {"urls": n, "status": int|None, "skipped": 이유|None, "error": str|None}
    """
    if not KEY_PATTERN.match(key):
        return {"urls": 0, "status": None, "skipped": "키 형식이 아닙니다", "error": None}
    root = (base or site_base() or "").rstrip("/")
    if not root:
        return {"urls": 0, "status": None, "skipped": "NEXT_PUBLIC_SITE_URL 이 없습니다", "error": None}
    urls = program_urls(ids, root)
    if not urls:
        return {"urls": 0, "status": None, "skipped": "알릴 새 주소가 없습니다", "error": None}
    body = payload(urls, root, key)
    try:
        status = (sender or _post)(body)
    except IndexNowError as error:
        # 네트워크·타임아웃 — 다음 실행이 같은 주소를 다시 보낸다(멱등)
        return {"urls": len(urls), "status": None, "skipped": None, "error": str(error)}
    ok = status in (200, 202)
    return {
        "urls": len(urls),
        "status": status,
        "skipped": None,
        "error": None if ok else f"IndexNow 응답 HTTP {status}",
    }
