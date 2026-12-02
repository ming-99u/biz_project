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


def tidy_notice(value: object) -> str:
    """공고문 요약에서 원문 기호와 상투 문구를 걷어 낸다 — 줄바꿈은 그대로 둔다.

    반환값이 빈 문자열이 되는 경우(전부 상투 문구)에는 기호만 뗀 원문을 돌려준다 —
    요약 칸이 비어 화면에서 사라지는 것보다 낫다.
    """
    text = str(value or "")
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


def recruit_status(start: str | None, end: str | None, today: dt.date | None = None) -> str:
    """open(접수중) · soon(7일 안 마감) · closed(마감) · unknown(기간 불명)."""
    today = today or dt.date.today()
    if start and today < dt.date.fromisoformat(start):
        return "soon" if (dt.date.fromisoformat(start) - today).days <= 7 else "unknown"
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
