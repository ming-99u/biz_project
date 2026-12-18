"""2026-12-10 이전에 잘려 들어간 값(금액·이메일·날짜) 복구 — 증거가 있을 때만 덮어쓰는 멱등 백필.

왜 (2026-12-18 통합 점검 · `_chk1218/report-2026-12-18.md` 1-2)
  화면 함수 `web/lib/text.ts` 의 `collapseRepeats` 가 되풀이된 덩어리를 **한글인지 보지 않고** 접었다.
  `5,000,000원 → 5,000원`, `jwjwjw@kead.or.kr → jw@kead.or.kr`, `02-000-0000 → 02-00`,
  `2026.11.11 → 2026.11`. 수집 파이프라인(`normalize.collapse_repeats`)은 2026-12-10 에 같은 가드를
  넣었지만, **그 전에 수집된 글은 이미 잘린 값이 DB(biz_programs·biz_program_sources)에 들어가 있다**.
  화면 함수만 고치면 그 뒤로 나가는 문장은 지켜지지만, 이미 잘린 값은 되살아나지 않는다.

어떻게
  * 원문(공고문 첨부)을 **다시 받아** 지금 규칙으로 파싱한다 — 잘린 값은 원문에만 남아 있다.
  * 지금 DB 값이 **고치기 전 규칙으로 접은 값과 같을 때만** 덮어쓴다. 즉 "이 값은 그 버그가 만든 것"이라는
    증거가 있을 때만 손댄다. 이미 맞는 값·다른 이유로 다른 값은 건드리지 않는다.
  * 그래서 몇 번을 돌려도 결과가 같다(멱등). 두 번째 실행은 바꿀 것이 없다.
  * 전문(biz_program_sources.text)이 복구되면 `attachment_hash` 도 새 값으로 바꾼다 — 다음 AI 2차 가공이
    이 글을 `changed` 로 집어 가 해설(금액·서류·함정)을 고친 전문으로 다시 쓴다.

CLI: `python -m biz_data repair-collapsed --ids PBLN_000000000128033 --apply`
(`--dry-run` 이 기본 — 무엇을 바꿀지 먼저 보여 준다. `--api-pages` 를 주면 요약·지원대상도 되살린다)
"""

from __future__ import annotations

import re
import time
from collections.abc import Iterable
from pathlib import Path
from typing import Any

from . import enrich, pipeline, source

#: 2026-12-10 이전 규칙 — 한글 가드가 없던 정규식. '그 버그가 만든 값'인지 확인하는 데만 쓴다.
_LEGACY_REPEAT = re.compile(r"(.{2,40}?)\1{1,}")
#: 스냅샷·biz_programs 에 넣는 첨부 발췌 길이(collect --store-chars 기본값과 같다)
STORE_CHARS = 1_500


def legacy_collapse(text: str, *, passes: int = 3) -> str:
    """2026-12-10 이전 `collapseRepeats` — 숫자·이메일·날짜까지 접던 규칙(비교용)."""
    for _ in range(passes):
        trimmed = _LEGACY_REPEAT.sub(lambda m: m.group(1), text)
        if trimmed == text:
            break
        text = trimmed
    return text


def excerpt(text: str, *, chars: int = STORE_CHARS) -> str:
    """화면·DB 에 넣는 발췌 — `collect --store-chars` 와 같은 규칙(길면 자르고 말줄임)."""
    body = text or ""
    if chars and len(body) > chars:
        return body[:chars].rstrip() + "…"
    return body


def bug_variants(fresh: str) -> set[str]:
    """고치기 전 규칙이 이 원문에서 만들어 냈을 수 있는 값들(줄 단위·전체 두 가지)."""
    variants = {legacy_collapse(fresh).strip()}
    variants.add("\n".join(legacy_collapse(line) for line in fresh.splitlines()).strip())
    return {value for value in variants if value}


