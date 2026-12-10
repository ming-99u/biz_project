"""biz-data MCP 서버 (stdio) — Claude 가 AI 2차 가공을 할 때 쓴다.

도구는 ai_refine 의 함수를 그대로 부른다. 피클이 쓰는 `ai-export`·`ai-apply` 와 같은 함수라서 결과가 같다.
가공 판단(고를 글·검사·공개 조건)은 여기 넣지 않는다 — ai_refine.py 를 고친다.

  pip install "mcp>=2.3,<3"   # 이 서버만 쓰는 의존성 (수집·CI 에는 필요 없다)
  SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… PYTHONPATH=src python -m biz_data mcp
"""

from __future__ import annotations

from mcp.server.mcpserver import MCPServer

from . import ai_refine
from .supabase import Supabase, SupabaseError

mcp = MCPServer(
    "biz-data",
    instructions=(
        "비즈모아 AI 2차 가공. refine_next 로 가공할 공고·규칙(rules)·출력 모양(spec)·규칙 초안(draft)을 받고, "
        "공고마다 원문 조각(source_parts)을 1번부터 끝까지 읽은 뒤(번호만 온 조각은 refine_source 로 받는다) "
        "해설을 써서 읽은 조각의 확인표(receipts)와 함께 refine_save 로 저장한다. 검사를 통과한 새 공고만 공개된다. "
        "수집은 GitHub Actions(collect → apply-refined)가 한다."
    ),
)


def _db() -> Supabase:
    db = Supabase.from_env()
    if db is None:
        raise SupabaseError("SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY 가 없습니다.")
    return db


@mcp.tool()
def refine_next(limit: int = 10, budget_chars: int = ai_refine.BUDGET_CHARS) -> dict:
    """AI 가 가공할 공고 묶음 — 새 글(new) → 원문이 바뀐 글(changed) → 규칙 해설만 있는 공개 글(upgrade) 순서.

    결과의 rules(운영자 규칙)와 spec(출력 모양)을 따르고, items[].draft(규칙 초안)를 고쳐 쓴다.
    원문은 items[].source_parts 에 조각으로 온다(묶음은 budget_chars 글자까지). 응답에는 앞쪽 조각의 본문만 실리고
    나머지는 번호({"n": k})만 온다 — refine_source 로 하나씩 받아 끝까지 읽는다.
    """
    return ai_refine.queue(_db(), limit=limit, budget_chars=budget_chars, inline_chars=ai_refine.INLINE_CHARS)


@mcp.tool()
def refine_source(id: str, part: int) -> dict:
    """원문 조각 하나({id, n, of, receipt, text}) — refine_next 가 번호만 보낸 조각을 받는다."""
    return ai_refine.source_part(_db(), id, part)


@mcp.tool()
def refine_save(items: list[dict] | None = None, skipped: list[dict] | None = None, dry_run: bool = False) -> dict:
    """AI 가 쓴 해설을 검사·반영한다. 통과한 새 공고는 공개된다. 올리지 않을 공고는 skipped 로 보낸다.

    items: [{id, content_hash, receipts:[…], guide:{…}}] · skipped: [{id, content_hash, reason}]
    receipts 는 그 공고의 원문 조각 확인표를 1번부터 순서대로 전부 — 빠지면 "원문을 끝까지 읽지 않음"으로 반려된다.
    """
    return ai_refine.apply(_db(), {"items": items or [], "skipped": skipped or []}, dry_run=dry_run)


def main() -> None:
    mcp.run()


if __name__ == "__main__":
    main()
