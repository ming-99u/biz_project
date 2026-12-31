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

# ── 표시 본문(발췌) 답프 가드 (2026-12-05) ─────────────────────
# HWP·PDF 를 글자로 풀면 표·목차가 그대로 줄로 남는다. 상세의 '공고문 발췌'·`/download` 의
# '공고문에 적힌 내용'에 그런 답프가 나가면 읽을 수 없고 AI 인용에도 그대로 쓰인다.
# 공개 전에 걸러 내기 위해 화면이 실제로 보여 줄 첫 줄들을 같은 규칙으로 검사한다.
EXCERPT_CHECK_LINES = 12
EXCERPT_LINE_MAX = 800
# 대괄호가 두 겹이고 안에 또 대괄호가 있는 이름(`[[지방특화] …pdf]`)까지 — 끝이 확장자+대괄호인 줄만
_EXCERPT_FILE_HEAD = re.compile(r"^\[{1,2}[^\n]{0,100}\.(?:hwp|hwpx|pdf|docx?|xlsx?|pptx?)\]{1,2}$", re.I)
_EXCERPT_FILE_TAIL = re.compile(r"\.(?:hwp|hwpx|pdf|docx?|xlsx?|pptx?)\]{0,2}\s*$", re.I)
_TOC_DOTS = re.compile(r"[·ㆍ]{3,}")
_PAGE_MARK = re.compile(r"^\s*[-–—]?\s*\d{1,4}\s*[-–—]\s*$")

# ── PDF 글자 순서 뒤섞임 (2026-12-23) ─────────────────────────
# pypdf 가 칸·상자를 읽는 순서를 놓치면 숫자·괄호가 엉뚱한 자리로 간다. 그 줄을 발췌로 보여 주면
# 읽는 사람은 공고 전체를 의심하고 AI 는 깨진 문장을 그대로 인용한다.
#   128485: "년도 수출지원기반활용사업 참여기업 모집공고2027" · "산업통상부 소관 산업 패키지 바우처( ( ) )"
#   128484: "산업통상부 공고 제 호2026-756" · "산업통상부 소관 긴급대응바우처 차( 1 )" · "소 중견 기업이 자사의 …"
_SCRAMBLED_YEAR_TAIL = re.compile(r"[가-힣]\d{4}\s*$")                    # 해(2027)가 낱말 끝에 붙음
_SCRAMBLED_PARENS = re.compile(r"\(\s*\)|\(\s+\S{1,4}\s+\)|\(\s*\(")   # ( ) · ( 1 ) · ( ( ) )
_SCRAMBLED_HO = re.compile(r"제\s*호\s*\d")                              # 공고 제 호2026-757
# 2026-12-25: 128504 — 칸·불릿이 줄 통째로 뒤섞인 PDF 에서 나온 줄들
_SCRAMBLED_JESA = re.compile(r"제\s+조\s")                                  # 번호가 빠진 "제 조에 따른"
_SCRAMBLED_EMPTY_QUOTE = re.compile(r"[「『]\s*[」』]")                       # 빈 인용 「 」
_SCRAMBLED_GLUED_NUMBER = re.compile(r"[가-힣]\d+[「(]")                        # 숫자가 낱말 안에 낀 "중소기업2「"
_SCRAMBLED_TRAIL_BULLET = re.compile(r"[)\]]\s*[❍○]\s*$")                    # 문장 끝 불릿 "(KBIZ)❍"
_SCRAMBLED_YEAR_TOKEN = re.compile(r"[가-힣]\d{4}\s*[·ㆍ]\s*[A-Za-z]-?(?:\s|$)")  # "상담회2026 · K-"
_SCRAMBLED_MID_BULLET = re.compile(r"^\S.*❍")                              # ❍ 불릿이 줄 앞이 아닌 중간에
# 줄 첫 토막이 낱말 중간에서 잘린 한 글자 — "중 / 소 중견 기업이 …" 의 뒷줄
_SCRAMBLED_FIRST_OK = frozenset("이 그 각 매 본 위 동 제 현 구 신 총 약 단 즉 및 또 한 두 세".split())
_SCRAMBLED_FIRST = re.compile(r"^([가-힣])\s+\S")


def scrambled_line(line: object) -> bool:
    """PDF 에서 글자 순서가 뒤섞여 나온 줄인가 — 발췌로 보여 주지 않는다 (2026-12-23 · 2026-12-25)."""
    text = str(line or "").strip()
    if not text:
        return False
    if _SCRAMBLED_YEAR_TAIL.search(text):
        return True
    if _SCRAMBLED_PARENS.search(text):
        return True
    if _SCRAMBLED_HO.search(text):
        return True
    if _SCRAMBLED_JESA.search(text) or _SCRAMBLED_EMPTY_QUOTE.search(text):
        return True
    if _SCRAMBLED_GLUED_NUMBER.search(text) or _SCRAMBLED_TRAIL_BULLET.search(text):
        return True
    if _SCRAMBLED_YEAR_TOKEN.search(text) or _SCRAMBLED_MID_BULLET.match(text):
        return True
    first = _SCRAMBLED_FIRST.match(text)
    return bool(first and first.group(1) not in _SCRAMBLED_FIRST_OK)


