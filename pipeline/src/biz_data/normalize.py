"""1차 가공 — HTML 정리, 기간 파싱, 지역 추론, 모집 상태."""

from __future__ import annotations

import datetime as dt
import html
import re
import urllib.parse
from typing import Iterable

SIDO = ["서울", "부산", "대구", "인천", "광주", "대전", "울산", "세종", "경기", "강원", "충북", "충남", "전북", "경북", "경남", "제주"]
# 기업마당은 광주·전남을 "전남광주" 한 태그로 준다
SIDO_ALIASES = {"전남광주": "광주·전남", "전남": "광주·전남", "광주": "광주·전남"}

_WS = re.compile(r"[\s\u00a0]+")
_TAGS = re.compile(r"<[^>]+>")
_DATE = re.compile(r"(\d{4})[-./](\d{1,2})[-./](\d{1,2})")


def clean(value: object) -> str:
    """None·줄바꿈·중복 공백 정리."""
    if value is None:
        return ""
    return _WS.sub(" ", str(value)).strip()


def html_to_text(value: object, *, limit: int | None = None) -> str:
    """사업개요(bsnsSumryCn)의 HTML 을 평문으로. 문단 경계는 줄바꿈으로 남긴다."""
    if value is None:
        return ""
    text = str(value)
    text = re.sub(r"(?i)<br\s*/?>", "\n", text)
    text = re.sub(r"(?i)</p\s*>", "\n", text)
    text = re.sub(r"(?i)</(li|tr|div|h[1-6])\s*>", "\n", text)
    text = _TAGS.sub("", text)
    text = html.unescape(text).replace("\u00a0", " ")
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.splitlines()]
    out = "\n".join(line for line in lines if line)
    out = re.sub(r"\n{3,}", "\n\n", out).strip()
    if limit and len(out) > limit:
        out = out[: limit - 1].rstrip() + "…"
    return out


# ── 공고문 말투·특수기호 다듬기 ─────────────────────────────
# 기업마당 사업개요(bsnsSumryCn)·신청방법(reqstMthPapersCn)은 공고문을 그대로 옮긴 글이라
# `☞ 국내 중소ㆍ중견 기업`, `※ 사업별 지원대상 상이 공고문 참조`, `ㅇ 홈플러스 피해 …` 처럼
# 원문 기호와 상투적인 공고 문구가 남는다. 화면·DB·llms.txt 에 그대로 나가면 사장님이 읽기 어렵고,
# AI 검색이 인용할 첫 두 줄도 "누가·얼마를·언제까지"로 읽히지 않는다(2026-12-02).
#
# 규칙은 두 가지다.
#   1. 줄머리 기호(☞ ※ ㅇ ○ □ ▶ -, ①, 1.)를 떼고 가운뎃점 표기(ㆍㆍ)를 `·` 로 맞춘다
#   2. 정보가 없는 상투 문구("다음과 같이 공고합니다", "자세한 사항은 공고문 참조" …)만 지운다
#      — 문장 자체를 요약하거나 새로 쓰지 않는다(원문에 없는 말을 만들지 않는다).
_LEAD_MARK = re.compile(r"^(?:[☞※ㅇ○◦•∙·▶▷❏◇◆□■◈◎●★☆*\-–—]|[oO](?=\s)|\d{1,2}[.)](?=\s?)|[①-⑳]|[가-하][.)](?=\s))\s*")
_DOT_VARIANTS = re.compile(r"[ㆍㆍ・‧∙]")
_INLINE_NOTE = re.compile(r"\s*※\s*")
# 줄 전체가 상투 문구뿐이면 지운다. 숫자·기간·대상이 들어간 줄은 남긴다.
_BOILERPLATE_LINES = (
    re.compile(r"^(?:다음과\s*같이|붙임과\s*같이|아래와\s*같이)\s*(?:.{0,12}\s*)?(?:공고|안내|모집|알림|통지)\s*(?:합니다|드립니다|하였습니다)\.?$"),
    re.compile(r"^(?:자세한|세부|기타)\s*(?:사항|내용|지원대상|지원내용|지원기간|지원조건|신청방법|일정)\s*(?:은|는|이|가)?\s*.*(?:공고문|공고|안내문)\s*(?:참조|확인|참고).*$"),
    re.compile(r"(?:사업별|세부사업별|개별사업별)\s*(?:지원대상|지원내용|내용)\s*(?:이|가)?\s*(?:상이|다름|다를\s*수\s*있음).*$"),
    re.compile(r"^공고문\s*(?:참조|확인|참고)\.?$"),
    re.compile(r"^(?:위|상기)\s*(?:와|과)\s*같[음다]\.?$"),
    re.compile(r"^해당\s*(?:사항)?\s*없[음슴]\.?$"),
    re.compile(r"^[-–—~·.…, ]*$"),
)
# 문장 끝의 '다음과 같이 …합니다' 는 남은 문장에 붙여 자연스럽게 줄인다(문장을 끊지 않는다).
_BOILERPLATE_TAIL = re.compile(
    r"\s*다음과\s*같이\s*(?:사전\s*)?(?:변경\s*)?(공고|안내|모집|알림|통지)\s*(?:합니다|드립니다|하였습니다)"
)


