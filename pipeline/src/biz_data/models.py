"""수집 결과 하나의 표준 모양 — 출처가 달라도 같은 필드로 맞춘다.

web 쪽(lib/programs.ts)이 읽는 필드와 이름을 맞춘다. 필드를 바꾸면 양쪽을 함께 고친다.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import asdict, dataclass, field
from typing import Any

# 공고 하나의 첨부 본문(전문) 상한 — 자르려는 한도가 아니라 폭주 방지용이다(2026-12-08, 전문 저장)
MAX_ATTACHMENT_CHARS = 600_000
# 규칙 가공(refine.build_guide)과 행(to_dict)에 넘기는 분량 — 예전 저장 한도 그대로. 전문은 AI 가 읽는다
RULE_CHARS = 8_000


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
    # 공고문 첨부에서 뽑은 본문 텍스트와 추출 정보(형식·방법·글자수·주의)
    attachment_text: str = ""
    attachment_meta: list[dict[str, Any]] = field(default_factory=list)
    updated_at: str | None = None
    extra: dict[str, Any] = field(default_factory=dict)

    @property
    def id(self) -> str:
        return f"{self.source}:{self.source_id}"

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        data["id"] = self.id
        data["content_hash"] = self.content_hash()
        data["attachment_hash"] = self.attachment_hash()
        if len(data.get("attachment_text") or "") > RULE_CHARS:
            data["attachment_text"] = data["attachment_text"][:RULE_CHARS].rstrip() + "…"
        return data

    def attachment_hash(self) -> str:
        """첨부 본문 해시(전문 기준) — 첨부가 바뀌면 2차 가공을 다시 돌리라는 신호."""
        text = (self.attachment_text or "").strip()
        return hashlib.sha256(text.encode("utf-8")).hexdigest()[:32] if text else ""

    def content_hash(self) -> str:
        """같은 공고를 다시 받아도 같은 값 — 멱등 적재의 기준(제목·기간·요약)."""
        payload = json.dumps(
            [self.name, self.apply_start, self.apply_end, self.summary, self.target, self.url],
            ensure_ascii=False,
            sort_keys=True,
        )
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:32]
