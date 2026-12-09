"""AI 2차 가공 — 피클(대기열 JSON)과 Claude(MCP)가 **같이 쓰는 한 곳**.

  queue(db)           가공할 글 + 규칙 + 초안   → 피클: `ai-export` 가 파일로 / Claude: MCP `refine_next`
  apply(db, payload)  AI 가 쓴 해설 검사·반영·공개 ← 피클: `ai-apply` 가 파일에서 / Claude: MCP `refine_save`
  snapshot(db, …)     공개 스냅샷(web/data/programs.json)을 DB 의 공개 상태에 맞춘다 ← `ai-snapshot`(collect.yml)

두 경로는 이 함수들만 부른다. 고를 글·규칙·검사·공개 조건을 고칠 때는 **여기만** 고치면 양쪽이 같이 바뀐다
(cli.py·mcp_server.py 에 가공 판단을 넣지 않는다 — tests/test_ai_refine.py 가 지킨다).

새 글은 규칙 경로(apply-refined)가 status='pending'(화면에 안 나온다)으로 넣고, AI 가 쓴 해설이 공개 검사(quality)를
통과해야 공고 상태(open·soon·always·unknown)가 되어 화면에 나온다. 규칙으로 만든 해설(refine.py)은 AI 가 읽는 초안(draft)이다.
"""

from __future__ import annotations

import datetime as dt
import json
import re
from typing import Any

from . import indexnow, pipeline, quality, refine
from .pipeline import AI, PENDING_STATUS, SKIPPED_STATUS

QUEUE_SCHEMA = "biz-data/refine-queue@1"
READY_SCHEMA = "biz-data/refined-ready@1"

# AI 가 쓰는 칸. 그 밖의 칸(신청기간 apply_*·서식 forms·후기 reviews·근거 evidence·빠진 항목 missing …)은
# 기계가 채운 값을 그대로 둔다.
TEXT_KEYS = ("headline", "attachment_summary", "limit_text", "rate_text", "guide_text")
LIST_KEYS = ("targets", "exclusions", "documents", "pitfalls")
AI_KEYS = TEXT_KEYS + LIST_KEYS
GUIDE_TEXT_MAX = 600

SPEC = """\
공고마다 아래 모양으로 돌려준다. id·content_hash 는 받은 값을 그대로 단다(그사이 원문이 바뀐 공고를 덮어쓰지 않게).

  {"id": "...", "content_hash": "...",
   "guide": {
     "headline": "한 줄 요약 — 8~140자, 누가 무엇을 받는지. HTML·마크다운 없이",
     "attachment_summary": "핵심 요약 — 최대 5줄(줄바꿈으로 나눈다)",
     "limit_text": "지원 한도 — 40자 이내 (예: 업체당 최대 7천만원). 확인하지 못했으면 빈 문자열",
     "rate_text": "금리 — 40자 이내 (예: 연 3.5% 고정). 확인하지 못했으면 빈 문자열",
     "targets": ["지원 대상 …"],             // 최대 6, 항목당 150자
     "exclusions": ["제외 대상 …"],          // 최대 8, 항목당 150자
     "documents": ["제출 서류 …"],           // 최대 12, 항목당 90자
     "pitfalls": ["놓치면 안 되는 조건 …"],   // 최대 3, 항목당 160자
     "guide_text": "사장님이 읽는 해설 — 600자 이내"
   }}

- guide 에는 위 칸만 쓴다. 안 쓴 칸은 초안(draft) 값이 그대로 남는다. 신청기간(apply_*)·서식(forms)·후기(reviews)·
  근거(evidence)·빠진 항목(missing)은 기계가 채운다 — 보내면 반려된다.
- 숫자는 근거와 함께: 금액(…원)·비율(%)은 받은 글(name·summary·target·apply_method·attachment_text)이나
  초안(draft)에 적힌 값만 쓴다. 거기서 확인되지 않는 숫자가 하나라도 있으면 반려된다.
  확인하지 못한 한도·금리는 빈 문자열로 둔다 — 화면이 "공고 확인"으로 보여 준다(추측값 금지).
- 승인·선정·수익을 보장하는 말("무조건", "100% 승인", "누구나 받을 수 있어요")을 쓰지 않는다.
  대출 중개·신청 대행으로 읽힐 말도 쓰지 않는다. 결과는 심사에 따라 달라진다.
- 공고문 문장을 통째로 옮기지 않는다 — 사장님이 읽는 말로 짧게 다시 쓴다(~해요체, 숫자 먼저, 이모지·상투구 없이).
- 올리지 않을 공고(소상공인·자영업자가 받을 수 없는 공고·원문을 읽을 수 없는 공고)는 items 대신
  skipped 에 {"id", "content_hash", "reason"} 으로 보낸다.
- 검사는 규칙 가공과 같은 quality.check 다(첨부 본문 200자 이상·headline 8~140자·한도·금리·대상·서류·함정·제외 중
  2가지 이상·길이·HTML 금지). 못 미치면 반영되지 않고 결과의 rejected 에 이유가 남는다.
"""