# 기업마당 API 원문 오타 — 그대로 두면 상세 신청 방법·FAQ 에 나간다(2026-12-24 128493: `apply_method`
# "온라인 접수(중소기업기수개발사업 종합관리시스템)" — 실제 중소기업기술개발사업).
_KNOWN_SOURCE_TYPOS = (
    (re.compile(r"중소기업\s*기수\s*개발\s*사업"), "중소기업기술개발사업"),
)


def fix_source_typos(value: str) -> str:
    """원문 API 의 알려진 오타만 고친다 — 없는 말을 만들지 않고 정확한 고유명사로 바꾼다."""
    out = value
    for pattern, replacement in _KNOWN_SOURCE_TYPOS:
        out = pattern.sub(replacement, out)
    return out


def tidy_notice(value: object) -> str:
    """공고문 요약에서 원문 기호와 상투 문구를 걷어 낸다 — 줄바꿈은 그대로 둔다.

    반환값이 빈 문자열이 되는 경우(전부 상투 문구)에는 기호만 뗀 원문을 돌려준다 —
    요약 칸이 비어 화면에서 사라지는 것보다 낫다.
    """
    text = fix_source_typos(str(value or ""))
    if not text.strip():
        return ""
    text = _DOT_VARIANTS.sub("·", text.replace("\u00a0", " "))

    cleaned: list[str] = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        line = _LEAD_MARK.sub("", line)
        line = _INLINE_NOTE.sub(" ", line)
        line = re.sub(r"[ \t]{2,}", " ", line).strip()
        line = _BOILERPLATE_TAIL.sub(lambda m: f" {m.group(1)}합니다", line).strip()
        line = collapse_repeats(line)
        if not line or any(pattern.match(line) for pattern in _BOILERPLATE_LINES):
            continue
        if cleaned and cleaned[-1] == line:
            continue
        # 기호만 지우면 남는 '을/를' 조각("…을")은 버린다
        if len(line) < 4 or re.fullmatch(r"[가-힣]{0,3}\s*(?:을|를|에|은|는|이|가)", line):
            continue
        cleaned.append(line)

    if cleaned:
        return "\n".join(cleaned)
    # 전부 상투 문구였던 글 — 기호만 떼고 원문을 남긴다
    fallback = [
        _LEAD_MARK.sub("", _DOT_VARIANTS.sub("·", line).strip())
        for line in text.splitlines()
        if _LEAD_MARK.sub("", line).strip()
    ]
    return "\n".join(line for line in fallback if line).strip()


# ── 해설 리스트(제외 대상·서류·대상) 정리 ──────────────────────
# HWP·PDF 표를 글자로 풀면 머리 기호(`ž ㅇ ○ ◦ ❍ □ ￭ ‣`)가 붙은 조각이나 한 항목에 여러 조건이
# `ž` 로 이어진 덩어리가 서류·제외 줄로 들어온다(2026-12-05). 여기서 나누고 다듬는다.
_LIST_MARK = re.compile(r"^(?:ž|ㅇ|○|◦|❍|□|￭|‣|·|∙|•|▶|▷|❏|◇|◆|■|◈|◎|●|※|☞|➊|➋|➌|[①-⑳]|[가-하][.)]|\d{1,2}\)|[-–—*▪▸▹])[\s:：]*")
_LIST_NUMBER = re.compile(r"^\d{1,2}[.)]\s*")
# `1 공고문 …` 처럼 점 없이 붙은 번호 — 단위 낱말(개월·년·부·명 …)이 따라오면 숫자이므로 두 손 뺀다
_LEAD_ORDINAL = re.compile(r"^\d{1,2}\s+(?![개년월일부명인회차원%])(?=[가-힣(（\[])")
# HWP 글꼴이 남긴 다른 문자권 숫자 — `1. ૦ 사업자등록증` (구자라트 ૦)
_OTHER_DIGIT = re.compile(r"^[૦౦০੦]\s*[.)]?\s*")
# 바로 이어서 같은 말이 되풀이된 덩어리 — `공고공고공고`, `참여기업 모집 공고(3차)참여기업 …` (2026-12-07)
_REPEATED_PHRASE = re.compile(r"(.{2,40}?)\1{1,}")
_HANGUL = re.compile(r"[가-힣]")
# 띄어쓰기 없이 붙은 긴 한글 — 표 열이 붙어 버린 조각(`민간에이전트를통해참가할경우`)
_STUCK_HANGUL = re.compile(r"[가-힣]{14,}")
LIST_ITEM_MAX = 160