def needs_restore(stored: Any, fresh: Any) -> bool:
    """지금 값이 '고치기 전 규칙으로 접힌 원문'일 때만 True — 증거 없는 덮어쓰기를 막는다."""
    have = str(stored or "").strip()
    good = str(fresh or "").strip()
    if not have or not good or have == good:
        return False
    return have in bug_variants(good)


def restore_plan(
    stored: dict[str, Any],
    fresh: dict[str, Any],
) -> dict[str, tuple[str, str]]:
    """행 하나에서 되살릴 칸 — {칸: (지금 값, 되살릴 값)}. 증거가 없는 칸은 넣지 않는다.

    stored·fresh 의 키: `summary`·`target`·`attachment_text`(발췌)·`source_text`(전문)
    """
    plan: dict[str, tuple[str, str]] = {}
    for key in ("summary", "target", "attachment_text", "source_text"):
        before = stored.get(key)
        after = fresh.get(key)
        if needs_restore(before, after):
            plan[key] = (str(before), str(after))
    return plan


def _needs_hash(plan: dict[str, tuple[str, str]]) -> bool:
    """전문·발췌가 복구되면 해설도 다시 써야 한다 — AI 대기열이 알아채도록 지문을 바꾼다."""
    return any(key in plan for key in ("source_text", "attachment_text"))


