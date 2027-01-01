"""AI 2차 가공 — 피클(대기열 JSON)과 Claude(MCP)가 **같이 쓰는 한 곳**.

  queue(db)           가공할 글 + 규칙 + 초안   → 피클: `ai-export` 가 파일로 / Claude: MCP `refine_next`
  source_part(db, …)  원문 조각 하나            → Claude: MCP `refine_source` (피클은 파일에 조각이 다 들어 있다)
  apply(db, payload)  AI 가 쓴 해설 검사·반영·공개 ← 피클: `ai-apply` 가 파일에서 / Claude: MCP `refine_save`
  refill(db)          전문이 안 채워진 글의 첨부를 다시 받아 채운다 ← `source-refill`(collect.yml)
  snapshot(db, …)     공개 스냅샷(web/data/programs.json)을 DB 의 공개 상태에 맞춘다 ← `ai-snapshot`(collect.yml)

AI 는 공고문 전문(biz_program_sources — 자르지 않은 첨부 본문)을 조각(source.py)으로 끊어 끝까지 읽는다. 전문이 표에 없는
글은 biz_programs.attachment_text(발췌)로 내려간다. 한 묶음은 글자 수 예산(BUDGET_CHARS)만큼만 담는다.

두 경로는 이 함수들만 부른다. 고를 글·규칙·검사·공개 조건을 고칠 때는 **여기만** 고치면 양쪽이 같이 바뀐다
(cli.py·mcp_server.py 에 가공 판단을 넣지 않는다 — tests/test_ai_refine.py 가 지킨다).

새 글은 규칙 경로(apply-refined)가 status='pending'(화면에 안 나온다)으로 넣고, AI 가 쓴 해설이 공개 검사(quality)를
통과해야 공고 상태(open·soon·always·unknown)가 되어 화면에 나온다. 규칙으로 만든 해설(refine.py)은 AI 가 읽는 초안(draft)이다.
"""

from __future__ import annotations

import datetime as dt
import json
import re
import time
from pathlib import Path
from typing import Any

from . import enrich, indexnow, pipeline, quality, refine, source
from .pipeline import AI, PENDING_STATUS, SKIPPED_STATUS

QUEUE_SCHEMA = "biz-data/refine-queue@2"
READY_SCHEMA = "biz-data/refined-ready@1"

BUDGET_CHARS = 300_000  # 한 묶음에 싣는 원문 글자 수 예산
INLINE_CHARS = 20_000  # MCP 응답 하나에 바로 싣는 원문 글자 수
REFILL_TRIES = 3  # 리필이 못 읽은 파일을 몇 번까지 다시 시도할지 — 이만큼 실패하면 '못 읽음'(full·ok=false)으로 굳힌다

# AI 가 쓰는 칸. 그 밖의 칸(신청기간 apply_*·서식 forms·후기 reviews·근거 evidence·빠진 항목 missing …)은
# 기계가 채운 값을 그대로 둔다.
TEXT_KEYS = ("headline", "attachment_summary", "limit_text", "rate_text", "guide_text")
LIST_KEYS = ("targets", "exclusions", "documents", "pitfalls")
AI_KEYS = TEXT_KEYS + LIST_KEYS
GUIDE_TEXT_MAX = 600