def _now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


# ── 무엇을 가공할지 ─────────────────────────────────────────
def reason(state: dict[str, Any], *, today: dt.date | None = None) -> str | None:
    """이 글이 AI 가공 대기인 이유 — new(새 글) · changed(AI 가 쓴 뒤 원문이 바뀜) · upgrade(규칙 해설만 있는 공개 글)."""
    status = str(state.get("status") or "")
    # 올리지 않기로 한 글·이미 마감된 글은 공개하거나 다시 쓸 일이 없다
    if status in (SKIPPED_STATUS, "closed") or pipeline.is_expired_end(state.get("apply_end"), today=today):
        return None
    if status == PENDING_STATUS:
        return "new"
    if state.get("refined_by") != AI:
        return "upgrade"
    same = str(state.get("ai_content_hash") or "") == str(state.get("content_hash") or "") and str(
        state.get("ai_attachment_hash") or ""
    ) == str(state.get("attachment_hash") or "")
    return None if same else "changed"


_ORDER = {"new": 0, "changed": 1, "upgrade": 2}


def pick(states: list[dict[str, Any]], limit: int, *, today: dt.date | None = None) -> list[tuple[dict[str, Any], str]]:
    """새 글 → 원문이 바뀐 글 → 기존 공개 글 순서, 그 안에서는 조회수 많은 것부터."""
    found = [(state, why) for state in states if (why := reason(state, today=today))]
    found.sort(key=lambda pair: (_ORDER[pair[1]], -int(pair[0].get("views") or 0), str(pair[0].get("id"))))
    return found[:limit] if limit else found


def queue_item(row: dict[str, Any], why: str) -> dict[str, Any]:
    draft = {key: value for key, value in dict(row.get("guide") or {}).items() if key != "quality"}
    return {
        "id": row.get("id"),
        "content_hash": row.get("content_hash") or "",
        "reason": why,
        "name": row.get("name") or "",
        "url": row.get("url") or "",
        "category": row.get("category") or "",
        "region": row.get("region") or "",
        "provider": row.get("provider") or "",
        "agency": row.get("agency") or "",
        "apply_start": row.get("apply_start") or "",
        "apply_end": row.get("apply_end") or "",
        "summary": row.get("summary") or "",
        "target": row.get("target") or "",
        "apply_method": row.get("apply_method") or "",
        "attachment_text": row.get("attachment_text") or "",
        "attachments": row.get("attachments") or [],
        "draft": draft,
    }


def queue(db: Any, *, limit: int = 20, today: dt.date | None = None) -> dict[str, Any]:
    """AI 가 가공할 글 묶음. 규칙(biz_refine_rules 의 active 행)은 부를 때마다 새로 읽는다."""
    found = pick(db.program_states(), 0, today=today)
    chosen = found[:limit] if limit else found
    rows = {str(row.get("id")): row for row in db.programs_by_ids([str(state["id"]) for state, _ in chosen])}
    current = db.refine_rules() or {}
    body = current.get("body") or ""
    counts = {key: sum(1 for _, why in found if why == key) for key in _ORDER}
    return {
        "schema": QUEUE_SCHEMA,
        "generated_at": _now().isoformat(timespec="seconds"),
        "counts": {"exported": len(chosen), **counts},
        "rules": {
            "version": str(current.get("version") or ""),
            "text": body if isinstance(body, str) else json.dumps(body, ensure_ascii=False),
        },
        "spec": SPEC,
        "items": [queue_item(rows[str(state["id"])], why) for state, why in chosen if str(state["id"]) in rows],
    }


