"""수집 결과 하나의 표준 모양 — 출처가 달라도 같은 필드로 맞춘다.

web 쪽(lib/programs.ts)이 읽는 필드와 이름을 맞춘다. 필드를 바꾸면 양쪽을 함께 고친다.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import asdict, dataclass, field
from typing import Any


@dataclass
class NormalizedProgram:
    source: str
    source_id: str
    name: str
    url: str = ""
    category: str = ""
    subcategory: str = ""
    region: str = "전국"
    provider: str = ""
    agency: str = ""
    contact: str = ""
    target: str = ""
    summary: str = ""
    apply_method: str = ""
    apply_start: str | None = None
    apply_end: str | None = None
    status: str = "unknown"
    views: int = 0
    hashtags: list[str] = field(default_factory=list)
    attachments: list[dict[str, str]] = field(default_factory=list)
    updated_at: str | None = None
    extra: dict[str, Any] = field(default_factory=dict)

    @property
    def id(self) -> str:
        return f"{self.source}:{self.source_id}"

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        data["id"] = self.id
        data["content_hash"] = self.content_hash()
        return data

    def content_hash(self) -> str:
        """같은 공고를 다시 받아도 같은 값 — 멱등 적재의 기준(제목·기간·요약)."""
        payload = json.dumps(
            [self.name, self.apply_start, self.apply_end, self.summary, self.target, self.url],
            ensure_ascii=False,
            sort_keys=True,
        )
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:32]
