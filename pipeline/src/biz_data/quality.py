"""2차 가공 결과 검증 — 이 해설을 공개해도 되는가.

`collect` 가 만드는 해설은 규칙으로 뽑은 것이라 비어 있을 때가 있다(첨부를 못 읽은 공고).
그런 공고를 그대로 사이트에 올리면 화면이 "공고 확인"만 늘어놓는다 — 복지모아(gov_project)가
대기열 검증(`clean_guide`)을 통과한 글만 공개하는 것과 같은 기준을 비즈모아에도 둔다.

원칙
  * 판정은 `guide.quality` 에 남긴다 — 왜 공개하지 않았는지 화면·로그·대기열에서 읽을 수 있게.
  * 막는 것(problems)과 아직 못 채운 것(filled 부족)을 구분하지 않는다. 공개 여부만 본다.
  * 고치지 않는다. 값이 규격을 넘으면 잘라 내지 않고 문제로 돌려준다(자르면 문장이 깨진다).

공개 조건(`check(...)["ok"]`)
  1) 공고문 첨부를 실제로 읽었다 — `attachment_chars >= MIN_ATTACHMENT_CHARS`
     (요약문만으로 만든 해설은 공개하지 않는다 — 2026-12-01 사용자 결정: 수집 후 바로 공개하지 않고
      가공·검증이 끝난 것만 공개)
  2) 제목(headline)이 있다
  3) 한도·금리·대상·서류·함정·제외 중 2가지 이상이 채워졌다
  4) 규격 위반(길이·HTML·마크다운·https 아닌 서식·규격 밖 후기)이 없다
"""

from __future__ import annotations

import datetime as dt
import re
from typing import Any

from . import reviews as review_rules

GUIDE_VERSION = 1

HEADLINE_MIN = 8
HEADLINE_MAX = 140
SUMMARY_MAX_LINES = 5
MIN_ATTACHMENT_CHARS = 200
MIN_FILLED = 2
# 목록 칸의 상한 — 넘으면 잘라 내지 않고 문제로 돌려준다
LIST_LIMITS: dict[str, tuple[int, int]] = {
    "targets": (6, 150),
    "exclusions": (8, 150),
    "documents": (12, 90),
    "pitfalls": (3, 160),
}
TEXT_LIMITS = {"limit_text": 40, "rate_text": 40, "headline": HEADLINE_MAX}
FILLED_KEYS = ("limit_text", "rate_text", "targets", "documents", "pitfalls", "exclusions")

_HTML = re.compile(r"<[a-zA-Z/!]")
# 마크다운 강조 — `**굵게**` 처럼 별표가 **짝을 이룰 때만** 마크업으로 본다.
# 공고문은 각주를 `구축기업**`, `완료기술*을 사업화한**` 처럼 별표 하나로 달아 두는데,
# 2026-12-04 이걸 마크다운으로 봐서 멀쩡한 공고 5건이 갱신 보류됐다.
_EMPHASIS = re.compile(r"\*\*[^\s*][^*\n]*\*\*")
# 줄 첫머리의 `** ` 는 마크다운 글머리표다 (`**굵게` 로 시작하는 줄).
_BULLET = re.compile(r"^\s*\*\*\s", re.MULTILINE)
_SPACES = re.compile(r"\s+")


def _text(value: Any) -> str:
    return _SPACES.sub(" ", str(value or "")).strip()


def _bad_markup(value: str) -> bool:
    """태그·마크다운 강조가 섞였는지 (`소득 < 140만원` 같은 부등호는 통과).

    별표는 **짝이 맞을 때만** 마크업이다 — 공고문 각주(`기업**`)는 통과시킨다.
    """
    text = str(value or "")
    if _HTML.search(text):
        return True
    return bool(_EMPHASIS.search(text)) or bool(_BULLET.search(text))