def collapse_repeats(text: str) -> str:
    """바로 이어서 되풀이된 같은 말을 한 번만 남긴다 — `공고공고공고` → `공고`.

    HWP 표를 글자로 풀면 같은 줄이 여러 번 이어 붙는다(2026-12-07 라이브: 지원 대상·서류 칸).
    원문에 없는 말을 만들지 않는다 — 지우기만 한다.
    """
    for _ in range(3):
        # 한글이 든 덩어리만 줄인다 — 숫자·기호만 되풀이된 것은 값이다(`1,000,000원`·`02-000-0000`·`2026.11.11` 을
        # `1,000원`·`02-00`·`2026.11` 로 깎아 금액·연락처·날짜가 틀어졌다, 2026-12-10)
        trimmed = _REPEATED_PHRASE.sub(lambda m: m.group(1) if _HANGUL.search(m.group(1)) else m.group(0), text)
        if trimmed == text:
            break
        text = trimmed
    return text


def tidy_list_item(value: object, *, limit: int = LIST_ITEM_MAX) -> str:
    """리스트 한 항목 정리 — 머리 기호·원문 번호·끝 목차 점선을 떼고 글꼴 깨짐을 걷어 낸다."""
    text = str(value or "").replace("\u00a0", " ")
    text = _DOT_VARIANTS.sub("·", text)
    text = _INLINE_NOTE.sub(" ", text)
    text = re.sub(r"[ \t]{2,}", " ", text).strip()
    # 머리 기호와 번호를 번갈아 떼어 낸다 — `1. 1 공고문`, `ž 1) 사업자등록증` 처럼 두 번 붙은 번호(2026-12-06)
    for _ in range(4):
        trimmed = _LIST_MARK.sub("", text)
        trimmed = _LIST_NUMBER.sub("", trimmed)
        trimmed = _LEAD_ORDINAL.sub("", trimmed)
        trimmed = _OTHER_DIGIT.sub("", trimmed).strip()
        if trimmed == text:
            break
        text = trimmed
    text = re.sub(r"[\s]*(?:[…\.]{2,}|[·ㆍ]{3,})\s*$", "", text).strip()
    text = collapse_repeats(text)
    if len(text) > limit:
        text = text[: limit - 1].rstrip() + "…"
    return text


def usable_list_item(text: str, *, min_chars: int = 2) -> bool:
    """화면에 보여 줄 만한 항목인가 — 너무 짧거나 길고, 붙여쓴 덩어리는 뺀다."""
    stripped = text.strip()
    if len(stripped) < min_chars or len(stripped) > LIST_ITEM_MAX:
        return False
    return not _STUCK_HANGUL.search(stripped)


def tidy_list(values: object, *, limit: int = LIST_ITEM_MAX, max_items: int = 0) -> list[str]:
    """리스트 전체 정리 — `ž` 로 이어진 항목은 나누고, 중복·쓸모없는 조각은 버린다.

    원문 서류 번호(1·2·3·5 처럼 건너뛰기도 한다)는 떼어 낸다 — 화면(web/lib/text.ts)이 1부터 다시 매긴다.
    """
    if not isinstance(values, (list, tuple)):
        return []
    out: list[str] = []
    for value in values:
        for piece in str(value or "").split("ž"):
            text = tidy_list_item(piece, limit=limit)
            if not usable_list_item(text):
                continue
            if text in out:
                continue
            out.append(text)
    return out[:max_items] if max_items else out


def ymd(value: object) -> str | None:
    """'2026-11-25' / '2026.11.25' / '2026/11/25 10:00' → '2026-11-25'."""
    if not value:
        return None
    match = _DATE.search(str(value))
    if not match:
        return None
    year, month, day = (int(part) for part in match.groups())
    try:
        return dt.date(year, month, day).isoformat()
    except ValueError:
        return None


def parse_period(value: object) -> tuple[str | None, str | None]:
    """'2026-11-25 ~ 2026-12-07' → ('2026-11-25', '2026-12-07').

    한쪽만 있는 표기('~ 2026-12-07', '2026-11-25 ~')도 받는다.
    '상시', '예산 소진 시'처럼 날짜가 없으면 (None, None).
    """
    text = clean(value)
    if not text:
        return None, None
    dates = [ymd(m.group(0)) for m in _DATE.finditer(text)]
    dates = [d for d in dates if d]
    if not dates:
        return None, None
    if len(dates) == 1:
        return (None, dates[0]) if text.strip().startswith("~") else (dates[0], None)
    return dates[0], dates[1]


