"""HTTP 호출 — 표준 라이브러리만 쓴다(설치 없이 테스트가 돌게).

* 타임아웃 기본 30초, 5xx·타임아웃은 2회까지 재시도(지수 백오프)
* 인증키가 들어간 URL 은 예외 메시지에서 가린다 — 로그에 키가 남지 않게
"""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

USER_AGENT = "biz-data/0.1 (+https://mmooaa.com)"
REDACT_KEYS = ("crtfcKey", "serviceKey", "auth", "key")


class ApiError(RuntimeError):
    pass


def _redact(url: str) -> str:
    parts = urllib.parse.urlsplit(url)
    query = urllib.parse.parse_qsl(parts.query, keep_blank_values=True)
    safe = [(k, "***" if k in REDACT_KEYS else v) for k, v in query]
    return urllib.parse.urlunsplit((parts.scheme, parts.netloc, parts.path, urllib.parse.urlencode(safe), ""))


def get_text(url: str, params: dict[str, Any] | None = None, *, timeout: float = 30, retries: int = 4) -> str:
    """GET 한 번 — 네트워크 오류·5xx 는 2·4·8·16초 쉬며 다시 한다(2026-12-12 23:15Z 기업마당 일시 URLError 로 수집 실패)."""
    if params:
        query = urllib.parse.urlencode({k: v for k, v in params.items() if v is not None}, doseq=True)
        url = f"{url}{'&' if '?' in url else '?'}{query}"
    last: Exception | None = None
    for attempt in range(retries + 1):
        request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json, application/xml;q=0.9, */*;q=0.8"})
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                charset = response.headers.get_content_charset() or "utf-8"
                return response.read().decode(charset, errors="replace")
        except urllib.error.HTTPError as error:
            last = error
            if error.code < 500:
                raise ApiError(f"HTTP {error.code} — {_redact(url)}") from error
        except (urllib.error.URLError, TimeoutError) as error:
            last = error
        if attempt < retries:
            time.sleep(min(16, 2 ** (attempt + 1)))
    raise ApiError(f"요청이 실패했습니다({type(last).__name__}) — {_redact(url)}")


def get_json(url: str, params: dict[str, Any] | None = None, **kwargs: Any) -> Any:
    text = get_text(url, params, **kwargs)
    try:
        return json.loads(text)
    except json.JSONDecodeError as error:
        raise ApiError(f"JSON 이 아닌 응답입니다 — {text[:200]!r}") from error