def repair(
    db: Any,
    *,
    ids: Iterable[str] | None = None,
    before: str | None = None,
    limit: int = 50,
    dry_run: bool = True,
    api_pages: int = 0,
    budget: float = 600.0,
    cache_dir: str | Path | None = None,
    store_chars: int = STORE_CHARS,
    daily: Iterable[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """잘린 값을 되살린다 — 돌려주는 값은 미리보기·실행 결과(JSON 으로 찍어도 되는 모양).

    db 는 `supabase.Supabase`(또는 같은 메서드를 가진 것) — `programs_by_ids`·`sources_by_ids`·
    `upsert_source`·`patch_program` 을 쓴다. `daily` 는 기업마당 목록에서 받은 정규화 결과
    (`sources.bizinfo.to_normalized`) — 주면 요약·지원대상을 출처 API 값으로 되살린다.
    """
    chosen = [str(value) for value in (ids or []) if value]
    if not chosen and before:
        chosen = [str(row.get("id")) for row in db.programs_before(before, cap=limit)][:limit]
    chosen = chosen[:limit] if limit else chosen
    report: dict[str, Any] = {
        "dry_run": dry_run,
        "targets": chosen,
        "restored": [],
        "unchanged": [],
        "failed": [],
        "fields": 0,
    }
    if not chosen:
        return report

    rows = {str(row.get("id")): row for row in db.programs_by_ids(chosen)}
    stored_sources = {
        str(row.get("program_id")): str(row.get("text") or "")
        for row in db.sources_by_ids([program_id for program_id in chosen if program_id in rows])
    }
    from_api = _api_map(daily) if daily is not None else {}
    started = time.monotonic()

    for program_id in chosen:
        row = rows.get(program_id)
        if row is None:
            report["failed"].append({"id": program_id, "reason": "DB에 없음"})
            continue
        left = budget - (time.monotonic() - started)
        if left <= 0:
            report["failed"].append({"id": program_id, "reason": "시간 예산 초과 — 다음 실행에서 이어서"})
            break
        program = pipeline.row_to_program(row)
        # 지금 DB 의 발췌를 전문으로 착각해 저장하지 않게 비우고, 못 읽은 표시(attach_skip)도 한 번은 지운다
        program.attachment_text = ""
        program.attachment_meta = []
        program.extra.pop("attach_skip", None)
        try:
            enrich.enrich(
                [program],
                config=enrich.AttachConfig(budget_seconds=left, cache_dir=Path(cache_dir) if cache_dir else None),
                only_missing=False,
            )
        except Exception as error:  # noqa: BLE001 — 한 건 실패가 백필 전체를 멈추지 않게
            report["failed"].append({"id": program_id, "reason": f"{type(error).__name__}: {error}"})
            continue

        fresh_text = program.attachment_text.strip()
        if not fresh_text:
            report["failed"].append({"id": program_id, "reason": "첨부 원문을 다시 읽지 못함(링크 만료·스캔본)"})
            continue
        fresh = {
            "source_text": fresh_text,
            "attachment_text": excerpt(fresh_text, chars=store_chars),
        }
        api = from_api.get(str(row.get("source_id") or ""))
        if api is not None:
            fresh["summary"] = api.get("summary") or ""
            fresh["target"] = api.get("target") or ""
        stored = {
            "source_text": stored_sources.get(program_id, ""),
            "attachment_text": row.get("attachment_text") or "",
            "summary": row.get("summary") or "",
            "target": row.get("target") or "",
        }
        plan = restore_plan(stored, fresh)
        if not plan:
            report["unchanged"].append(program_id)
            continue

        entry: dict[str, Any] = {
            "id": program_id,
            "name": str(row.get("name") or "")[:60],
            "fields": {key: {"before": before[:160], "after": after[:160]} for key, (before, after) in plan.items()},
        }
        if not dry_run:
            try:
                _write(db, row, program, plan, fresh=fresh, store_chars=store_chars)
            except Exception as error:  # noqa: BLE001
                report["failed"].append({"id": program_id, "reason": f"{type(error).__name__}: {error}"})
                continue
            entry["written"] = True
        report["restored"].append(entry)
        report["fields"] += len(plan)

    if api_pages and not from_api:
        report["note"] = "출처 API 목록을 주지 않아 요약·지원대상은 복구하지 않았습니다(--api-pages 확인)."
    return report


def _api_map(daily: Iterable[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """기업마당 목록(정규화된 dict 또는 NormalizedProgram) → {공고번호: {summary, target}}."""
    out: dict[str, dict[str, Any]] = {}
    for item in daily:
        data = item if isinstance(item, dict) else getattr(item, "__dict__", {})
        source_id = str(data.get("source_id") or "")
        if not source_id:
            continue
        out[source_id] = {
            "summary": str(data.get("summary") or ""),
            "target": str(data.get("target") or ""),
        }
    return out


def _write(
    db: Any,
    row: dict[str, Any],
    program: Any,
    plan: dict[str, tuple[str, str]],
    *,
    fresh: dict[str, str],
    store_chars: int,
) -> None:
    """복구한 값을 DB 에 쓴다 — 전문은 전문 표에, 발췌·지문은 글 표에(조건부 쓰기)."""
    fields: dict[str, Any] = {}
    for key in ("summary", "target"):
        if key in plan:
            fields[key] = plan[key][1]
    if "attachment_text" in plan:
        fields["attachment_text"] = excerpt(fresh["source_text"], chars=store_chars)
    if _needs_hash(plan):
        # 해설이 고친 전문을 다시 읽도록 지문을 새로 — 다음 AI 2차 가공이 changed 로 집어 간다
        fields["attachment_hash"] = program.attachment_hash()
    if "source_text" in plan:
        db.upsert_source(pipeline.source_row(program))
    if not fields:
        return
    content_hash = str(row.get("content_hash") or "")
    if not content_hash:
        raise RuntimeError("content_hash 가 없어 조건부 쓰기를 할 수 없습니다")
    if not db.patch_program(str(row.get("id")), fields, content_hash=content_hash):
        raise RuntimeError("그사이 원문이 바뀌어 쓰지 않았습니다(content_hash 불일치)")


def known_damage_ids() -> list[str]:
    """2026-12-18 점검에서 확인한 잘린 값 — 기본 대상(전체 id 형식)."""
    return [
        "bizinfo:PBLN_000000000128033",
        "bizinfo:PBLN_000000000127946",
        "bizinfo:PBLN_000000000127314",
        "bizinfo:PBLN_000000000128076",
    ]


def is_full_source(row: dict[str, Any]) -> bool:
    """전문이 채워진 글인가 — `source-refill` 과 같은 기준(복구 뒤 점검용)."""
    return source.is_full(row)