# 모집(신청) 기간으로 볼 수 있는 최대 길이 — 1년을 넘는 '신청기간'은 원문 칸이 다른 기간(사업기간)을
# 잘못 적은 경우가 많다. 2026-12-09 라이브: 화성시 안전-Up(127492)의 기업마당 신청기간이
# `2026.10.26 ~ 2027.11.30`(400일)으로 와서, 실제로는 끝난 공고가 '접수중'으로 보였다.
MAX_RECRUIT_DAYS = 366


def implausible_period(start: str | None, end: str | None) -> bool:
    """모집 기간으로 보기 어려운 값인가 — 끝이 시작보다 앞서거나, 1년을 넘게 벌어진 경우."""
    if not start or not end:
        return False
    try:
        first, last = dt.date.fromisoformat(start), dt.date.fromisoformat(end)
    except ValueError:
        return True
    return last < first or (last - first).days > MAX_RECRUIT_DAYS


def parse_recruit_period(value: object) -> tuple[str | None, str | None]:
    """원문의 '신청기간' 칸 → (시작, 끝). 모집 기간으로 볼 수 없는 값은 (None, None).

    parse_period 와 달리 1년을 넘는 기간은 버린다 — 그대로 두면 이미 끝난 공고가 '접수중'으로 나간다.
    """
    start, end = parse_period(value)
    return (None, None) if implausible_period(start, end) else (start, end)


# 공고문(첨부)에서 신청기간을 찾는 자리 — `ㅇ 신청기간 : 2026. 11. 24.(화) ~ 12. 8.(화) 18:00`
_NOTICE_PERIOD_LABEL = re.compile(r"(?:신청|접수|모집)\s*(?:기간|기한)")
_DATE_OR_SHORT = re.compile(
    r"(\d{4})\s*[./]\s*(\d{1,2})\s*[./]\s*(\d{1,2})|(?<!\d)(\d{1,2})\s*[./]\s*(\d{1,2})\s*\.?(?!\d)"
)
# 두 자리 연도 표기 — `’27.`·`'25.`·`‘26.` (공고문 PDF 가 흔히 쓴다)
_SHORT_YEAR = re.compile(r"(?<![0-9])[’'‘`]\s*(\d{2})\s*(?=[./])")


def _dates_after_label(body: str) -> list[str]:
    """'2026. 11. 24.(화) ~ 12. 8.(화) 18:00' → ['2026-11-24', '2026-12-08'].

    연도가 없는 표기(`12. 8.`)는 앞서 나온 연도를 잇는다 — 앞 날짜보다 달이 작아지면 다음 해로 본다.
    2027-01-02 128631: 공고문이 두 자리 연도(`’27. 1. 6. ~ 1. 20.`)를 쓴다. `27. 1.` 을 27월로 읽어
    버린 뒤 다음 `1. 20.` 에서 "달이 작아졌다"며 해를 넘겨 `2028-01-20` 이 됐다 — 두 자리 연도는
    2000년대로 펼쳐 읽는다.
    """
    # `’27.`·`'27.`·`‘27.` — 연도 앞에 붙는 따옴표 표기만 두 자리 연도로 본다
    expanded = _SHORT_YEAR.sub(
        lambda m: f"{(2000 if int(m.group(1)) < 50 else 1900) + int(m.group(1))}",
        body,
    )
    out: list[str] = []
    year: int | None = None
    month = 0
    for match in _DATE_OR_SHORT.finditer(expanded):
        if match.group(1):  # 연도가 있는 날짜
            y, m, d = int(match.group(1)), int(match.group(2)), int(match.group(3))
        else:  # 연도 없는 날짜 — 앞 날짜의 연도를 잇는다
            d = int(match.group(5))
            m = int(match.group(4))
            y = year if year is not None else dt.date.today().year
            if year is not None and m < month:
                y += 1
        try:
            out.append(dt.date(y, m, d).isoformat())
        except ValueError:
            # 없는 달·날(27. 1. 처럼 두 자리 연도를 달로 읽은 것)은 연도·달 상태를 건드리지 않는다
            continue
        year, month = y, m
    return out


def period_from_notice(text: str | None, *, max_chars: int = 160) -> tuple[str | None, str | None] | None:
    """공고문 본문에서 '신청기간' 줄을 찾아 (시작, 끝)을 읽는다 — 못 찾으면 None.

    원문 API 의 신청기간 칸이 비었거나 1년을 넘는 엉뚱한 값일 때만 쓴다(bizinfo 쪽에서 판단).
    기간이 아니라 표 조각을 주워 오지 않도록, 라벨 바로 뒤 `max_chars` 안의 날짜만 본다.
    """
    for line in str(text or "").splitlines():
        label = _NOTICE_PERIOD_LABEL.search(line)
        if not label:
            continue
        dates = _dates_after_label(line[label.end() : label.end() + max_chars])
        if len(dates) >= 2 and not implausible_period(dates[0], dates[1]):
            return dates[0], dates[1]
        if len(dates) == 1:
            return None, dates[0]
    return None


