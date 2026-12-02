"""공고 요약문 재정제 — 이미 수집·공개된 글의 `summary`·`target`·`apply_method` 를 다시 다듬는다.

수집(`sources/bizinfo.py`)은 이제 처음부터 `normalize.tidy_notice` 를 거치지만, 그 전에 모인
공고(스냅샷 `web/data/programs.json`·DB `biz_programs`)에는 `☞ 국내 중소ㆍ중견 기업`,
`※ 사업별 지원대상 상이 공고문 참조`, `ㅇ 홈플러스 …` 같은 원문 기호와 상투 문구가 그대로 남아 있다.

이 모듈은 그 글들을 같은 규칙으로 한 번 더 다듬는 순수 함수만 둔다 — 네트워크·키 없이 돈다.
CLI: `python -m biz_data tidy-notices --dry-run`, `--push` 면 DB 까지 반영.
"""

from __future__ import annotations

from typing import Any, Iterable

from .normalize import tidy_notice

# 화면·검색·AI 인용에 그대로 나가는 글 칸 — 제목(name)은 공고 이름 그대로 두므로 건드리지 않는다
FIELDS = ("summary", "target", "apply_method")


def tidy_row(row: dict[str, Any]) -> tuple[dict[str, Any], dict[str, tuple[str, str]]]:
    """행 하나 → (다듬은 행, {칸: (전, 후)}). 바뀐 칸만 새 값으로 갈아 끼운다."""
    new_row = dict(row)
    diffs: dict[str, tuple[str, str]] = {}
    for key in FIELDS:
        value = row.get(key)
        if not isinstance(value, str) or not value.strip():
            continue
        tidied = tidy_notice(value)
        if tidied and tidied != value:
            new_row[key] = tidied
            diffs[key] = (value, tidied)
    return new_row, diffs


def tidy_rows(rows: Iterable[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[tuple[str, dict[str, tuple[str, str]]]]]:
    """행 목록 → (다듬은 행 목록(순서 유지), [(id, 바뀐 칸)])."""
    out: list[dict[str, Any]] = []
    changed: list[tuple[str, dict[str, tuple[str, str]]]] = []
    for row in rows:
        new_row, diffs = tidy_row(row)
        if diffs:
            changed.append((str(row.get("id") or ""), diffs))
        out.append(new_row)
    return out, changed


def db_fields(diffs: dict[str, tuple[str, str]]) -> dict[str, str]:
    """바뀐 칸만 DB PATCH payload 로 — guide 안의 값은 시키지 않는다(해설은 2차 가공이 맡는다)."""
    return {key: after for key, (_before, after) in diffs.items() if key in FIELDS}