def check(
    guide: dict[str, Any] | None,
    *,
    attachment_chars: int | None = None,
    checked_at: dt.datetime | None = None,
) -> dict[str, Any]:
    """해설 하나를 공개 기준으로 본다 — 고치지 않고 판정만 돌려준다."""
    problems: list[str] = []
    filled = 0
    guide = guide if isinstance(guide, dict) else {}
    chars = int(attachment_chars if attachment_chars is not None else guide.get("attachment_chars") or 0)

    headline = _text(guide.get("headline"))
    if not headline:
        problems.append("headline 이 비어 있음")
    elif not (HEADLINE_MIN <= len(headline) <= HEADLINE_MAX):
        problems.append(f"headline 길이 {len(headline)}자 ({HEADLINE_MIN}~{HEADLINE_MAX}자)")
    elif _bad_markup(headline):
        problems.append("headline 에 HTML·마크다운 기호")

    if chars < MIN_ATTACHMENT_CHARS:
        problems.append(f"첨부 본문을 읽지 못함({chars}자) — 공고 요약만으로 만든 해설은 공개하지 않는다")

    summary = guide.get("attachment_summary")
    if isinstance(summary, str) and summary.strip():
        lines = [line for line in summary.splitlines() if line.strip()]
        if len(lines) > SUMMARY_MAX_LINES:
            problems.append(f"attachment_summary 가 {len(lines)}줄 (최대 {SUMMARY_MAX_LINES}줄)")
        for line in lines:
            if _bad_markup(line):
                problems.append("attachment_summary 에 HTML·마크다운 기호")
                break

    for key, limit in TEXT_LIMITS.items():
        value = _text(guide.get(key))
        if not value:
            continue
        if len(value) > limit:
            problems.append(f"{key} 가 {len(value)}자 (최대 {limit}자)")
        if _bad_markup(value):
            problems.append(f"{key} 에 HTML·마크다운 기호")
        if key in FILLED_KEYS:
            filled += 1

    for key, (max_n, each) in LIST_LIMITS.items():
        value = guide.get(key)
        if not value:
            continue
        if not isinstance(value, list):
            problems.append(f"{key} 는 문자열 배열이어야 함")
            continue
        if len(value) > max_n:
            problems.append(f"{key} 가 {len(value)}개 (최대 {max_n}개)")
        for item in value:
            text = _text(item)
            if len(text) > each:
                problems.append(f"{key} 항목이 {len(text)}자 (한 항목 최대 {each}자)")
            if _bad_markup(text):
                problems.append(f"{key} 항목에 HTML·마크다운 기호")
                break
        if value:
            filled += 1

    for form in guide.get("forms") or []:
        if not isinstance(form, dict):
            problems.append("forms 항목이 객체가 아님")
            continue
        if not str(form.get("url") or "").startswith("https://"):
            problems.append(f"forms 주소가 https 가 아님: {str(form.get('url') or '')[:60]}")
        if not _text(form.get("name")):
            problems.append("forms 이름이 비어 있음")

    for review in guide.get("reviews") or []:
        if not isinstance(review, dict):
            problems.append("reviews 항목이 객체가 아님")
            continue
        for field in ("summary", "headline"):
            why = review_rules.review_text_problem(review.get(field)) if review.get(field) else None
            if why:
                problems.append(f"reviews.{field} — {why}")

    if filled < MIN_FILLED:
        problems.append(f"뽑힌 항목이 {filled}가지 (한도·금리·대상·서류·함정·제외 중 최소 {MIN_FILLED}가지)")

    checked = (checked_at or dt.datetime.now(dt.timezone.utc)).isoformat(timespec="seconds")
    return {
        "version": GUIDE_VERSION,
        "ok": not problems,
        "problems": problems[:12],
        "filled": filled,
        "attachment_chars": chars,
        "checked_at": checked,
    }


def publishable(guide: dict[str, Any] | None) -> bool:
    """이 해설을 공개해도 되는가. 검증 기록이 없으면 공개하지 않는다(먼저 검증한다)."""
    quality = (guide or {}).get("quality") if isinstance(guide, dict) else None
    return bool(isinstance(quality, dict) and quality.get("ok"))


def annotate(guide: dict[str, Any], *, attachment_chars: int | None = None) -> dict[str, Any]:
    """guide 에 quality 를 붙여 돌려준다(같은 dict 를 고친다)."""
    guide["quality"] = check(guide, attachment_chars=attachment_chars)
    return guide


def pending_reason(guide: dict[str, Any] | None) -> str:
    """공개하지 않을 때 사람에게 보여 줄 한 줄 — 대기열·로그·보고에 그대로 쓴다."""
    quality = (guide or {}).get("quality") if isinstance(guide, dict) else None
    problems = (quality or {}).get("problems") if isinstance(quality, dict) else None
    return " · ".join(problems[:3]) if problems else "검증 기록 없음"