SPEC = """\
공고마다 아래 모양으로 돌려준다. id·content_hash 는 받은 값을 그대로 단다(그사이 원문이 바뀐 공고를 덮어쓰지 않게).

  {"id": "...", "content_hash": "...",
   "receipts": ["...", "..."],             // 읽은 원문 조각(source_parts)의 확인표 — 1번부터 순서대로 전부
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
- 원문은 source_parts 를 1번부터 끝까지 **전부** 읽는다. 조각마다 자격·제외·금액·일정·서류·절차·주의를 메모하고,
  다 읽은 뒤 합쳐서 쓴다. 본문 없이 번호만 온 조각({"n": k})은 refine_source(id, k) 로 받는다.
- 뒤 조각(별표·붙임·정정)이 앞과 다르면 뒤를 따른다.
- 원문을 통째로 옮기지 않는다 — 표는 신청자에게 필요한 수치만. 해설 칸·길이 한도는 그대로다.
- 저장할 때 읽은 조각의 확인표(receipt)를 순서대로 receipts 에 넣는다. 하나라도 빠지거나 순서가 다르면 반려된다
  (조각이 없는 글은 빈 배열). source.files 에 못 읽은 파일(ok: false)이 있으면 그 내용은 지어내지 않는다.
- 숫자는 근거와 함께: 금액(…원)·비율(%)은 받은 글(name·summary·target·apply_method·source_parts)이나
  초안(draft)에 적힌 값만 쓴다. 거기서 확인되지 않는 숫자가 하나라도 있으면 반려된다.
  확인하지 못한 한도·금리는 빈 문자열로 둔다 — 화면이 "공고 확인"으로 보여 준다(추측값 금지).
- 표(`|`) 행의 셀 숫자도 근거다 — 머리줄이 밝힌 단위(`지원금액(1인당/원)`·`(단위: 만원)`)를 붙여 쓴다
  (예: 표 셀 `5,000` → `1인당 5,000원`). 단, **총사업비·전체 사업 규모·예산**은 지원 한도가 아니다 —
  limit_text 에 쓰면 반려된다. 받는 돈(업체당·개소당·1인당)인 금액만 한도로 쓴다.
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
    # 원문을 하나도 못 읽은 글 — 매일 다시 골라도 AI 가 읽을 것이 없다(0자 첨부가 '전문 채움'으로 통과했다).
    # 2026-12-13: 7건(127845·127749·128175·127340·128049·127549·127808)이 매일 upgrade 로 재선정됐다.
    if state.get("source_blind"):
        return None
    if state.get("refined_by") != AI:
        return "upgrade"
    same = (
        str(state.get("ai_content_hash") or "") == str(state.get("content_hash") or "")
        and str(state.get("ai_attachment_hash") or "") == str(state.get("attachment_hash") or "")
        # AI 가 읽은 뒤 전문(biz_program_sources)이 채워졌거나 바뀌었다 — 리필된 글이 여기로 다시 온다
        and str(state.get("ai_source_hash") or "") == str(state.get("source_hash") or "")
    )
    return None if same else "changed"


_ORDER = {"new": 0, "changed": 1, "upgrade": 2}


def pick(states: list[dict[str, Any]], limit: int, *, today: dt.date | None = None) -> list[tuple[dict[str, Any], str]]:
    """새 글 → 원문이 바뀐 글 → 기존 공개 글 순서, 그 안에서는 조회수 많은 것부터.

    이미 공개된 글(changed·upgrade)은 전문이 채워진 뒤에만 고른다 — 잘린 원문으로 AI 를 다시 돌리지 않는다. 새 글은 그대로.
    """
    found = [
        (state, why)
        for state in states
        if (why := reason(state, today=today)) and (why == "new" or state.get("source_full", True))
    ]
    found.sort(key=lambda pair: (_ORDER[pair[1]], -int(pair[0].get("views") or 0), str(pair[0].get("id"))))
    return found[:limit] if limit else found


def _states(db: Any) -> list[dict[str, Any]]:
    """글의 상태에 전문 표시를 붙인다 — source_hash(전문의 지문) · source_full(전문이 채워졌나).

    전문 표에 행이 없고 첨부가 있는 글은 전문 미채움이다(source.is_full).
    """
    held = {str(row.get("program_id")): row for row in db.source_states()}
    out: list[dict[str, Any]] = []
    for state in db.program_states():
        mine = held.get(str(state.get("id"))) or {}
        meta = list(mine.get("meta") or [])
        full = source.is_full({"attachments": state.get("attachment"), "attachment_meta": mine.get("meta")})
        out.append(
            {
                **state,
                "source_hash": str(mine.get("attachment_hash") or ""),
                "source_full": full,
                "source_meta": meta,
                # 첨부는 다 받아 봤지만(full) 전부 못 읽었고(ok=false) 본문이 0자 — 다시 골라도 나아지지 않는다
                "source_blind": bool(meta)
                and not str(mine.get("attachment_hash") or "")
                and all(bool(item.get("full")) and not bool(item.get("ok")) for item in meta),
            }
        )
    return out


def unfilled(states: list[dict[str, Any]], *, today: dt.date | None = None) -> list[dict[str, Any]]:
    """전문이 아직 안 채워진 글(리필 대상) — 마감 전인 대기·공개 글. 대기(pending) 먼저, 그 안에서는 조회수 많은 것부터.

    리필이 한 번 이상 실패한 글(meta 에 tries)은 아직 시도하지 않은 글 뒤로 보낸다.
    """
    found = [
        state
        for state in states
        if not state.get("source_full")
        and str(state.get("status") or "") not in (SKIPPED_STATUS, "closed")
        and not pipeline.is_expired_end(state.get("apply_end"), today=today)
    ]
    found.sort(
        key=lambda state: (
            any(item.get("tries") for item in state.get("source_meta") or []),
            state.get("status") != PENDING_STATUS,
            -int(state.get("views") or 0),
            str(state.get("id")),
        )
    )
    return found


def _source_of(row: dict[str, Any], held: dict[str, Any] | None) -> tuple[str, list[dict[str, Any]], str]:
    """AI 가 읽을 원문 → (본문, 파일 정보, 전문의 지문). 전문(held)이 없거나 비었으면 발췌(attachment_text)로 내려간다."""
    held = held or {}
    text = str(held.get("text") or "")
    if not text.strip():
        text = str(row.get("attachment_text") or "")
    return text, list(held.get("meta") or row.get("attachment_meta") or []), str(held.get("attachment_hash") or "")


def queue_item(row: dict[str, Any], why: str, held: dict[str, Any] | None = None) -> dict[str, Any]:
    draft = {key: value for key, value in dict(row.get("guide") or {}).items() if key != "quality"}
    text, meta, _ = _source_of(row, held)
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
        # 원문 — 조각을 1번부터 끝까지 읽고, 읽은 조각의 receipt 를 순서대로 돌려준다(SPEC)
        "source": source.info(text, meta),
        "source_parts": source.parts(str(row.get("id") or ""), text),
        "attachments": row.get("attachments") or [],
        "draft": draft,
    }


def queue(
    db: Any,
    *,
    limit: int = 20,
    budget_chars: int = BUDGET_CHARS,
    inline_chars: int | None = None,
    today: dt.date | None = None,
) -> dict[str, Any]:
    """AI 가 가공할 글 묶음. 규칙(biz_refine_rules 의 active 행)은 부를 때마다 새로 읽는다.

    우선순위대로 담다가 원문 글자 합이 budget_chars 를 넘으면 멈춘다(최소 1건은 담는다). limit 은 건수 상한.
    inline_chars 가 None 이면 모든 조각의 본문·확인표를 싣는다(파일 경로). 숫자면 응답 전체에서 앞에서부터 그만큼만 싣고
    나머지 조각은 번호만 싣는다 — source_part 로 하나씩 받는다(MCP 응답 크기). 확인표는 본문과 함께만 나간다.
    """
    states = _states(db)
    found = pick(states, 0, today=today)
    candidates = found[:limit] if limit else found
    rows = {str(row.get("id")): row for row in db.programs_by_ids([str(state["id"]) for state, _ in candidates])}
    items: list[dict[str, Any]] = []
    total = 0
    # 전문은 크다 — 예산을 넘긴 뒤에는 더 읽지 않게 5건씩 읽는다
    for start in range(0, len(candidates), 5):
        chunk = [(str(state["id"]), why) for state, why in candidates[start : start + 5] if str(state["id"]) in rows]
        held = {str(row.get("program_id")): row for row in db.sources_by_ids([program_id for program_id, _ in chunk])}
        for program_id, why in chunk:
            item = queue_item(rows[program_id], why, held.get(program_id))
            total += item["source"]["chars"]
            if items and total > budget_chars:
                break
            items.append(item)
        if total > budget_chars:
            break
    if inline_chars is not None:
        room = inline_chars
        for item in items:
            for index, part in enumerate(item["source_parts"]):
                room -= len(part["text"])
                if room < 0:  # 한 번 넘기면 그 뒤 조각은 모두 번호만
                    item["source_parts"][index] = {"n": part["n"]}
    current = db.refine_rules() or {}
    body = current.get("body") or ""
    counts = {key: sum(1 for _, why in found if why == key) for key in _ORDER}
    # 전문이 아직 안 채워져 리필(source-refill)을 기다리는 공개 글 — 채워지면 changed·upgrade 로 오른다
    counts["source_pending"] = sum(1 for state in unfilled(states, today=today) if state.get("status") != PENDING_STATUS)
    return {
        "schema": QUEUE_SCHEMA,
        "generated_at": _now().isoformat(timespec="seconds"),
        "counts": {"exported": len(items), **counts},
        "rules": {
            "version": str(current.get("version") or ""),
            "text": body if isinstance(body, str) else json.dumps(body, ensure_ascii=False),
        },
        "spec": SPEC,
        "items": items,
    }


def source_part(db: Any, program_id: str, n: int) -> dict[str, Any]:
    """원문 조각 하나 — queue(inline_chars=…) 가 번호만 실어 보낸 조각을 받는다."""
    rows = db.programs_by_ids([program_id])
    if not rows:
        raise ValueError(f"그 id 의 글이 없음: {program_id}")
    held = {str(row.get("program_id")): row for row in db.sources_by_ids([program_id])}
    found = source.parts(program_id, _source_of(rows[0], held.get(program_id))[0])
    if not 1 <= n <= len(found):
        raise ValueError(f"조각 {n} 이 없음 (이 글의 조각은 {len(found)}개)")
    part = found[n - 1]
    return {"id": program_id, "n": n, "of": len(found), "receipt": part["receipt"], "text": part["text"]}


# ── 받은 해설 검사 ──────────────────────────────────────────
_FIGURE = re.compile(r"(\d[\d,]*(?:\.\d+)?)\s*(?:(조|억|천만|백만|만|천)\s*원?|(원|%))")


# 표 셀 숫자 — 공고문 표는 `구분 | 지원금액(1인당/원) | 비고` 같은 머리줄 아래 `관외 여행사 | 5,000 | 10,000`
# 처럼 **단위 없이** 숫자만 온다. 2026-12-12: _FIGURE 가 단위 붙은 숫자만 인정해, AI 가 표에서 그대로 옮긴
# 금액(산청 단체관광 1인당 5,000원)이 '원문에서 확인되지 않는 숫자'로 반려됐다.
_BRACKET = re.compile(r"[\(\[]([^\)\]]{0,24})[\)\]]")
_TABLE_UNIT_WORDS = ("억원", "천만원", "백만원", "만원", "천원", "원")  # 긴 단위부터 본다
_TABLE_UNIT_WON = {"억원": 10**8, "천만원": 10**7, "백만원": 10**6, "만원": 10**4, "천원": 10**3, "원": 1}
_TABLE_MONEY_LABEL = re.compile(r"금액|한도|단가|지원금|지급액|보조금|융자|대출|비용|요금|임차료|인센티브|수당|연구비")
_CELL_NUMBER = re.compile(r"^(\d[\d,]*(?:\.\d+)?)\s*(억원|천만원|백만원|만원|천원|원)?$")
# 2026-12-25: 128497 — PDF 표가 `|` 파이프 없이 줄 단위 숫자로만 나온다.
#   `(금액 단위: 백만원)` 아래 `② R&D 00개 56 8 16` 처럼. 단위 선언 뒤 가까운 줄의 숫자 중
#   개월·개수·년차·날짜 꼬리가 없는 숫자가 2개 이상이면 금액으로 읽는다.
_UNIT_TABLE_WINDOW = 25
_ROW_UNIT_SUFFIX = re.compile(r"\s*(?:개월|개사|개소|개|년차|년도|년|월|일|차시|차|명|회|%|시간|주|점|건|조|항|호)")
_ROW_NUMBER = re.compile(r"\d[\d,]*(?:\.\d+)?")
_ROW_DATE = re.compile(r"\d{4}\s*[.\-/]\s*\d{1,2}|\d{1,2}\s*월\s*\d{1,2}\s*일|\d{4}\s*년")
# 비율 행 — `(비율) 48.6 37.4 5.2 1.8 3.0` (단위 : 억원, %, 건). 2026-12-26 128529.
# 머리글이 `억원` 을 밝혀도 이 줄 숫자는 금액이 아니라 비율이다 — 전에는 48.6억원으로 읽어, 정답(48.6%)은 몰라보고
# 틀린 단위(48.6억원)만 근거로 통과시켰다.
_RATIO_ROW = re.compile(r"^\s*[\(\[<]?\s*(?:비율|비중|점유율|구성비)\s*[\)\]>]?\s*[:：]?")


def _ratio_row_figures(line: str) -> list[tuple[str, str]]:
    """비율 행의 숫자 → `("48.6%", "48.6")` — 머리 단위를 곱하지 않고 %로 기록한다."""
    shown: list[tuple[str, str]] = []
    for match in _ROW_NUMBER.finditer(line):
        number = match.group(0).rstrip(".,")
        if not number:
            continue
        try:
            value = float(number.replace(",", ""))
        except ValueError:
            continue
        shown.append((f"{value:g}%", number))
    return shown


def _explicit_unit(line: str) -> str | None:
    """`단위: 백만원` · `(단위: 개, 백만원)` 처럼 단위를 분명히 밝힌 줄 — 그 뒤 파이프 없는 표 숫자도 읽는다.

    2026-12-29 128542: 머리줄이 `(단위: 개, 백만원)` 처럼 괄호 안에 개수와 금액 단위를 함께 적었다 —
    예전 정규식은 `단위:` 바로 뒤에 금액 단위가 와야 해서 이 꼴을 못 읽었다.
    """
    found = re.search(r"단위\s*[:：]?\s*([^\)\]\n]{0,30})", line)
    if not found:
        return None
    segment = found.group(1)
    for word in _TABLE_UNIT_WORDS:
        if word in segment:
            return word
    return None


def _unitless_row_numbers(line: str) -> list[str]:
    """단위 선언 뒤 파이프 없는 표 행에서 금액 숫자만 — 개월·개수·년차·날짜·조문 꼬리는 뺀다."""
    if _ROW_DATE.search(line):
        return []
    numbers: list[str] = []
    for match in _ROW_NUMBER.finditer(line):
        if _ROW_UNIT_SUFFIX.match(line[match.end():]):
            continue
        numbers.append(match.group(0))
    # 단위 없는 숫자가 2개 이상인 줄만 표 행(금액 열들)로 본다 — 문장 속 숫자 하나를 금액으로 읽지 않게
    return numbers if len(numbers) >= 2 else []


def _table_unit(line: str) -> str | None:
    """이 줄이 밝힌 금액 단위 — `(단위: 만원)` · `지원금액(1인당/원)` → 만원·원.

    괄호 안과 `단위:` 뒤만 본다 — `지원금액` 의 '지원' 에 들어 있는 '원' 을 단위로 잘못 읽지 않게.
    """
    found = _explicit_unit(line)
    if found:
        return found
    if not _TABLE_MONEY_LABEL.search(line):
        return None
    for inner in _BRACKET.findall(line):
        for word in _TABLE_UNIT_WORDS:
            if word in inner:
                return word
    return None


def table_figures(text: str) -> dict[str, str]:
    """파이프(`|`) 구분 표의 **셀 숫자**를 금액으로 읽는다 — 머리줄이 밝힌 단위를 따른다.

    단위를 알 수 없으면 읽지 않는다(추측하지 않는다). 숫자 없는 새 머리줄(일정표처럼 다른 표가 시작)에서는
    앞 표의 단위를 놓아, `180` 같은 시간·개수가 금액으로 둔갑하지 않게 한다.
    """
    out: dict[str, str] = {}
    unit: str | None = None
    declared_at: int | None = None
    explicit_unit: str | None = None
    explicit_at: int | None = None
    for index, line in enumerate((text or "").splitlines()):
        declared = _table_unit(line)
        if declared:
            unit, declared_at = declared, index
        explicit = _explicit_unit(line)
        if explicit:
            explicit_unit, explicit_at = explicit, index
        cells = [cell.strip() for cell in line.split("|")]
        if len(cells) < 3:
            # 비율 행 — 머리 단위가 억원이어도 이 줄 숫자는 %다 (2026-12-26 128529)
            if _RATIO_ROW.match(line):
                for key, number in _ratio_row_figures(line):
                    out.setdefault(key, number)
                continue
            # 파이프 없는 표 행 — `(금액 단위: 백만원)` 선언 뒤 25줄 안의 숫자 토막 (2026-12-25 128497)
            if explicit_unit and explicit_at is not None and 0 < index - explicit_at <= _UNIT_TABLE_WINDOW:
                for number in _unitless_row_numbers(line):
                    value = float(number.replace(",", "")) * _TABLE_UNIT_WON[explicit_unit]
                    out.setdefault(f"{value:.0f}원", number)
            continue
        # 파이프 표의 비율 행 — `(비율) | 48.6 | 37.4 | …` 도 금액이 아니라 비율이다
        if _RATIO_ROW.match(line):
            for key, number in _ratio_row_figures(line):
                out.setdefault(key, number)
            continue
        if not declared and not re.search(r"\d", line):
            # 금액 머리줄이 아닌 새 머리줄 — 다만 바로 위에서 단위를 밝혔으면(`(단위: 만원)` + 머리줄) 잇는다
            if declared_at is None or index - declared_at > 2:
                unit = None
        if not unit:
            continue
        for cell in cells:
            found = _CELL_NUMBER.match(cell)
            if not found:
                continue
            number, own = found.group(1), found.group(2)
            # 단위도 쉼표도 없는 한두 자리(순번·개수)는 금액으로 보지 않는다
            if not own and "," not in number and len(number) <= 2:
                continue
            value = float(number.replace(",", "")) * _TABLE_UNIT_WON[own or unit]
            out.setdefault(f"{value:.0f}원", cell)
    return out


def _figure_key(found: re.Match[str]) -> str:
    number, unit, tail = found.groups()
    value = float(number.replace(",", ""))
    return f"{value:g}%" if tail == "%" else f"{value * refine._UNIT_WON[unit or '']:.0f}원"


# 공고문은 비율을 `100분의 75` 로 적기도 한다(환경기술개발사업 등) — `75%` 와 같은 비율로 읽는다 (2027-01-01)
_KOREAN_RATIO = re.compile(r"100\s*분의\s*(\d+(?:\.\d+)?)")


def figures(text: str) -> dict[str, str]:
    """글에 적힌 금액(…원)·비율(%) → {값: 적힌 그대로}. 표기가 달라도(5,000만원 = 5천만원) 같은 값으로 본다."""
    out: dict[str, str] = {}
    for found in _FIGURE.finditer(text):
        out.setdefault(_figure_key(found), found.group(0))
    for found in _KOREAN_RATIO.finditer(text):
        value = float(found.group(1))
        out.setdefault(f"{value:g}%", f"{value:g}%")
    return out


def scale_amount_values(text: str) -> set[str]:
    """글 안에서 **전체 사업 규모**(총사업비·운용 규모 …)로 읽히는 금액의 값 집합 — 한도로 쓰면 안 되는 값.

    같은 금액이 다른 곳에서 '한도·기업당'으로 적혔거나 예시 표(`(예시) 5,500만원`)의 숫자면 규모로 보지 않는다.
    2026-12-15 통합 점검: 128340 은 「연 50,000천 원 **한도** 지원」인데 같은 금액이 '총사업비' 곁에 한 번 나와
    정상 한도가 차단됐다. 금액이 여러 번 나오면 **한 곳이라도 받는 돈 라벨이 있으면** 한도로 본다.
    """
    scale: set[str] = set()
    receive: set[str] = set()
    for found in _FIGURE.finditer(text):
        line_start = text.rfind("\n", 0, found.start()) + 1
        line_end = text.find("\n", found.end())
        line = text[line_start : line_end if line_end != -1 else len(text)]
        key = _figure_key(found)
        # 2026-12-24: “%”는 금액 규모가 아니라 비율이다 — `총사업비의 80% 이내`·`민간부담금 10% 이상` 같은
        # 정상 조건을 "지원 한도로 쓸 수 없는 숫자"로 막지 않는다(128388).
        if key.endswith("%"):
            continue
        kind = refine.amount_label_kind(line, found.start() - line_start, found.end() - line_start)
        if kind == "scale":
            scale.add(key)
        elif kind in ("receive", "example"):
            receive.add(key)
    return scale - receive


# RFP(과제제안요구서) 형 R&D 공고의 한도 대체 문구 (2026-12-29) — 금액이 과제별로 다르거나 RFP 첨부에만 있다.
_RFP_CUE = re.compile(r"과제제안요구서|RFP")
_RFP_LIMIT_FALLBACK = "과제별 RFP 참조"
# 과제별 연구개발비가 공고문 표에 적힌 RFP 공고 — 대체 문구에 그 범위를 함께 적는다 (2027-01-01 128404·128466)
#   `총 12억원 이내` · `총 132억원 내` 처럼 한 과제·단계의 연구개발비를 적은 금액만 본다.
#   `18개 사업 40개 과제 총 442억원` 같은 사업 전체 규모 줄은 뺀다.
_RFP_TASK_BUDGET = re.compile(r"총\s*(\d[\d,]*(?:\.\d+)?)\s*(억|천만|백만|만)\s*원?\s*(?:이내|내외|내)")
_RFP_TOTAL_LINE = re.compile(r"개\s*과제|개\s*사업|예산")
_RFP_RESEARCH_CUE = re.compile(r"연구개발비|연구비|연구개발")


def rfp_limit_text(text: str) -> str:
    """한도 칸이 빈 RFP 공고의 대체 문구 — 과제별 연구개발비 범위를 읽을 수 있으면 함께 적는다.

    128404(국가신약개발)는 단계별 총연구비 8억~120억원, 128466(환경기술개발)은 과제별
    5.4억~224억원이 공고문에 `총 …원 내/이내/내외` 로 적혀 있다. 숫자를 지어내지 않고
    그 줄들만 읽으며, 범위를 못 읽으면 예전 문구(`과제별 RFP 참조`) 그대로 둔다.
    """
    if not _RFP_RESEARCH_CUE.search(text or ""):
        return _RFP_LIMIT_FALLBACK
    amounts: set[int] = set()
    for line in (text or "").splitlines():
        if _RFP_TOTAL_LINE.search(line):
            continue
        for found in _RFP_TASK_BUDGET.finditer(line):
            try:
                value = float(found.group(1).replace(",", "")) * refine._UNIT_WON[found.group(2)]
            except (ValueError, KeyError):
                continue
            if value > 0:
                amounts.add(round(value))
    if len(amounts) < 2:
        return _RFP_LIMIT_FALLBACK
    lo, hi = min(amounts), max(amounts)
    return f"과제별 상이(연구개발비 {refine._format_won(lo)}~{refine._format_won(hi)}, RFP 확인)"


def _table_figures_of_item(item: dict[str, Any]) -> dict[str, str]:
    """받은 글(queue item) 안의 표 셀 숫자 — 원문 조각과 공고 요약 칸에서 읽는다."""
    out: dict[str, str] = {}
    for part in item.get("source_parts") or []:
        if isinstance(part, dict) and isinstance(part.get("text"), str):
            out.update({key: shown for key, shown in table_figures(part["text"]).items() if key not in out})
    for field in ("name", "summary", "target", "apply_method"):
        value = item.get(field)
        if isinstance(value, str):
            out.update({key: shown for key, shown in table_figures(value).items() if key not in out})
    return out


def build_guide(
    item: dict[str, Any],
    row: dict[str, Any],
    *,
    held: dict[str, Any] | None = None,
    now: dt.datetime | None = None,
) -> tuple[dict[str, Any], list[str]]:
    """AI 가 쓴 칸을 초안 위에 얹고, 규칙 가공과 같은 공개 검사를 돌린다 → (guide, 문제 목록).

    held 는 이 글의 전문 행(biz_program_sources) — 확인표·숫자·발췌 검사는 전문 기준이다(없으면 attachment_text).
    """
    text, _, source_hash = _source_of(row, held)
    # 원문을 끝까지 읽었나 — 지금 DB 원문으로 계산한 모든 조각의 확인표와 순서까지 같아야 한다(조각이 없으면 검사하지 않는다)
    expected = [part["receipt"] for part in source.parts(str(row.get("id") or ""), text)]
    got = item.get("receipts")
    if expected and got != expected:
        matched = sum(1 for mine, theirs in zip(got if isinstance(got, list) else [], expected) if mine == theirs)
        return {}, [f"원문을 끝까지 읽지 않음 (확인표 {matched}/{len(expected)})"]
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
    received = queue_item(row, "", held)
    shown = figures(json.dumps(received, ensure_ascii=False))
    # 표 셀 숫자는 단위가 셀에 없다 — 머리줄의 단위를 붙여 함께 인정한다(2026-12-12)
    for key, cell in _table_figures_of_item(received).items():
        shown.setdefault(key, cell)
    unverified = [text for key, text in figures(json.dumps(written, ensure_ascii=False)).items() if key not in shown]
    if unverified:
        return {}, [f"원문·초안에서 확인되지 않는 숫자: {', '.join(unverified[:5])} — 확인하지 못한 값은 비운다"]
    # 지원 한도 칸에 총사업비(전체 사업 규모)를 쓰지 않게 — 원문이 "총사업비 6억원 · 개소당 2억원"처럼 적었을 때
    # 6억원을 '내가 받는 돈'으로 쓰면 3배 부품려 읽힌다(2026-12-12). 받는 돈(업체당·개소당·1인당)인 금액만 한도로 인정한다.
    limit_claimed = figures(str(written.get("limit_text") or ""))
    # 받는 돈(업체당·개소당·1인당·한도)으로 적힌 금액만 한도로 인정한다. 예시 표의 숫자도 규모가 아니다(2026-12-15).
    total_scale = scale_amount_values(text)
    # 비율(`80%`)은 금액 규모가 아니다 — 한도 문구에 `총사업비의 80% 이내` 같은 조건을 쓰지 못하게 막지 않는다(2026-12-24)
    off_limit = [shown_text for key, shown_text in limit_claimed.items() if key in total_scale and not key.endswith("%")]
    if off_limit:
        return {}, [
            f"지원 한도로 쓸 수 없는 숫자: {', '.join(off_limit[:3])} — 원문에서 총사업비·전체 사업 규모로 보입니다. "
            "공고문이 밝힌 지원 한도(업체당·개소당 …)를 쓰고, 없으면 비운다"
        ]

    base = dict(row.get("guide") or {})
    guide = {**base, **written}
    # 2026-12-29: RFP(과제제안요구서) 형 R&D 공고 — 금액이 과제별 RFP 에만 있어 한도 칸이 비었다(128542·128543·128552).
    # 카드 금액 칸이 빈 채로 나가지 않게 대체 안내를 싣는다. 금액을 확인한 공고는 AI 가 적은 limit_text 를 그대로 쓴다.
    if not str(guide.get("limit_text") or "").strip() and _RFP_CUE.search(text or ""):
        guide["limit_text"] = rfp_limit_text(text or "")
    guide.update(
        missing=refine.missing_of(guide),
        refined_by=AI,
        refined_at=(now or _now()).isoformat(timespec="seconds"),
        content_hash=row.get("content_hash") or "",
        attachment_hash=row.get("attachment_hash") or "",
        # AI 가 읽은 전문의 지문 — 전문이 나중에 채워지거나 바뀌면 reason() 이 changed 로 다시 올린다
        source_hash=source_hash,
        version=refine.GUIDE_VERSION,
    )
    excerpt = str(row.get("attachment_text") or "")
    # 2026-12-20: 시작일=종료일인데 본문·해설이 "소진 시까지" 면 firstcome 으로 보정(128390)
    refine.normalize_period(guide, text=f"{row.get('summary') or ''}\n{text}")
    # 2026-12-30: 해설이 적은 마감 시각·서류 칸·기간 한 줄을 다듬는다(아래 _tidy_guide — 점검 6건 유형)
    _tidy_guide(guide, row)
    # 전문을 읽었으면 그 길이가 기준이다. 발췌로 내려갔을 때는 예전처럼 초안이 적어 둔 길이를 쓴다(발췌는 1,500자뿐이다)
    chars = len(text) if text != excerpt else int(
        (base.get("quality") or {}).get("attachment_chars") or base.get("attachment_chars") or len(text)
    )
    quality.annotate(guide, attachment_chars=chars, attachment_text=text, checked_at=now or _now())
    if quality.publishable(guide):
        return guide, []
    return guide, list(guide["quality"].get("problems") or ["공개 검사를 통과하지 못함"])


# ── 해설 다듬기 — 마감 시각·서류 칸·기간 한 줄 (2026-12-30) ──────────
#
# 2026-12-30 통합 점검에서 나온 세 가지 유형을 한 자리에서 고친다.
#   ① 마감 시각 누락 6건(128582·128583·128581·128571·128579·128570) — 해설 본문에는
#      "2027년 1월 15일 17시까지" 처럼 시각을 썼는데 카드 기간에 시각이 안 붙었다.
#      공고문 원문(`’27. 1. 15(금) 17시까지`)에서 읽는 규칙(refine._find_deadline_time)은
#      **줄에 `:` 가 있는 줄**만 보고 `17시까지` 는 `마감` 이 있는 줄에서만 읽어, 원문 줄이
#      `(신청·접수기간) … 17시까지` 이면 놓쳤다. 해설·서류 칸에 적힌 시각이 원문과 같은 값을
#      가리키므로(숫자 검사를 이미 통과한 글이다) 그 시각으로 채운다.
#   ② 128568 통합 공고 — 서류 체크리스트 2~4번이 `신청·접수:`·`공고 확인:`·`문의:` 줄이었다.
#      서류 칸은 "무엇을 내야 하나"만 담아야 한다(FAQ "필요한 서류" 답도 이 목록을 그대로 쓴다).
#   ③ 128552 `apply_note` = "12:00 마감 · 12:00 마감" — 같은 조각이 두 번 붙었다.

# 날짜 뒤에 붙은 마감 시각 — `17시까지` · `18:00까지` · `16:00(우편 도착)`
_CLOCK_UNTIL = re.compile(r"(?<![\d:])([01]?\d|2[0-3])\s*시(?:\s*([0-5]?\d)\s*분)?\s*(?:까지|마감|전까지)")
_CLOCK_COLON_UNTIL = re.compile(r"(?<![\d:])([01]?\d|2[0-3])\s*:\s*([0-5]\d)\s*(?:까지|마감|전까지)")
# 날짜 바로 뒤에 붙은 HH:MM — `2027-01-28 12:00`, `2027. 1. 28.(목) 16:00(우편 도착)`, `… 15.(금) 18:00`
_CLOCK_AT_DATE = re.compile(r"^[\s.(\[]*(?:\([^)]{1,8}\)\s*)?[~∼]?\s*([01]?\d|2[0-3])\s*:\s*([0-5]\d)(?![\d:])")

# 서류가 아니라 **신청 안내** 줄 — 라벨이 붙어 서류 칸에 섞인다(128568)
_APPLY_LINE = re.compile(
    r"^\s*(?:신청|접수|공고\s*확인|확인|문의|연락|접수처|신청처|제출처)\s*[·/]?\s*(?:접수|처|확인|안내)?\s*[:：]"
)


def _end_date_markers(end: str) -> list[re.Pattern[str]]:
    """마감일을 해설 본문이 적는 모양들 — `2027-01-15` · `2027. 1. 15.` · `2027년 1월 15일` · `1월 15일`."""
    try:
        value = dt.date.fromisoformat(str(end or "")[:10])
    except ValueError:
        return []
    if not 2000 <= value.year <= 2040:
        return []
    return [
        # `2027-01-15`·`2027.01.15.`·`2027. 1. 15.`·`2027년 1월 15일` — 0 을 붙인 표기도 읽는다
        re.compile(
            rf"(?<!\d){value.year}\s*[.\-/년]\s*0?{value.month}\s*[.\-/월]\s*(?<!\d)0?{value.day}(?!\d)\s*일?"
        ),
        # 두 자리 연도로 줄인 모양 — `’27. 1. 15.(금) 18:00`
        re.compile(
            rf"[’'‘]?\s*{value.year % 100:02d}\s*[.\-/년]\s*0?{value.month}\s*[.\-/월]\s*(?<!\d)0?{value.day}(?!\d)\s*일?"
        ),
        re.compile(rf"(?<!\d)0?{value.month}\s*월\s*0?{value.day}\s*일(?!\d)"),
    ]


def _clock_near(marker_text: str) -> str:
    """날짜 바로 뒤 구간에서 마감 시각을 읽는다 → 'HH:MM' (없으면 빈 문자열)."""
    found = _CLOCK_UNTIL.search(marker_text)
    if found:
        return f"{int(found.group(1)):02d}:{int(found.group(2) or 0):02d}"
    found = _CLOCK_COLON_UNTIL.search(marker_text)
    if found:
        return f"{int(found.group(1)):02d}:{found.group(2)}"
    found = _CLOCK_AT_DATE.match(marker_text)
    if found:
        return f"{int(found.group(1)):02d}:{found.group(2)}"
    return ""


def deadline_time_from_prose(guide: dict[str, Any], *, end: str | None = None) -> str:
    """해설·서류 칸이 적은 **마감일 + 시각**에서 deadline_time 을 읽는다 (2026-12-30).

    마감일(`apply_end`)을 함께 적은 자리에서만 읽는다 — 본문 아무 데나 있는 `09:00 ~ 18:00` 같은
    운영 시간을 마감으로 올리지 않게. 날짜와 시각 사이는 24자까지만 본다.
    """
    end = str(end or guide.get("apply_end") or "").strip()[:10]
    markers = _end_date_markers(end)
    if not markers:
        return ""
    lines: list[str] = []
    for key in ("guide_text", "attachment_summary", "apply_note"):
        value = guide.get(key)
        if isinstance(value, str):
            lines.extend(value.splitlines())
    for item in guide.get("documents") or []:
        if isinstance(item, str):
            lines.append(item)
    for line in lines:
        for marker in markers:
            for found in marker.finditer(line):
                clock = _clock_near(line[found.end(): found.end() + 24])
                if clock:
                    return clock
    return ""


def split_apply_lines(guide: dict[str, Any]) -> list[str]:
    """서류 칸에서 **신청 안내** 줄을 떼어 낸다(128568) — 뗀 줄은 guide['apply_points'] 에 남긴다.

    서류 목록이 하나도 안 남으면(그 줄들뿐이었으면) 손대지 않는다 — 빈 서류 칸은
    공개 검사(quality)에서 `서류 없음`으로 반려된다.
    """
    documents = guide.get("documents")
    if not isinstance(documents, list):
        return []
    kept = [item for item in documents if not (isinstance(item, str) and _APPLY_LINE.match(item))]
    moved = [item for item in documents if isinstance(item, str) and _APPLY_LINE.match(item)]
    if not moved or not kept:
        return []
    guide["documents"] = kept
    current = [item for item in (guide.get("apply_points") or []) if isinstance(item, str)]
    guide["apply_points"] = (current + moved)[:6]
    return moved


def dedupe_apply_note(guide: dict[str, Any]) -> str:
    """`12:00 마감 · 12:00 마감` 처럼 같은 조각이 두 번 붙은 기간 한 줄을 하나로 (128552)."""
    note = str(guide.get("apply_note") or "").strip()
    if "·" not in note:
        return note
    kept: list[str] = []
    seen: set[str] = set()
    for part in (piece.strip() for piece in re.split(r"\s*·\s*", note)):
        key = re.sub(r"\s+", "", part)
        if not key or key in seen:
            continue
        seen.add(key)
        kept.append(part)
    if len(kept) != len([piece for piece in re.split(r"\s*·\s*", note) if piece.strip()]):
        guide["apply_note"] = " · ".join(kept)
    return str(guide.get("apply_note") or "")


def _tidy_guide(guide: dict[str, Any], row: dict[str, Any] | None = None) -> dict[str, Any]:
    """AI 해설을 반영하기 전에 다듬는다 — 마감 시각 채우기 · 서류 칸 분리 · 기간 한 줄 중복 제거.

    셋 다 **이미 검사를 통과한 글의 표기만** 손본다(숫자를 새로 만들지 않는다 — 시각은 해설이
    마감일과 함께 적은 값을 그대로 옮긴다).

    `row` 는 DB 행 — 해설 칸에 `apply_end` 가 없을 때(처음 만든 글)는 행의 마감일을 기준으로 본다.
    """
    if not str(guide.get("deadline_time") or "").strip():
        clock = deadline_time_from_prose(guide, end=str((row or {}).get("apply_end") or "") or None)
        if clock:
            guide["deadline_time"] = clock
    split_apply_lines(guide)
    dedupe_apply_note(guide)
    return guide


# ── 반영·공개 ───────────────────────────────────────────────
def apply(db: Any, payload: dict[str, Any], *, dry_run: bool = False, now: dt.datetime | None = None) -> dict[str, Any]:
    """AI 가 쓴 결과를 반영한다. 건마다 DB 를 다시 읽어, 원문 지문이 그대로인 글만 쓴다(같은 원문에 두 번 쓰면 나중 것이 남는다)."""
    items = [item for item in payload.get("items") or [] if isinstance(item, dict)]
    skips = [item for item in payload.get("skipped") or [] if isinstance(item, dict)]
    ids = [str(item.get("id") or "") for item in items + skips if item.get("id")]
    rows = {str(row.get("id")): row for row in db.programs_by_ids(ids)} if ids else {}
    # 전문도 지금 것을 다시 읽는다 — 확인표는 받은 뒤 바뀐 원문과 맞지 않는다
    held = {str(row.get("program_id")): row for row in db.sources_by_ids([str(item.get("id") or "") for item in items])}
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
        guide, problems = build_guide(item, row, held=held.get(program_id), now=now)
        if problems:
            report["rejected"].append({"id": program_id, "problems": problems})
            continue
        if dry_run:
            report["applied"].append(program_id)
            continue
        try:
            merged = {**row, **refine.columns_from_guide(guide)}
            pipeline.attach_deadline_time(merged, guide)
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


# ── 전문 다시 채우기 ────────────────────────────────────────
def refill(
    db: Any,
    *,
    limit: int = 10,
    budget: float = 240,
    dry_run: bool = False,
    cache_dir: str | Path | None = None,
    today: dt.date | None = None,
) -> dict[str, Any]:
    """전문이 안 채워진 글의 첨부를 다시 받아 biz_program_sources 를 채운다 — 한 번에 limit 건·budget 초만 쓰고 멈춘다.

    한 건씩 읽고 바로 저장하므로 언제 멈춰도 다음 실행이 이어서 한다(상태는 전문 표). 출처 API 는 부르지 않는다 —
    저장된 첨부 주소만 받고, 링크가 만료됐으면 공고 상세 페이지에서 새 링크를 찾는다(수집과 같은 enrich).
    못 읽은 파일은 meta 에 tries 를 쌓고 REFILL_TRIES 번까지 다시 시도한다(그 전에는 full 을 붙이지 않는다 → 다음 실행이
    다시 고른다). 그만큼 실패하면 full·ok=false 로 굳혀 다시 고르지 않는다. DB 에 못 쓰면 거기서 멈춘다(SupabaseError).
    돌려주는 값의 failed 는 이번에 본문을 못 읽은 글, remaining 은 아직 전문이 안 채워진 글 수.
    """
    waiting = unfilled(_states(db), today=today)
    earlier = {str(state["id"]): state.get("source_meta") or [] for state in waiting}
    chosen = [str(state["id"]) for state in (waiting[:limit] if limit else waiting)]
    report: dict[str, Any] = {"dry_run": dry_run, "targets": chosen, "filled": [], "failed": [], "remaining": len(waiting)}
    if dry_run:
        return report
    rows = {str(row.get("id")): row for row in db.programs_by_ids(chosen)}
    started = time.monotonic()
    for program_id in chosen:
        left = budget - (time.monotonic() - started)
        if left <= 0:
            break
        if program_id not in rows:
            continue
        program = pipeline.row_to_program(rows[program_id])
        program.attachment_text, program.attachment_meta = "", []  # DB 의 발췌를 전문으로 잘못 저장하지 않게
        # 수집이 보류한 글(스캔본 — attach_skip)도 한 번은 새 방식으로 읽어 '못 읽음'으로 남긴다
        program.extra.pop("attach_skip", None)
        enrich.enrich([program], config=enrich.AttachConfig(budget_seconds=left, cache_dir=Path(cache_dir) if cache_dir else None))
        for meta in program.attachment_meta:
            if not meta.get("ok"):
                meta["tries"] = _tries(meta, earlier[program_id]) + 1
                if meta["tries"] < REFILL_TRIES:
                    meta.pop("full", None)  # 아직 굳히지 않는다 — is_full 이 아니라서 다음 실행이 다시 받는다
        db.upsert_source({**pipeline.source_row(program), "program_id": program_id})
        report["filled" if program.attachment_text.strip() else "failed"].append(program_id)
        if source.is_full({"attachments": program.attachments, "attachment_meta": program.attachment_meta}):
            report["remaining"] -= 1
    return report


def _tries(meta: dict[str, Any], earlier: list[dict[str, Any]]) -> int:
    """이 파일을 리필이 지금까지 몇 번 못 읽었나 — 저장돼 있던 meta 에서 같은 url, 없으면 같은 name 으로 찾는다."""
    for key in ("url", "name"):
        for item in earlier:
            if meta.get(key) and item.get(key) == meta.get(key):
                return int(item.get("tries") or 0)
    return 0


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
      * DB 가 숨긴 글(pending·skipped)·지운 글(deleted_at)은 뺀다
      * 수집분(queue.json) 가운데 AI 가 써서 공개된 글도 넣는다
      * 이미 있는 글의 해설이 AI 가 쓴 것이면 DB 값으로 맞춘다
      * **DB 에 없는 글은 뺀다** — 2026-12-16에 규칙을 바꿨다. 전에는 "DB 에 아직 없는 글은 그대로 둔다"
        였는데, 그 규칙으로 DB 에서 지워진 글 7건이 스냅샷에만 남아 `/open`·`/programs`·사이트맵
        어디에도 없는 '고아 상세'(열리지만 내부 링크·색인 0)가 됐다.
        DB 를 못 읽은 경우(program_states 가 빈 목록)에는 **아무것도 지우지 않는다** — 그때 스냅샷을
        비우면 사이트가 빈 목록이 된다.
    """
    states = {
        str(state.get("id")): state
        for state in db.program_states([str(row.get("id")) for row in public + queue_rows if row.get("id")])
    }

    def state_of(row: dict[str, Any]) -> dict[str, Any] | None:
        return states.get(str(row.get("id") or ""))

    # DB 를 실제로 읽었는가 — 못 읽었으면(상태 0건) DB 에 없는 글을 지우지 않는다
    db_read = bool(states)

    def removable(row: dict[str, Any]) -> bool:
        """이 스냅샷 행을 뺄까 — DB 에 없거나, 지워졌거나, 비공개(pending·skipped)인 글"""
        state = state_of(row)
        if state is None:
            return db_read
        if str(state.get("deleted_at") or "").strip():
            return True
        return pipeline.is_hidden(state)

    pruned = [row for row in public if state_of(row) is None and db_read]
    kept = [row for row in public if not removable(row)]
    have = pipeline.public_ids(kept)

    # DB 의 공개 글 — 지난 스냅샷 순서를 지키고, 빠져 있던 글을 뒤에 붙인다.
    db_public = _db_public_rows(db)
    from_db: list[dict[str, Any]] = []
    for row in db_public:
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
    # 상태·신청 기간·해시태그도 DB 값으로 맞춘다 — DB 에서 마감된 글이 스냅샷에 '접수중'으로 남지 않게(2026-12-17),
    # 이전 트림에서 빠진 해시태그가 다시 만들어도 복원되지 않게(2026-12-20)
    merged, changed = pipeline.merge_rows(kept + from_db + added, written, sync_state=True)
    # AI 가 쓰지 않은 공개 글(규칙 시절 글)은 `written` 에 없어 해시태그가 복원되지 않는다(마감 162건 중
    # 84건 — 스냅샷 기준). public_programs 로 읽어 둔 DB 공개 행의 hashtags 만 따로 맞춘다 — 빈 값으로는 지우지 않는다.
    tag_updates = [
        {"id": row.get("id"), "hashtags": row.get("hashtags")}
        for row in db_public
        if row.get("id") and row.get("hashtags")
    ]
    if tag_updates:
        merged, tag_changed = pipeline.merge_rows(merged, tag_updates, sync_state=True)
        changed += tag_changed
    # 해설의 마감 시각(guide.deadline_time)을 extra.deadline_time 에도 남긴다 — 목록·API 가 guide 없이 읽는다(2026-12-21)
    for row in merged:
        pipeline.attach_deadline_time(row, row.get("guide"))
    counts = {
        "removed": len(public) - len(kept),
        "pruned": len(pruned),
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
#
# 2026-12-19 — **재는 값과 저장하는 값이 달랐다.** 상한은 `json.dumps(rows)`(구분자 기본값)로 쟀는데
# 파일은 `indent=2` 로 저장해, 실제 파일이 상한을 13% 넘는 2.15MB 였고 그 상태에서 상한에 "딱 맞춰"
# 365행 전부의 guide_text 가 지워졌다(공개 스냅샷 365행 · guide_text 0건). 이제 저장도 잰 것과 같은
# 압축 JSON(구분자 공백 없음)으로 하고, `snapshot_bytes()` 가 그 파일의 실제 바이트 수를 돌려준다.
#
# 2026-12-19 후속 — 압축 JSON 실측 1,898,192B(guide_text 없이)가 옛 상한 1,900,000B 에 거의 맞아
# guide_text(글당 약 700B)가 한 건도 들어가지 못했다. 365행 + AI 해설 본문을 모두 담으면 2.3MB 안팎이고
# gzip 으로는 520KB 안팎이라 Worker 번들 상한에 여유가 있다. 상한을 2,250,000B 로 올려 해설 본문이
# 우선 살아남게 한다(그래도 넘칠 때는 아래 `trim_snapshot` 이 중복 칸부터 덜어 낸다).
SNAPSHOT_BUDGET_BYTES = 2_250_000

# 저장 형식 — web/data/programs.json 은 사람이 읽는 파일이 아니라 번들에 들어가는 데이터다.
# 들여쓰기(2칸)를 빼면 같은 내용이 약 13% 작아진다(2026-12-19 실측 2,148,436 → 1,851,186바이트).
SNAPSHOT_SEPARATORS = (",", ":")


def snapshot_bytes(rows: list[dict[str, Any]]) -> int:
    """스냅아 파일에 실제로 들어가는 바이트 수 — 저장(`cli._write(..., compact=True)`)과 같은 형식.

    끝줄바꿈(`_write` 가 붙이는 `\\n`)까지 센다. 상한을 재는 값과 파일에 쓰는 값이 다르면,
    2026-12-19 처럼 상한을 넘긴 파일이 번들에 들어가거나 필요한 본문을 미리 지우게 된다.
    """
    body = json.dumps(rows, ensure_ascii=False, separators=SNAPSHOT_SEPARATORS)
    return len(body.encode("utf-8")) + 1


# 스냅샷을 덜 때 무리 밖에서 한 번에 덜어 내는 칸 — 마감 글에서 먼저 뺀다(카드·목록은 이 칸을 안 쓴다).
# 2026-12-20: `hashtags` 는 뺀다 — 목록의 소상공인 무관 판정(isOffTopic)이 제목+해시태그를 보는데,
# 마감 글 해시태그를 지우면 무관 공고 3건이 목록에 되살아났다(오프토픽 43→40).
_TRIM_EXTRAS = ("attachments", "documents", "pitfalls", "exclusions", "attachment_summary")
# `guide` 가 이미 갖고 있는 최상위 칸 — 값이 같든 다르든 guide 에 키가 있으면 던다(2026-12-21).
# 2026-12-20까지는 값이 “똑같을 때만” 던어 상한에 닿을 때만 조금씩 빠졌고, 12-21 스냅샷에는 181행×4칸 약 243KB가 그대로 남아 있었다.
# attachments·hashtags 는 guide 에 없고 목록·검색이 쓰므로 여기 넣지 않는다.
_TRIM_DUPLICATE_EXTRAS = ("documents", "pitfalls", "exclusions", "attachment_summary")
# 상세 화면이 DB(biz_programs.guide)에서 직접 읽는 guide 내부 칸 — 스냅샷(DB 를 못 읽을 때의 폴백)에는 필요 없다.
# 2026-12-20: 354행 기준 sections 479KB·forms 141KB·quality 39KB·evidence 28KB 가 상한을 차지해
# guide_text(해설 본문)가 0건으로 잘렸다. 이 네 칸을 guide_text 보다 먼저 덜어낸다(forms 는 hasForms 불리언만 남긴다).
_GUIDE_HEAVY_FIELDS = ("sections", "quality", "evidence")
# 웹이 읽지 않는 guide 칸 — 스냅샷 파일을 만드는 순간부터 뺀다(2026-12-21).
# 실데이터 389행 합계 약 114KB. attachment_hash 는 최상위 칸(program.attachment_hash)을 웹이 쓰고 guide 안의 것은 누구도 안 쓴다.
# 2026-12-22: `refined_at` 은 남긴다 — AI 가 해설을 다시 쓴 날을 웹의 최종 확인일(updatedOn)이 본다(128431 수정 공고).
_GUIDE_UNUSED_FIELDS = (
    "attachment_files",
    "attachment_hash",
    "content_hash",
    "source_hash",
    "refined_by",
    "apply_status",
)
# 마감 글에서 guide_text 보다 먼저 덜어 내는 해설 부가 칸 (2026-12-22) —
# 카드·목록은 쓰지 않고, 상세는 DB 에서 읽는다. 마감 169행에서 약 150~320KB 를 벌어 스냅샷 여유를 만든다.
_CLOSED_GUIDE_FIELDS = ("exclusions", "documents", "targets", "pitfalls", "attachment_summary")
# 마감 글의 소개문(summary) 상한 — 카드는 headline 을 먼저 쓰고 상세는 DB 를 읽는다 (2026-12-27).
_CLOSED_SUMMARY_CHARS = 100
# 활성 글에서 예산과 무관하게 먼저 덜어 내는 해설 부가 칸 (2026-12-28) —
# 카드·목록은 쓰지 않고(카드 소개문은 headline, '서류' 배지는 documents) 상세는 DB(guide)에서 먼저 읽는다.
# 실데이터 활성 263행의 targets·pitfalls·exclusions 합계 약 298KB. documents 는 남긴다.
_ACTIVE_GUIDE_FIELDS = ("targets", "pitfalls", "exclusions")



def drop_guide_heavy(row: dict[str, Any]) -> bool:
    """guide 안에서 상세가 DB 로 직접 읽는 무거운 칸을 덜어 낸다 — guide_text 보다 먼저, 예산과 무관하게 (2026-12-20/23).

    sections·forms·quality·evidence 를 덜면 실데이터 활성 166행에서 약 326KB 가 버는 반면,
    guide_text(해설 본문)는 약 400KB 다. 이 순서로 덜면 활성 글 전체(그리고 마감 글까지)의
    guide_text 가 보존된다. forms 는 서식이 있었다는 사실만 hasForms: true 로 남긴다.

    2026-12-23: 예산 초과 때만 이 단계를 쓰다 보니, 12-23 스냅샷(여유 1,557B, 수집 단계에선 5B)에서는
    활성 166행에 이 네 칸이 그대로 남아 있었다 — 내일 신규가 들어오는 순간 활성 글의 해설 내부 칸부터
    조용히 덜릴 상태였다. 웹은 상세를 DB(guide)에서 먼저 읽고 스냅샷은 폴백이므로, 마감 글
    부가 칸(CLOSED_GUIDE_FIELDS)처럼 예산과 무관하게 전 행에 미리 적용한다.
    """
    guide = row.get("guide")
    if not isinstance(guide, dict):
        return False
    new = dict(guide)
    changed = False
    if "forms" in new:
        forms = new.pop("forms")
        if forms:
            new["hasForms"] = True
        changed = True
    for key in _GUIDE_HEAVY_FIELDS:
        if key in new:
            new.pop(key, None)
            changed = True
    if changed:
        row["guide"] = new
    return changed


def trim_snapshot(rows: list[dict[str, Any]], *, budget: int = SNAPSHOT_BUDGET_BYTES) -> tuple[list[dict[str, Any]], str]:
    """스냅샷을 파일 상한 안으로 줄인다 → (행 목록, 무엇을 덜었는지).

    화면은 이 파일을 **DB 를 못 읽을 때만** 쓴다. 그래서 순서는 "목록에 필요한 칸은 끝까지 지킨다" 이다.
      1) 첨부 본문(attachment_text)·추출 정보 — 모든 글에서 (상세 발췌만 사라진다)
      2) 마감·기간 미상 글의 해설 본문(guide_text) → 해설 전체 → 카드에 안 쓰는 칸(서류·함정·제외·첨부 요약…)
         해시태그(`hashtags`)는 목록의 무관 공고 판정이 쓰므로 이 단계에서도 지우지 않는다.
      3) 그래도 넘치면 남은 글(접수 예정·상시·마감임박·접수 중)도 같은 순서로 — 마지막이 접수 중 글

    2026-12-12: 예전에는 2)·3) 단계를 **모든 글에 한꺼번에** 적용해서, 마감 글 103건 때문에 상한을 조금만 넘어도
    접수 중인 글의 해설까지 0건이 됐다(스냅샷이 해설 213건 ↔ 0건을 오갔다). 그 뒤 apply-refined 가 해설 없는
    스냅샷 행을 다시 읽어 200건 중 193건을 "검증 미달"로 떨궜다.

    2026-12-19: 재는 단위를 저장 단위(압축 JSON·실제 바이트)로 바꾸고(위 상한 설명), **마감 글에서 먼저**
    해설 본문을 덜어 접수 중 글의 해설 본문이 살아남게 순서를 명시했다. 해설 본문은 "무엇을 받는지"를
    말하는 AI 인용의 핵심이라, 마감된 공고의 본문보다 접수 중 공고의 본문이 훨씬 값지다.
    같은 날 후속: 활성 글의 `guide` 와 똑같은 최상위 부가 칸(문서·함정·제외·첨부 요약)을
    해설 본문보다 먼저 덜어 내는 단계를 넣었다(상한도 2,250,000B 로 올림).
    2026-12-20: 2,250,000B 안에서도 `guide.sections`·`quality`·`evidence`·`forms` 가 자리를 차지해
    guide_text 가 0건이었다 — 이 네 칸을 guide_text 보다 먼저 덜고, 마감 글의 `hashtags` 는 지우지 않는다.
    2026-12-21: 상한과 무관하게 ① 웹이 안 읽는 guide 칸(첨부 파일명·해시·가공 이력) ② guide 가 키를 가진
    최상위 중복 칸(값이 달라도)을 먼저 던다 — 실데이터 389행에서 약 368KB 여유(새 행 50건가량).
    2026-12-22: 상한과 무관하게 마감 글의 guide 부가 칸(exclusions·documents·targets·pitfalls·attachment_summary)을
    먼저 던다 — 마감 글의 해설 본문·활성 글의 해설 내부 칸을 지키고 스냅샷 여유를 만든다. `refined_at` 은 남긴다.
    2026-12-23: 해설 내부 칸(sections·forms→hasForms·quality·evidence)도 상한과 무관하게 전 행에 먼저 던다 —
    활성 166행에서 약 326KB 여유(12-23 스냅샷 여유 1,557B·수집 단계 5B 해소).
    2026-12-27: 여유 71,001B(3.2%)로 신규 8건 만에 상한에 닿았다. 예산과 무관하게 ① 마감 행 attachments
    ② 마감 행 summary 100자 축약 ③ 활성 행 guide.attachment_summary 를 먼저 던져 여유를 37만B(16.6%)로 넓힌다
    (실측 -301,769B).
    2026-12-28: 활성 22행의 첨부 본문(attachment_text·attachment_meta, 약 81KB)과 활성 263행 guide 의
    targets·pitfalls·exclusions(약 298KB)를 예산과 무관하게 먼저 던다 — 실측 -380,047B, 470행 2,009,111B 의
    여유가 240,889B(10.71%) → 620,936B(27.6%) 로 넓어진다(신규 약 68건 수용).
    documents(카드 '서류' 배지)·hashtags(무관 공고 판정)·headline·guide_text 는 남긴다.
    마감 guide_text 축약·활성 summary 150자·활성 attachments(2단계 C·D·E)는 여유가 15% 아래로 떨어질 때 꺼낸다.
    2026-12-29: 예산과 무관하게 마감 행의 해설 본문(guide.guide_text)을 먼저 던다 — 실측 마감 222행 -167,636B,
    486행 1,672,005B 여유 577,995B(25.69%) → 745,632B(33.14%)(신규 약 72건 수용, 30건/일 2.4일분 → 7일).
    마감 행의 headline·limit_text·hashtags 와 활성 행의 guide_text·documents 는 남긴다.
    활성 documents(B −91,450B)·활성 attachments(C −104,997B)·활성 guide_text 150자 컷(D)·활성 summary 150자 컷(E)은
    여유가 15% 아래로 다가올 때 꺼내는 2단계로 둔다(상세가 천첷해지므로 미리 덜지 않는다).
    """

    def size_of(row: dict[str, Any]) -> int:
        return len(json.dumps(row, ensure_ascii=False, separators=SNAPSHOT_SEPARATORS).encode("utf-8"))

    current = [dict(row) for row in rows]
    sizes = [size_of(row) for row in current]
    # json.dumps(list, separators=(",", ":")) = "[" + ",".join(rows) + "]" + "\\n"
    total = sum(sizes) + max(0, len(sizes) - 1) + 3

    def drop_unused_guide_fields(row: dict[str, Any]) -> bool:
        """웹이 읽지 않는 guide 칸(첨부 파일명·해시·가공 이력)을 던다 — 상한과 무관하게 먼저 (2026-12-21).

        실데이터 389행에서 약 114KB. 12-21 스냅샷은 상한 500B 아래에서 멈춰 새 행이 하나 늘면
        바로 다음 단계(해설 본문)가 잘리던 구조였다. 이 칸들은 상세·목록·API 어디서도 읽지 않는다
        (첨부 해시는 최상위 `attachment_hash` 를 쓴다).
        """
        guide = row.get("guide")
        if not isinstance(guide, dict):
            return False
        if not any(key in guide for key in _GUIDE_UNUSED_FIELDS):
            return False
        row["guide"] = {key: value for key, value in guide.items() if key not in _GUIDE_UNUSED_FIELDS}
        return True

    def drop_duplicate_extras(row: dict[str, Any]) -> bool:
        """guide 에 키가 있으면 최상위 중복 칸을 던다 — 값이 같든 다르든, 상한과 무관하게 (2026-12-21).

        2026-12-19: 365행에서 `documents`·`pitfalls`·`exclusions`(와 AI 글의 `attachment_summary`)가
        guide 안의 같은 값과 겹쳐 활성 글만 약 130KB 를 차지했다.
        2026-12-21: 값이 같을 때만 덜던 것을 guide 에 키가 있으면 무조건 덜게 바꿨다 — 화면은
        guideOf·program-list 가 guide 를 먼저 읽으므로(`guide` 값이 빠진 행은 최상위도 비어 있었다)
        최상위 칸을 덜어도 읽을 값이 그대로다. 181행×4칸 약 243KB 여유.
        """
        guide = row.get("guide")
        if not isinstance(guide, dict):
            return False
        changed = False
        for key in _TRIM_DUPLICATE_EXTRAS:
            if key in row and key in guide:
                row.pop(key, None)
                changed = True
        return changed

    def drop_closed_guide_fields(row: dict[str, Any]) -> bool:
        """마감 글의 카드 밖 해설 칸(제외·서류·대상·함정·첨부 요약)을 던다 — guide_text 보다 먼저 (2026-12-22).

        마감된 공고는 목록 카드가 이 칸들을 쓰지 않고, 상세는 DB(guide)에서 직접 읽는다. guide_text(무엇을 받는지)와
        headline·limit_text·hashtags 는 남긴다. 실데이터 마감 169행에서 약 150~320KB 여유.
        """
        if _trim_priority(row)[0] != 0:
            return False
        guide = row.get("guide")
        if not isinstance(guide, dict):
            return False
        if not any(key in guide for key in _CLOSED_GUIDE_FIELDS):
            return False
        row["guide"] = {key: value for key, value in guide.items() if key not in _CLOSED_GUIDE_FIELDS}
        return True

    def drop_closed_trim_extras(row: dict[str, Any]) -> bool:
        """마감 글의 첨부 목록·긴 요약을 던다 — 상한과 무관하게 먼저 (2026-12-27).

        화면은 상세를 DB(guide)에서 먼저 읽고, 목록 카드 소개문은 headline 을 먼저 쓴다.
        실데이터 마감 204행에서 attachments 약 84KB·100자 넘는 summary 약 107KB 를 번다.
        hashtags 는 목록의 무관 공고 판정(isOffTopic)이 쓰므로 남긴다.
        """
        if _trim_priority(row)[0] != 0:
            return False
        changed = False
        if "attachments" in row:
            row.pop("attachments", None)
            changed = True
        summary = row.get("summary")
        if isinstance(summary, str) and len(summary) > _CLOSED_SUMMARY_CHARS:
            row["summary"] = summary[:_CLOSED_SUMMARY_CHARS].rstrip()
            changed = True
        return changed

    def drop_active_attachment_summary(row: dict[str, Any]) -> bool:
        """활성 글의 guide.attachment_summary 를 던다 — 상한과 무관하게 먼저 (2026-12-27).

        카드 소개문(blurb)은 headline 을 먼저 쓰고 상세는 DB(guide)를 먼저 읽는다.
        실데이터 활성 244행에서 약 111KB. targets·pitfalls·exclusions·documents 는 남긴다
        (documents 는 카드 '서류' 배지가 읽는다).
        """
        if _trim_priority(row)[0] == 0:
            return False
        guide = row.get("guide")
        if not isinstance(guide, dict) or "attachment_summary" not in guide:
            return False
        row["guide"] = {key: value for key, value in guide.items() if key != "attachment_summary"}
        return True

    def drop_active_attachment_text(row: dict[str, Any]) -> bool:
        """활성 글의 첨부 본문·추출 정보를 던다 — 상한과 무관하게 먼저 (2026-12-28).

        상세 화면은 첨부 발췌·토막 추출 안내를 DB(attachment_text·attachment_meta)에서 먼저 읽고
        스냅샷은 DB 를 못 읽을 때의 폴백이다. 실데이터 활성 22행에서 약 81KB.
        attachments 목록(카드·상세 다운로드)은 남긴다.
        """
        if _trim_priority(row)[0] == 0:
            return False
        if "attachment_text" not in row and "attachment_meta" not in row:
            return False
        row.pop("attachment_text", None)
        row.pop("attachment_meta", None)
        return True

    def drop_active_guide_extras(row: dict[str, Any]) -> bool:
        """활성 글 guide 의 부가 칸(targets·pitfalls·exclusions)을 던다 — 상한과 무관하게 먼저 (2026-12-28).

        카드·목록은 이 칸들을 쓰지 않고 상세는 DB(guide)에서 먼저 읽는다. 실데이터 활성 263행에서 약 298KB.
        documents 는 카드 '서류' 배지가 읽으므로 남긴다.
        """
        if _trim_priority(row)[0] == 0:
            return False
        guide = row.get("guide")
        if not isinstance(guide, dict) or not any(key in guide for key in _ACTIVE_GUIDE_FIELDS):
            return False
        row["guide"] = {key: value for key, value in guide.items() if key not in _ACTIVE_GUIDE_FIELDS}
        return True

    steps: list[str] = []
    unused_rows = 0
    dup_rows = 0
    closed_rows = 0
    heavy_rows = 0
    closed_extra_rows = 0
    active_summary_rows = 0
    active_attach_rows = 0
    active_extra_rows = 0
    closed_text_rows = 0

    def drop_closed_guide_text(row: dict[str, Any]) -> bool:
        """마감 글의 해설 본문(guide.guide_text)을 던다 — 상한과 무관하게 먼저 (2026-12-29).

        화면은 상세를 DB(guide)에서 먼저 읽고, 마감된 공고의 해설 본문은 이미 지난 공고라 값이 가장 작다.
        실데이터 마감 222행에서 약 167,636B — 여유 25.69% → 33.14%(신규 약 72건 수용).
        headline·limit_text·hashtags 와 활성 글의 guide_text·documents 는 남긴다.
        """
        if _trim_priority(row)[0] != 0:
            return False
        guide = row.get("guide")
        if not isinstance(guide, dict) or "guide_text" not in guide:
            return False
        row["guide"] = {key: value for key, value in guide.items() if key != "guide_text"}
        return True

    for index, row in enumerate(current):
        before = sizes[index]
        removed_unused = drop_unused_guide_fields(row)
        removed_dup = drop_duplicate_extras(row)
        removed_closed = drop_closed_guide_fields(row)
        # 2026-12-23: 해설 내부 칸(sections·forms·quality·evidence)도 예산과 무관하게 전 행에 먼저 덜는다
        removed_heavy = drop_guide_heavy(row)
        removed_closed_extra = drop_closed_trim_extras(row)
        removed_active_summary = drop_active_attachment_summary(row)
        removed_active_attach = drop_active_attachment_text(row)
        removed_active_extra = drop_active_guide_extras(row)
        # 2026-12-29: 마감 행의 해설 본문도 예산과 무관하게 먼저 덜는다
        removed_closed_text = drop_closed_guide_text(row)
        if (
            removed_unused
            or removed_dup
            or removed_closed
            or removed_heavy
            or removed_closed_extra
            or removed_active_summary
            or removed_active_attach
            or removed_active_extra
            or removed_closed_text
        ):
            sizes[index] = size_of(row)
            total -= before - sizes[index]
            unused_rows += 1 if removed_unused else 0
            dup_rows += 1 if removed_dup else 0
            closed_rows += 1 if removed_closed else 0
            heavy_rows += 1 if removed_heavy else 0
            closed_extra_rows += 1 if removed_closed_extra else 0
            active_summary_rows += 1 if removed_active_summary else 0
            active_attach_rows += 1 if removed_active_attach else 0
            active_extra_rows += 1 if removed_active_extra else 0
            closed_text_rows += 1 if removed_closed_text else 0
    if dup_rows:
        steps.append(f"중복 부가 칸 {dup_rows}건 뺌")
    if unused_rows:
        steps.append(f"guide 미사용 칸 {unused_rows}건 뺌")
    if closed_rows:
        steps.append(f"마감 글 해설 부가 칸 {closed_rows}건 뺌")
    if heavy_rows:
        steps.append(f"해설 내부 칸 {heavy_rows}건 뺌")
    if closed_extra_rows:
        steps.append(f"마감 글 첨부·긴 요약 {closed_extra_rows}건 뺌")
    if active_summary_rows:
        steps.append(f"활성 글 첨부 요약 {active_summary_rows}건 뺌")
    if active_attach_rows:
        steps.append(f"활성 글 첨부 본문 {active_attach_rows}건 뺌")
    if active_extra_rows:
        steps.append(f"활성 글 해설 부가 칸 {active_extra_rows}건 뺌")
    if closed_text_rows:
        steps.append(f"마감 글 해설 본문(선제) {closed_text_rows}건 뺌")
    if total <= budget:
        return current, "·".join(steps) or "그대로"

    for index, row in enumerate(current):
        if "attachment_text" in row or "attachment_meta" in row:
            row.pop("attachment_text", None)
            row.pop("attachment_meta", None)
            new_size = size_of(row)
            total -= sizes[index] - new_size
            sizes[index] = new_size
    steps.append("첨부 본문 뺌")
    if total <= budget:
        return current, "·".join(steps)

    order = sorted(range(len(current)), key=lambda index: _trim_priority(current[index]))
    closed = {index for index in order if _trim_priority(current[index])[0] == 0}

    def drop_guide_text(row: dict[str, Any]) -> bool:
        guide = row.get("guide")
        if not isinstance(guide, dict) or ("guide_text" not in guide and "attachment_summary" not in guide):
            return False
        guide = dict(guide)
        guide.pop("guide_text", None)
        guide.pop("attachment_summary", None)
        row["guide"] = guide
        return True

    def drop_guide(row: dict[str, Any]) -> bool:
        return row.pop("guide", None) is not None

    def drop_extras(row: dict[str, Any]) -> bool:
        changed = False
        for key in _TRIM_EXTRAS:
            if key in row:
                row.pop(key, None)
                changed = True
        return changed

    # 단계 순서 — 마감 글의 해설 본문 → 마감 글의 카드 밖 칸 → 나머지 글의 해설 본문 → 해설 전체.
    # 중복 부가 칸·guide 미사용 칸·해설 내부 칸(상세가 DB 에서 읽는다)은 위에서 이미 상한과 무관하게 덜었다.
    stages: list[tuple[str, set[int] | None, object]] = [
        ("마감 글 해설 본문", closed, drop_guide_text),
        ("마감 글 부가 칸", closed, drop_extras),
        ("해설 본문", None, drop_guide_text),
        ("해설", None, drop_guide),
    ]
    counts_by_stage: dict[str, int] = {}
    for label, only, drop in stages:
        # 한 단계가 끝날 때마다 총량을 저장 형식으로 다시잰다(누적 오차 방지)
        for index in order:
            if total <= budget:
                break
            if only is not None and index not in only:
                continue
            changed = drop(current[index])
            if not changed:
                continue
            after = size_of(current[index])
            total -= sizes[index] - after
            sizes[index] = after
            counts_by_stage[label] = counts_by_stage.get(label, 0) + 1
    for label, _only, _drop in stages:
        if counts_by_stage.get(label):
            steps.append(f"{label} {counts_by_stage[label]}건 뺌")
    return current, "·".join(steps) or "그대로"


# 스냅샷을 덜 때의 무리 — 작을수록 먼저 던진다.
# `upcoming`(접수 예정)은 `open` 과 같은 무리다 — 아직 열리지 않은 공고의 해설은 접수 중인 글과
# 똑같이 화면에 필요하다. 예전에는 `unknown` 과 같은 1 에 두어 `128332`(2027-01-04 시작)의
# 해설이 먼저 지워졌다(2026-12-17).
_TRIM_GROUP = {
    "closed": 0,
    "unknown": 1,
    "": 1,
    "soon": 2,
    "always": 2,
    "firstcome": 3,
    "upcoming": 3,
    "open": 3,
}


def _trim_priority(row: dict[str, Any]) -> tuple[int, str]:
    """스냅샷을 덜 때 먼저 던질 글이 앞에 온다 — 마감 글 → 상태 모름 → 예정·상시 → 접수 중, 마감일 이른 순."""
    status = str(row.get("status") or "")
    group = 0 if pipeline.is_expired(row) else _TRIM_GROUP.get(status, 1)
    return group, str(row.get("apply_end") or "9999")
