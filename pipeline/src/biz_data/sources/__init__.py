"""출처 어댑터 — 출처별로 목록을 받아 NormalizedProgram 으로 바꾼다."""

from __future__ import annotations

from .bizinfo import Bizinfo
from .kstartup import KStartup

ADAPTERS = {adapter.name: adapter for adapter in (Bizinfo(), KStartup())}


def adapter(name: str):
    try:
        return ADAPTERS[name]
    except KeyError:
        raise KeyError(f"모르는 출처입니다: {name} (사용 가능: {', '.join(ADAPTERS)})") from None


__all__ = ["ADAPTERS", "adapter", "Bizinfo", "KStartup"]