def recruit_status(start: str | None, end: str | None, today: dt.date | None = None) -> str:
    """open(접수중) · upcoming(접수 예정) · soon(7일 안 마감) · closed(마감) · unknown(기간 불명).

    시작일이 오늘보다 뒤면 **`upcoming`** 이다 (2026-12-17).

    예전에는 시작 전이면 7일 안이면 `soon`, 그보다 멀면 `unknown` 으로 적었다. 그래서
    `128332`(2027-01-04 시작)가 "기간 불명"이 되어, 스냅샷을 줄일 때 덜어 내는 순서
    (`ai_refine._TRIM_GROUP`)에서 마감 다음 차례인 무리로 밀렸고 **해설이 통째로 지워졌다**.
    화면(`web/lib/program-filter.ts`)도 시작일을 보지 않아 같은 공고를 "접수중"으로 그렸다.
    시작 전은 상태를 모르는 것이 아니라 **아직 열리지 않은 것**이므로 그대로 적어 둔다.

    (7일 안에 시작하는 공고를 예전에 `soon` 으로 적은 것은 `마감임박`과 뜻이 겹쳐 오해를 낳았다 —
    이제 `soon` 은 마감이 7일 안인 공고에만 쓴다.)
    """
    today = today or dt.date.today()
    if start and today < dt.date.fromisoformat(start):
        return "upcoming"
    if end:
        end_date = dt.date.fromisoformat(end)
        if today > end_date:
            return "closed"
        return "soon" if (end_date - today).days <= 7 else "open"
    # 시작은 지났고 끝이 없으면 상시 접수로 본다
    return "open" if start else "unknown"


def split_hashtags(value: object) -> list[str]:
    if not value:
        return []
    raw = str(value).replace("#", " ")
    return [tag.strip() for tag in re.split(r"[,\n]", raw) if tag.strip()]


# 키워드는 8개까지만 — 기업마당 원문은 전국 공고에 지역 17개를 다 붙이고 낱말까지 더해 35개가 된다.
# 카드 아래 키워드로는 정보가 아니라 소음이라(2026-12-10 `128274` 등) 지역 태그는 따로 다룬다.
HASHTAG_LIMIT = 8


def tidy_hashtags(tags: Iterable[str], region: str = "") -> list[str]:
    """공개 키워드 — 지역 태그를 정리하고 중복을 빼 8개로 줄인다 (2026-12-10).

    * 전국 공고이거나 시도 태그가 8곳 이상이면 지역 태그는 모두 버린다(지역은 `region` 칸이 말한다).
    * 한 지역 공고면 그 지역 태그는 남긴다 — 목록에서 지역으로 찾을 때 도움이 된다.
    * 같은 낱말(공백·대소문자 무시)은 한 번만, 순서는 원문 그대로.
    """
    region_tags = [tag for tag in tags if sido_of(tag)]
    distinct = {sido_of(tag) for tag in region_tags}
    drop_regions = region == "전국" or len(distinct) >= 8
    out: list[str] = []
    seen: set[str] = set()
    seen_regions: set[str] = set()
    for tag in tags:
        clean_tag = clean(tag)
        if not clean_tag:
            continue
        tag_region = sido_of(clean_tag)
        if drop_regions and tag_region:
            continue
        if tag_region:
            # `강원`·`강원특별자치도` 처럼 같은 지역을 두 번 붙이지 않는다
            if tag_region in seen_regions:
                continue
            seen_regions.add(tag_region)
        key = clean_tag.replace(" ", "").lower()
        if key in seen:
            continue
        seen.add(key)
        out.append(clean_tag)
        if len(out) >= HASHTAG_LIMIT:
            break
    return out


# ── 지역: 제목·소관기관이 해시태그보다 정확하다 ───────────────────
# 기업마당 원문은 지역 태그(hashtags)가 실제 대상 지역과 어긋나는 일이 있다(2026-12-09 라이브).
#   127153 [경북] 김천시 공고 — 태그 #전북 · 소관기관 "전북특별자치도"(원문 등록 실수)
#   128041 전북형 스마트 제조AI — 도내 사업장 대상인데 태그에 8개 시도가 섞여 '전국'으로 판정
# 제목의 `[경북]` 같은 시도 표시와 소관 광역자치단체 이름을 먼저 본다.
SIDO_FULL = {
    "서울특별시": "서울",
    "부산광역시": "부산",
    "대구광역시": "대구",
    "인천광역시": "인천",
    "광주광역시": "광주",
    "대전광역시": "대전",
    "울산광역시": "울산",
    "세종특별자치시": "세종",
    "경기도": "경기",
    "강원특별자치도": "강원",
    "강원도": "강원",
    "충청북도": "충북",
    "충청남도": "충남",
    "전북특별자치도": "전북",
    "전라북도": "전북",
    "전라남도": "전남",
    "경상북도": "경북",
    "경상남도": "경남",
    "제주특별자치도": "제주",
    "제주도": "제주",
}
# 제목 앞머리의 `[경북]`·`(전남)`·`【서울】` — 기업마당이 지역을 붙이는 가장 흔한 자리
_TITLE_BRACKET = re.compile(r"^\s*[\[\(（【]\s*([^\]\)）】]{1,16}?)\s*[\]\)）】]")