# ── 목차 한 줄 (2026-12-25) ──────────────────────────────────
# 128470: hwp 목차가 `< 목 차 > 1. 사업개요 1-1. 사업목적 … 10. 문의처 [별첨1] …` 한 줄로 풀렸다.
# 점선(····)이 없으니 _TOC_DOTS 에는 걸리지 않고 발췌 둘째 줄에 그대로 나갔다.
_TOC_HEADING = re.compile(r"<\s*목\s*차\s*>|^\s*목\s*차\s*$")
_TOC_TITLE_ONLY = re.compile(r"^[<\[\(\s]*목\s*차[>\]\)\s]*$")
_TOC_NUMBERED = re.compile(r"\d{1,2}(?:-\d{1,2})?\.\s")
_TOC_ENTRY = re.compile(r"^\d{1,2}(?:-\d{1,2})?\.\s")


def toc_line(line: object) -> bool:
    """목차 줄인가 — `< 목 차 >` 표제나 번호 절이 4개 이상 한 줄에 붙은 목차 (2026-12-25, 128470)."""
    text = str(line or "").strip()
    if not text:
        return False
    if _TOC_HEADING.search(text):
        return True
    return len(_TOC_NUMBERED.findall(text)) >= 4


# 뒤섞임이 글 전체에 퍼진 PDF (2026-12-25 128504 — 105줄 중 38줄) — 걸러 낸 나머지 줄도 읽을 수 없다.
# 줄의 15% 이상(8줄 이상)이 뒤섞이면 발췌를 아예 보여 주지 않는다. web/lib/programs.ts looksScrambledDocument 와 같은 값.
SCRAMBLED_SHARE = 0.15
SCRAMBLED_MIN_LINES = 8


def scrambled_document(text: object) -> bool:
    lines = [line.strip() for line in str(text or "").splitlines() if line.strip()]
    if len(lines) < SCRAMBLED_MIN_LINES:
        return False
    scrambled = sum(1 for line in lines if scrambled_line(line))
    return scrambled >= SCRAMBLED_MIN_LINES and scrambled / len(lines) >= SCRAMBLED_SHARE


def display_lines(text: object, limit: int = EXCERPT_CHECK_LINES) -> list[str]:
    """화면(web/lib/programs.ts excerpt)이 보여 줄 앞줄 — 파일명 머리·짧은 조각·표 가로줄·뒤섞인 줄·목차는 뺀다."""
    if scrambled_document(text):
        return []
    out: list[str] = []
    skip_next = False
    for raw in str(text or "").splitlines():
        line = raw.strip()
        if not line or _EXCERPT_FILE_HEAD.match(line):
            continue
        if skip_next:
            # "목 차" 표제 바로 다음 줄은 목차 첫 항목이다
            skip_next = False
            if _TOC_ENTRY.match(line) or toc_line(line) or _TOC_DOTS.search(line) or len(line) <= 30:
                continue
        if len(line) < 20 or line.startswith("|"):
            continue
        if re.fullmatch(r"[|\s\-–—]+", line):
            continue
        if _TOC_TITLE_ONLY.match(line):
            skip_next = True
            continue
        if toc_line(line) or _TOC_DOTS.search(line):
            # 숫자 목차(2026-12-25)와 점선 목차(`사업개요1. ······· 1`) 모두 건너뛴다 — 2026-12-31 128589
            continue
        if scrambled_line(line):
            continue
        out.append(line)
        if len(out) >= limit:
            break
    return out


def excerpt_problems(text: object) -> list[str]:
    """발췌로 보여 줄 첫 줄들에 답프·목차·페이지 표식·파일명이 남았나."""
    lines = display_lines(text)
    if not lines:
        return []
    problems: list[str] = []
    if any(len(line) >= EXCERPT_LINE_MAX for line in lines):
        problems.append("공고문 발췌에 문단이 나뉘지 않은 답프가 있음(한 줄 800자 이상)")
    if any(_TOC_DOTS.search(line) for line in lines):
        problems.append("공고문 발췌에 목차 점선(····)이 남아 있음")
    if any(_PAGE_MARK.match(line) for line in lines):
        problems.append("공고문 발췌에 페이지 표식(- 1 -)이 남아 있음")
    if any(_EXCERPT_FILE_TAIL.search(line) for line in lines):
        problems.append("공고문 발췌 첫머리에 파일명이 남아 있음")
    # display_lines 가 뒤섞인 줄을 이미 뺐지만, 규칙이 놓친 줄이 있으면 공개하지 않고 돌려준다 (2026-12-23)
    if any(scrambled_line(line) for line in lines):
        problems.append("공고문 발췌에 글자 순서가 뒤섞인 줄(괄호·숫자)이 있음")
    return problems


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
    attachment_text: str | None = None,
    checked_at: dt.datetime | None = None,
) -> dict[str, Any]:
    """해설 하나를 공개 기준으로 본다 — 고치지 않고 판정만 돌려준다."""
    problems: list[str] = []
    filled = 0
    guide = guide if isinstance(guide, dict) else {}
    chars = int(attachment_chars if attachment_chars is not None else guide.get("attachment_chars") or 0)
    # 화면에 나갈 발췌(첫 줄들)에 공고문 표·목차 답프가 있으면 공개하지 않는다
    problems.extend(excerpt_problems(attachment_text))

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