# ── 받은 해설 검사 ──────────────────────────────────────────
_FIGURE = re.compile(r"(\d[\d,]*(?:\.\d+)?)\s*(?:(조|억|천만|백만|만|천)\s*원?|(원|%))")


def figures(text: str) -> dict[str, str]:
    """글에 적힌 금액(…원)·비율(%) → {값: 적힌 그대로}. 표기가 달라도(5,000만원 = 5천만원) 같은 값으로 본다."""
    out: dict[str, str] = {}
    for found in _FIGURE.finditer(text):
        number, unit, tail = found.groups()
        value = float(number.replace(",", ""))
        key = f"{value:g}%" if tail == "%" else f"{value * refine._UNIT_WON[unit or '']:.0f}원"
        out.setdefault(key, found.group(0))
    return out


def build_guide(item: dict[str, Any], row: dict[str, Any], *, now: dt.datetime | None = None) -> tuple[dict[str, Any], list[str]]:
    """AI 가 쓴 칸을 초안 위에 얹고, 규칙 가공과 같은 공개 검사를 돌린다 → (guide, 문제 목록)."""
    written = item.get("guide")
    if not isinstance(written, dict) or not written:
        return {}, ["guide 가 없음"]
    unknown = sorted(set(written) - set(AI_KEYS))
    if unknown:
        return {}, [f"AI 가 쓰지 않는 칸: {', '.join(unknown)}"]
    wrong = sorted(
        key
        for key, value in written.items()
        if not (isinstance(value, str) if key in TEXT_KEYS else isinstance(value, list) and all(isinstance(v, str) for v in value))
    )
    if wrong:
        return {}, [f"모양이 맞지 않는 칸(글 칸은 문자열, 목록 칸은 문자열 배열): {', '.join(wrong)}"]
    if len(written.get("guide_text") or "") > GUIDE_TEXT_MAX:
        return {}, [f"guide_text 가 {len(written['guide_text'])}자 (최대 {GUIDE_TEXT_MAX}자)"]
    # 숫자는 근거와 함께 — AI 가 받은 글·초안에 없는 금액·비율은 받지 않는다(CLAUDE.md 4항, 추측값 금지)
    shown = figures(json.dumps(queue_item(row, ""), ensure_ascii=False))
    unverified = [text for key, text in figures(json.dumps(written, ensure_ascii=False)).items() if key not in shown]
    if unverified:
        return {}, [f"원문·초안에서 확인되지 않는 숫자: {', '.join(unverified[:5])} — 확인하지 못한 값은 비운다"]

    base = dict(row.get("guide") or {})
    guide = {**base, **written}
    guide.update(
        missing=refine.missing_of(guide),
        refined_by=AI,
        refined_at=(now or _now()).isoformat(timespec="seconds"),
        content_hash=row.get("content_hash") or "",
        attachment_hash=row.get("attachment_hash") or "",
        version=refine.GUIDE_VERSION,
    )
    text = str(row.get("attachment_text") or "")
    chars = int((base.get("quality") or {}).get("attachment_chars") or base.get("attachment_chars") or len(text))
    quality.annotate(guide, attachment_chars=chars, attachment_text=text)
    if quality.publishable(guide):
        return guide, []
    return guide, list(guide["quality"].get("problems") or ["공개 검사를 통과하지 못함"])