def sido_of(value: object) -> str | None:
    """글 속 시도 표기 → 짧은 지역 이름. '전북특별자치도'·'전북'·'전북형' → '전북'."""
    text = clean(value)
    if not text:
        return None
    if "전국" in text:
        return "전국"
    for full, short in sorted(SIDO_FULL.items(), key=lambda pair: len(pair[0]), reverse=True):
        if full in text:
            return short
    for name in sorted(SIDO, key=len, reverse=True):
        if re.search(rf"(?:^|[^가-힣]){name}", text) or f"{name}형" in text or f"{name}시" in text or f"{name}도" in text:
            return SIDO_ALIASES.get(name, name)
    if "전남광주" in text:
        return "광주·전남"
    sigungu = sigungu_of(text)
    if sigungu:
        return sigungu
    return None


# ── 시군구 → 시도 (2027-01-02) ──────────────────────────────────────────
# 기업마당 공고는 제목·소관기관에 시군구만 적고 광역 시도를 빠뜨리는 일이 있다.
#   128627 `2027년 고흥군 단체관광객 유치 인센티브 …` · 소관 `전남광주통합특별시` → 해시태그에 시도가 없어 `전국`
#   128628 `2027년 진도군 …` (같은 날)
# 이름이 겹쳐 광역시를 가릴 수 없는 구(중구·서구·남구·북구·동구 …)·동명 시/군(고성군·광주시)은 넣지 않는다 —
# 모르면 지금처럼 해시태그로 판단한다. 전남·광주는 기업마당이 한 지역(`전남광주`)으로 묶어 `광주·전남` 으로 적는다.
_SIGUNGU_RAW: dict[str, str] = {
    # 서울·부산·대구·인천·광주·대전·울산의 `중구·서구·동구·남구·북구·강서구` 처럼 여러 광역시에 겹치는 이름은
    # 넣지 않는다 — 어느 시인지 알 수 없으면 지금처럼 해시태그로 판단한다.
    "서울": "종로구 강남구 강동구 강북구 관악구 광진구 구로구 금천구 노원구 도봉구 동대문구 마포구 서대문구 서초구 성동구 성북구 송파구 양천구 영등포구 용산구 은평구 중랑구".split(),
    "부산": "금정구 기장군 동래구 부산진구 사상구 사하구 수영구 연제구 영도구 해운대구".split(),
    "대구": "달서구 달성군 수성구 군위군".split(),
    "인천": "계양구 남동구 미추홀구 부평구 연수구 강화군 옹진군".split(),
    "광주": "광산구".split(),
    "대전": "대덕구 유성구".split(),
    "울산": "울주군".split(),
    "경기": (
        "고양시 과천시 광명시 구리시 군포시 김포시 남양주시 동두천시 부천시 성남시 수원시 시흥시 안산시 안성시 안양시 양주시 "
        "여주시 오산시 용인시 의왕시 의정부시 이천시 파주시 평택시 포천시 하남시 화성시 가평군 양평군 연천군"
    ).split(),
    "강원": "강릉시 동해시 삼척시 속초시 원주시 춘천시 태백시 철원군 홍천군 횡성군 영월군 평창군 정선군 인제군 화천군 양구군 양양군".split(),
    "충북": "제천시 청주시 충주시 괴산군 단양군 보은군 영동군 옥천군 음성군 증평군 진천군".split(),
    "충남": "계룡시 공주시 논산시 당진시 보령시 서산시 아산시 천안시 금산군 부여군 서천군 예산군 청양군 홍성군 태안군".split(),
    "전북": "군산시 김제시 남원시 익산시 전주시 정읍시 고창군 무주군 부안군 순창군 완주군 임실군 장수군 진안군".split(),
    "전남": (
        "광양시 나주시 목포시 순천시 여수시 강진군 고흥군 곡성군 구례군 담양군 무안군 보성군 신안군 영광군 영암군 "
        "완도군 장성군 장흥군 진도군 함평군 해남군 화순군"
    ).split(),
    "경북": (
        "경산시 경주시 구미시 김천시 문경시 상주시 안동시 영주시 영천시 포항시 고령군 봉화군 성주군 영덕군 영양군 "
        "예천군 울릉군 울진군 의성군 청도군 청송군 칠곡군"
    ).split(),
    "경남": (
        "거제시 김해시 밀양시 사천시 양산시 진주시 창원시 통영시 남해군 산청군 의령군 창녕군 하동군 함안군 함양군 "
        "합천군 거창군"
    ).split(),
    "제주": "서귀포시 제주시".split(),
}
_SIGUNGU_TO_SIDO: dict[str, str] = {
    name: SIDO_ALIASES.get(province, province) for province, names in _SIGUNGU_RAW.items() for name in names
}