# 목록 상한을 넘은 가이드를 '보류' 대신 '잘라서' 공개한다 (2026-12-06).
# 전에는 제외 11개·서류 13개처럼 상한을 살짝 넘기면 공고 자체가 rejected 돼
# 마감 당일 공고(128168 김제 수출사다리)가 사이트에서 사라졌다. 화면은 어차피 8·12개만
# 보여 주므로, 넘는 항목은 잘라 내고 공개하는 편이 사장님에게 낫다.
_LIST_PROBLEM = re.compile(r"^(targets|exclusions|documents|pitfalls) (?:가 \d+개|항목이 \d+자)")


def fit_lists(guide: dict[str, Any] | None, limits: dict[str, tuple[int, int]] | None = None) -> list[str]:
    """목록 칸을 상한(개수·글자수)까지 잘라 guide 를 고친다. 자른 내역을 돌려준다."""
    if not isinstance(guide, dict):
        return []
    limits = limits or LIST_LIMITS
    notes: list[str] = []
    for key, (max_n, each) in limits.items():
        value = guide.get(key)
        if not isinstance(value, list):
            continue
        trimmed: list[str] = []
        for item in value:
            text = _text(item)
            if not text:
                continue
            if len(text) > each:
                text = text[: each - 1].rstrip(" ,·-—") + "…"
            trimmed.append(text)
        if len(trimmed) > max_n:
            notes.append(f"{key} {len(trimmed)}개 → {max_n}개")
            trimmed = trimmed[:max_n]
        elif trimmed != value:
            notes.append(f"{key} 항목 {len(trimmed)}개 다듬음")
        guide[key] = trimmed
    return notes


def fit_row(row: dict[str, Any]) -> list[str]:
    """반영 직전 행의 해설 목록을 상한까지 자르고, 상한 때문에 붙은 문제를 지운다.

    에이전트가 손으로 쓴 refined 파일은 `build_guide` 를 거치지 않아 목록이 상한을 넘을 수 있다.
    그때 공고 전체를 버리지 않고 잘라서 공개한다. 다른 문제(헤드라인·첨부·마크업)는 그대로 둔다.
    """
    guide = row.get("guide")
    notes = fit_lists(guide)
    if not notes:
        return []
    for key in ("targets", "exclusions", "documents", "pitfalls"):
        if isinstance(guide.get(key), list):
            row[key] = guide[key]
    stamp = guide.get("quality")
    if isinstance(stamp, dict):
        problems = [item for item in stamp.get("problems") or [] if not _LIST_PROBLEM.match(str(item))]
        stamp["problems"] = problems
        stamp["ok"] = not problems
        stamp["trimmed"] = notes
    return notes


def publishable(guide: dict[str, Any] | None) -> bool:
    """이 해설을 공개해도 되는가. 검증 기록이 없으면 공개하지 않는다(먼저 검증한다)."""
    quality = (guide or {}).get("quality") if isinstance(guide, dict) else None
    return bool(isinstance(quality, dict) and quality.get("ok"))


def annotate(
    guide: dict[str, Any],
    *,
    attachment_chars: int | None = None,
    attachment_text: str | None = None,
    checked_at: dt.datetime | None = None,
) -> dict[str, Any]:
    """guide 에 quality 를 붙여 돌려준다(같은 dict 를 고친다).

    checked_at 을 넘기면 검사 시각도 그 값으로 찍힌다 — 같은 원문·같은 시각으로 만든 해설이
    두 번 만들 때 달라지지 않게(tests/test_cli.py 가 이 값을 고정해 비교한다).
    """
    # 상한을 넘는 목록은 검사 전에 상한까지 자른다 — 넘었다고 공고를 통째로 버리지 않는다
    fit_lists(guide)
    guide["quality"] = check(guide, attachment_chars=attachment_chars, attachment_text=attachment_text, checked_at=checked_at)
    return guide


def pending_reason(guide: dict[str, Any] | None) -> str:
    """공개하지 않을 때 사람에게 보여 줄 한 줄 — 대기열·로그·보고에 그대로 쓴다."""
    quality = (guide or {}).get("quality") if isinstance(guide, dict) else None
    problems = (quality or {}).get("problems") if isinstance(quality, dict) else None
    return " · ".join(problems[:3]) if problems else "검증 기록 없음"