# ── 반영·공개 ───────────────────────────────────────────────
def apply(db: Any, payload: dict[str, Any], *, dry_run: bool = False, now: dt.datetime | None = None) -> dict[str, Any]:
    """AI 가 쓴 결과를 반영한다. 건마다 DB 를 다시 읽어, 원문 지문이 그대로인 글만 쓴다(먼저 쓴 쪽이 이긴다)."""
    items = [item for item in payload.get("items") or [] if isinstance(item, dict)]
    skips = [item for item in payload.get("skipped") or [] if isinstance(item, dict)]
    ids = [str(item.get("id") or "") for item in items + skips if item.get("id")]
    rows = {str(row.get("id")): row for row in db.programs_by_ids(ids)} if ids else {}
    report: dict[str, list[Any]] = {
        "applied": [], "published": [], "stale": [], "missing": [], "rejected": [], "skipped": [], "errors": [],
    }

    def current(item: dict[str, Any]) -> dict[str, Any] | None:
        program_id = str(item.get("id") or "")
        row = rows.get(program_id)
        if row is None:
            report["missing"].append(program_id)
        elif not item.get("content_hash") or str(item["content_hash"]) != str(row.get("content_hash") or ""):
            report["stale"].append(program_id)
        else:
            return row
        return None

    for item in items:
        row = current(item)
        if row is None:
            continue
        program_id = str(row["id"])
        guide, problems = build_guide(item, row, now=now)
        if problems:
            report["rejected"].append({"id": program_id, "problems": problems})
            continue
        if dry_run:
            report["applied"].append(program_id)
            continue
        try:
            merged = {**row, **refine.columns_from_guide(guide)}
            # status 는 해설과 함께 보내지 않는다(빈 값이면 biz_apply_refined 가 그대로 둔다) — 아래 조건부 쓰기로만 공개한다
            result = db.apply_refined({**pipeline.refined_payload(merged), "status": ""})
            if result != "applied":
                report["stale" if result == "stale" else "missing"].append(program_id)
                continue
            fields: dict[str, Any] = {}
            if row.get("status") == PENDING_STATUS:
                fields["status"] = pipeline.publish_status(merged)
            if fields and not db.patch_program(program_id, fields, content_hash=str(row["content_hash"])):
                report["stale"].append(program_id)
                continue
        except Exception as error:  # noqa: BLE001 - 한 건이 실패해도 나머지는 반영한다
            report["errors"].append({"id": program_id, "error": f"{type(error).__name__}: {error}"})
            continue
        report["applied"].append(program_id)
        if fields:
            report["published"].append(program_id)

    for item in skips:
        row = current(item)
        if row is None:
            continue
        program_id = str(row["id"])
        if row.get("status") != PENDING_STATUS:
            # 이미 공개된 글은 스킵으로 내리지 않는다(마감 정리가 맡는다)
            report["rejected"].append({"id": program_id, "problems": ["공개된 글은 skipped 로 내릴 수 없음"]})
            continue
        try:
            if dry_run or db.patch_program(program_id, {"status": SKIPPED_STATUS}, content_hash=str(row["content_hash"])):
                report["skipped"].append({"id": program_id, "reason": str(item.get("reason") or "")})
            else:
                report["stale"].append(program_id)
        except Exception as error:  # noqa: BLE001
            report["errors"].append({"id": program_id, "error": f"{type(error).__name__}: {error}"})

    result: dict[str, Any] = {
        "schema": READY_SCHEMA,
        "applied_at": (now or _now()).isoformat(timespec="seconds"),
        "dry_run": dry_run,
        "counts": {key: len(value) for key, value in report.items()},
        **report,
    }
    if report["published"] and not dry_run:
        result["indexnow"] = _notify(report["published"])
    return result


def _notify(ids: list[str]) -> dict[str, Any]:
    """새로 공개한 주소를 검색 엔진에 알린다 — 사이트 주소가 없거나 실패해도 반영 결과는 그대로다."""
    try:
        return indexnow.submit(ids)
    except Exception as error:  # noqa: BLE001
        return {"urls": 0, "status": None, "skipped": None, "error": type(error).__name__}