def sigungu_of(value: object) -> str | None:
    """글 속 시군구 이름 → 시도. '고흥군' → '광주·전남', '아산시' → '충남'. 모르면 None."""
    text = clean(value)
    if not text:
        return None
    for full, short in sorted(SIDO_FULL.items(), key=lambda pair: len(pair[0]), reverse=True):
        if full in text:
            return short
    for name in sorted(_SIGUNGU_TO_SIDO, key=len, reverse=True):
        if re.search(rf"(?:^|[^가-힣]){re.escape(name)}(?![가-힣])", text):
            return _SIGUNGU_TO_SIDO[name]
    return None


# 제목의 시도 여러 개를 가르는 기호 — `[서울ㆍ경기ㆍ인천]` 처럼 전각 점·쉼표·공백을 쓴다
_SIDO_TOKEN_SPLIT = re.compile(r"[ㆍ·・,，/|]+|\s+및\s+|\s+")


def _sidos_in(value: object) -> list[str]:
    """글 속에 적힌 시도를 등장 순서대로 모은다 — `서울ㆍ경기ㆍ인천` → ['서울', '경기', '인천']."""
    text = clean(value)
    if not text:
        return []
    if "전국" in text:
        return ["전국"]
    found: list[str] = []
    for token in _SIDO_TOKEN_SPLIT.split(text):
        token = token.strip()
        if not token:
            continue
        short = sido_of(token)
        if short and short not in found:
            found.append(short)
    return found


def region_from_title(title: object) -> str | None:
    """제목만 보고 아는 지역 — 앞머리 `[경북]`, 또는 제목 속 '전북형'·'서울시' 같은 표기.

    2026-12-29 128562: `[서울ㆍ경기ㆍ인천] 2027년 맞춤형 매력 일자리사업 …` — 대괄호 안 시도가 여럿이면
    첫 시도만이 아니라 `서울·경기·인천` 으로 모두 남긴다(목록 필터가 region.includes 로 찾는다).
    """
    text = clean(title)
    if not text:
        return None
    bracket = _TITLE_BRACKET.match(text)
    if bracket:
        inside = _sidos_in(bracket.group(1))
        if inside:
            return "·".join(inside)
    outside = _sidos_in(text)
    if outside:
        return "·".join(outside)
    # 2027-01-02: 시도 표기 없이 시군구만 적은 제목(`2027년 고흥군 …`·`2027년 진도군 …`) → 시군구표로 시도 찾기
    return sigungu_of(text)


def region_from_provider(provider: object) -> str | None:
    """소관기관 이름이 광역자치단체면 그 지역 — '전북특별자치도', '경기도', '서울특별시'.

    부처·공단(중소벤처기업부·소상공인시장진흥공단)은 None — 전국 공고일 수 있다.
    2027-01-02: `전남광주통합특별시`(전남·광주 통합 명칭) → `광주·전남`, 시군구청(`고흥군` …) → 그 시도.
    """
    text = clean(provider)
    if not text:
        return None
    for full, short in sorted(SIDO_FULL.items(), key=lambda pair: len(pair[0]), reverse=True):
        if text == full or text.startswith(full):
            return short
    if "전남광주" in text or "전남·광주" in text or "광주·전남" in text:
        return "광주·전남"
    return sigungu_of(text)


def region_for_notice(title: object, provider: object, tags: Iterable[str]) -> str:
    """공고 하나의 지역 — 제목 표시 → 소관 광역자치단체 → 해시태그 순으로 본다.

    해시태그만 보면 원문 등록 실수(#전북 for 김천시)나 여러 시도 태그에 휘둘린다(2026-12-09).
    """
    from_title = region_from_title(title)
    if from_title:
        return from_title
    from_provider = region_from_provider(provider)
    if from_provider:
        return from_provider
    return region_from_hashtags(tags)


def region_from_hashtags(tags: Iterable[str]) -> str:
    """해시태그의 시도 이름으로 지역을 추론한다.

    시도가 8곳 이상이면 전국, 하나도 없으면 전국(기업마당은 지역 태그가 없으면 전국 공고다).
    """
    found: list[str] = []
    for tag in tags:
        for name in SIDO:
            if name in tag:
                label = SIDO_ALIASES.get(name, name)
                if label not in found:
                    found.append(label)
    if len(found) >= 8 or not found:
        return "전국"
    order = {name: i for i, name in enumerate(SIDO + list(SIDO_ALIASES.values()))}
    found.sort(key=lambda n: order.get(n, 99))
    return "·".join(found)


def views(value: object) -> int:
    try:
        return max(0, int(str(value).strip()))
    except (TypeError, ValueError):
        return 0


# ── 서식(첨부) 목록 ───────────────────────────────────────
# 상세·서식 다운로드 안내(`/programs/{id}/download?i=N`)가 쓰는 `guide.forms` 를 만든다.
# 웹 `lib/forms.ts` 와 같은 규칙 — 주소가 없거나 https 가 아닌 항목, 자리표시 이름은 버린다.
FORMS_MAX = 8  # 한 공고에 보여 줄 서식 수 (웹 lib/forms.ts MAX_FORM_INDEX + 1 과 같다)
FORM_NAME_CHARS = 100
_FORM_URL = re.compile(r"https?://[^\s<>\"']+")
_FORM_EXT = re.compile(
    r"\.(?:hwp|hwpx|hml|pdf|docx?|xlsx?|pptx?|zip|alz|7z|rar|txt|csv|jpe?g|png|gif|bmp|tiff?)$",
    re.I,
)
_FORM_NOISE = re.compile(r"[\s.,·、…\-_~'\"“”‘’()\[\]{}<>|/\\]+")

# 원문이 실제 파일 대신 주는 자리표시 이름. 기업마당·정부 사이트는 첨부가 없어도
# `첨부파일없음.hwp` 같은 줄을 보내고, 그게 그대로 다운로드 버튼이 되면 눌러도 빈 파일을 받는다.
FORM_PLACEHOLDER_NAMES = frozenset(
    {
        "첨부파일없음",
        "첨부파일없습니다",
        "첨부파일이없습니다",
        "첨부파일없슴",
        "첨부파일미첨부",
        "첨부없음",
        "첨부없습니다",
        "첨부없슴",
        "첨부파일",
        "파일없음",
        "서식없음",
        "서식없습니다",
        "별첨없음",
        "미첨부",
        "무첨부",
        "해당없음",
        "해당사항없음",
        "해당사항없슴",
        "없음",
        "na",
        "none",
        "null",
        "placeholder",
    }
)


def is_form_url(url: object) -> bool:
    """다운로드 링크로 내보낼 수 있는 주소 — https 만. 자격증명·IP·로컬 주소는 받지 않는다."""
    try:
        parts = urllib.parse.urlsplit(str(url or "").strip())
    except ValueError:
        return False
    if parts.scheme != "https" or not parts.hostname or parts.username or parts.password:
        return False
    host = parts.hostname.lower()
    if "." not in host or host == "localhost" or re.fullmatch(r"[0-9.]+", host):
        return False
    return True


def _form_name_from_url(url: str) -> str:
    path = urllib.parse.urlsplit(url).path
    name = urllib.parse.unquote(path.rsplit("/", 1)[-1] or "")
    return name if "." in name else ""


def form_name_key(name: object) -> str:
    """서식명 비교용 키 — 확장자·공백·문장부호를 떼고 소문자로."""
    return _FORM_NOISE.sub("", _FORM_EXT.sub("", clean(name))).lower()


def is_placeholder_form_name(name: object) -> bool:
    """`첨부파일없음.hwp` 처럼 파일이 없는 자리표시 이름인가. 빈 이름은 False(주소에서 이름을 얻는다)."""
    raw = clean(name)
    if not raw:
        return False
    key = form_name_key(raw)
    if not key:
        return True
    if key in FORM_PLACEHOLDER_NAMES:
        return True
    return re.sub(r"\d+$", "", key) in FORM_PLACEHOLDER_NAMES


def parse_forms(items: object) -> list[dict]:
    """`[{"name": …, "url": …}]` 또는 `["서식명 https://…", …]` → `[{"name", "url"}]`.

    주소가 없거나 https 가 아닌 항목은 버리고 같은 주소는 한 번만 — 눌러도 받아지지 않는 버튼을 두지 않는다.
    """
    if isinstance(items, dict):
        items = [items]
    if not isinstance(items, list):
        return []
    out: list[dict] = []
    seen: set[str] = set()
    for item in items:
        if isinstance(item, dict):
            name = clean(item.get("name") or "")
            url = clean(item.get("url") or "")
        else:
            text = clean(item if isinstance(item, str) else "")
            match = _FORM_URL.search(text)
            url = match.group(0) if match else ""
            name = clean(text[: match.start()]) if match else text
        if not is_form_url(url) or url in seen:
            continue
        if is_placeholder_form_name(name):
            continue
        label = name or _form_name_from_url(url)
        if is_placeholder_form_name(label):
            continue
        seen.add(url)
        out.append({"name": (label or "서식")[:FORM_NAME_CHARS], "url": url})
        if len(out) >= FORMS_MAX:
            break
    return out