# ── 공개 스냅샷 맞추기 ──────────────────────────────────────
def snapshot(
    db: Any,
    public: list[dict[str, Any]],
    queue_rows: list[dict[str, Any]],
    *,
    today: dt.date | None = None,
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """공개 스냅샷(web/data/programs.json)을 DB 의 공개 상태·AI 해설에 맞춘다 → (새 스냅샷, 건수).

    화면은 DB 를 못 읽거나 DB 에 그 글이 없을 때 이 파일을 대신 읽는다. 그래서 파일에도 같은 문이 걸려야 한다.
      * **DB 에서 공개 중인 글은 모두 들어 온다** — 지난 파일에 있던 글만 담으면 Supabase 가 잠깐 막힘 때
        사이트가 몇십 건짜리로 보인다(2026-12-09: 공개 198건인데 스냅샷 32건)
      * DB 가 숨긴 글(pending·skipped)은 뺀다
      * 수집분(queue.json) 가운데 AI 가 써서 공개된 글도 넣는다
      * 이미 있는 글의 해설이 AI 가 쓴 것이면 DB 값으로 맞춘다
    DB 에 아직 없는 글(이 방식 도입 전부터 스냅샷에 있던 글)은 그대로 둔다 — DB 에 들어가 pending 이 되면 그때 빠진다.
    """
    states = {
        str(state.get("id")): state
        for state in db.program_states([str(row.get("id")) for row in public + queue_rows if row.get("id")])
    }

    def state_of(row: dict[str, Any]) -> dict[str, Any] | None:
        return states.get(str(row.get("id") or ""))

    kept = [row for row in public if state_of(row) is None or not pipeline.is_hidden(state_of(row))]
    have = pipeline.public_ids(kept)

    # DB 의 공개 글 — 지난 스냅샷 순서를 지키고, 빠져 있던 글을 뒤에 붙인다.
    from_db: list[dict[str, Any]] = []
    for row in _db_public_rows(db):
        program_id = str(row.get("id") or "")
        if not program_id or program_id in have:
            continue
        if pipeline.is_hidden({"status": row.get("status")}):
            continue
        have.add(program_id)
        from_db.append(row)

    added: list[dict[str, Any]] = []
    for row in queue_rows:
        state = state_of(row)
        if str(row.get("id") or "") in have or not pipeline.is_ai(state) or pipeline.is_hidden(state):
            continue
        if pipeline.is_expired(row, today):
            continue
        have.add(str(row["id"]))
        added.append(row)
    written = db.programs_by_ids([str(row["id"]) for row in kept + from_db + added if pipeline.is_ai(state_of(row))])
    merged, changed = pipeline.merge_rows(kept + from_db + added, written)
    counts = {
        "removed": len(public) - len(kept),
        "added": len(added) + len(from_db),
        "updated": max(0, changed - len(added) - len(from_db)),
    }
    return merged, counts


def _db_public_rows(db: Any) -> list[dict[str, Any]]:
    """DB 가 가진 공개 글 — 읽을 수 있는 클라이언트면 전부, 아니면(테스트·옛 클라이언트) 빈 목록."""
    fetch = getattr(db, "public_programs", None)
    if not callable(fetch):
        return []
    try:
        rows = fetch()
    except Exception:  # noqa: BLE001 - 스냅샷은 지난 파일로도 만들 수 있어야 한다
        return []
    return [row for row in rows or [] if isinstance(row, dict) and row.get("id")]


# 스냅샷 파일 상한 — 이 파일은 웹 번들에 들어간다(Cloudflare Worker 크기·시동 비용).
# 공개 건수가 늘어도 번들이 무한정 커지지 않도록, 넘치면 본문·해설을 단계적으로 덜어 낸다.
# 참고 측정(2026-12-09, 공개 198건 규모로 재현): 전부 담으면 2.89MB(gzip 551KB),
# 첨부 본문을 빼면 1.85MB(gzip 380KB) — 상한을 이 아래로 두어 첨부 본문부터 덜어 낸다.
SNAPSHOT_BUDGET_BYTES = 1_900_000


def trim_snapshot(rows: list[dict[str, Any]], *, budget: int = SNAPSHOT_BUDGET_BYTES) -> tuple[list[dict[str, Any]], str]:
    """스냅샷을 파일 상한 안으로 줄인다 → (행 목록, 무엇을 덜었는지).

    화면은 이 파일을 **DB 를 못 읽을 때만** 쓴다. 그래서 순서는 "목록에 필요한 칸은 끝까지 지킨다" 이다.
      1) 첨부 본문(attachment_text)·추출 정보 — 상세 발췌만 사라진다
      2) 해설 본문(guide_text·attachment_summary) — 구조화된 한도·서류·함정은 남긴다
      3) 해설 전체 — 목록·요약·기간으로 화면은 뜨다

    2026-12-09: 공개 198건을 그대로 담으면 2MB 를 넘어 웹 번들이 커진다.
    """
    import json as _json

    def size(rows_: list[dict[str, Any]]) -> int:
        return len(_json.dumps(rows_, ensure_ascii=False).encode("utf-8"))

    current = [dict(row) for row in rows]
    if size(current) <= budget:
        return current, "그대로"

    for row in current:
        row.pop("attachment_text", None)
        row.pop("attachment_meta", None)
    if size(current) <= budget:
        return current, "첨부 본문 뺌"

    for row in current:
        guide = row.get("guide")
        if isinstance(guide, dict):
            guide.pop("guide_text", None)
            guide.pop("attachment_summary", None)
    if size(current) <= budget:
        return current, "첨부 본문·해설 본문 뺌"

    for row in current:
        row.pop("guide", None)
    return current, "첨부 본문·해설 뺌"
