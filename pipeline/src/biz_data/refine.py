"""2차 가공 — 공고·첨부 본문에서 '사장님이 판단할 숫자'를 뽑아 해설(guide)로 만든다.

공고문 원문은 기관 저작물이다. 통째로 옮기지 않고, **조각 인용 + 우리 말 요약**만 남긴다
(사이트 규칙: 원문 복제 금지, 숫자는 근거와 함께).

뽑는 항목:

  limit_text         지원 한도   — "최대 1,000만원" 처럼 단위를 붙여 정리 + 근거 문장
  rate_text          금리        — "연 4.5% 고정" + 근거 문장
  targets            지원 대상   — 신청자격·지원대상 줄
  exclusions         제외 조건   — 참여제한·지원불가 줄
  documents          서류 체크리스트 — 제출서류 줄(표는 '서류 — 비고' 로 펼침)
  pitfalls           함정 TOP3   — 유의사항에서 마감·중복·환수·자부담 같은 줄
  attachment_summary 첨부 요약  — 숫자 중심 2~5줄
  guide              해설        — 무엇을 주는지·얼마·누가·놓치면 안 되는 것

규칙 기반이라 키 없이 CI 에서 돈다. 못 뽑은 항목은 missing 에 남겨 화면에서
"공고 확인"으로 표시한다 — 추측값을 만들지 않는다.
"""

from __future__ import annotations

import datetime as dt
import re
from typing import Any, Iterable

from . import quality, reviews as review_rules
from .normalize import parse_forms, tidy_list

GUIDE_VERSION = 1

_SECTION_WORDS = (
    ("개요", ("사업개요", "지원개요", "사업목적", "목적", "개요")),
    ("지원내용", ("지원내용", "지원규모", "지원한도", "지원금액", "지원조건", "대출조건", "사업내용", "지원혜택")),
    ("자격", ("신청자격", "지원대상", "신청대상", "지원자격", "참여자격", "지원대상자", "신청요건")),
    ("제외", ("참여제한", "신청제한", "지원제외", "제외대상", "지원제외대상", "신청제외")),
    ("서류", ("제출서류", "구비서류", "첨부서류", "신청서류", "제출서류목록", "제출서류안내")),
    ("방법", ("신청방법", "접수방법", "제출방법", "접수처")),
    ("평가", ("평가방법", "평가기준", "심사기준", "선정기준", "평가절차", "선정절차", "평가항목")),
    ("일정", ("추진일정", "사업일정", "선정일정", "향후일정", "세부일정")),
    ("유의", ("유의사항", "주의사항", "기타유의사항", "참고사항", "유의", "주의")),
    ("문의", ("문의처", "문의", "담당자", "연락처")),
)
_SECTION_OF: dict[str, str] = {}
for _key, _words in _SECTION_WORDS:
    for _word in _words:
        _SECTION_OF[_word] = _key

_LABEL = {
    "개요": "사업 개요",
    "지원내용": "지원 내용",
    "자격": "신청 자격",
    "제외": "제외 대상",
    "서류": "제출 서류",
    "방법": "신청 방법",
    "평가": "평가 기준",
    "일정": "추진 일정",
    "유의": "유의 사항",
    "문의": "문의처",
}

# 글머리표 — HWP 공고문은 한글 자모 `ㅇ`·`ㅁ` 과 `❍`·`◯` 를 가장 많이 쓴다(2026-12-05 라이브 확인:
# 103건 중 43건의 해설 칸에 `ㅇ `·`❍ ` 가 그대로 남았다). 빠뜨리면 대상·서류·제외 칸이 기호로 시작한다.
_BULLET = re.compile(
    r"^(?:[○◦•·∙▶▷❏☞◇◆□■◈※*\-–—❍◯●◉◼▪▸▹ㅇㅁ]|[oO]\s|\d{1,2}[.)]|[①-⑳]|[가-하][.)])\s*"
)
# 각주 별표 — 공고문은 `구축기업**`, `* ’27.3.4. …`, `** KIMES …` 처럼 별표를 각주로 단다.
# 이걸 마크다운 강조로 보면 멀쩡한 공고가 공개 보류된다(2026-12-04 1차 보정 뒤에도 2건 남았다).
_FOOTNOTE = re.compile(r"\*{1,4}(?=\s|$)")
_FOOTNOTE_LEAD = re.compile(r"^\s*\*{1,4}\s*")
_SPACES = re.compile(r"[ \t\u00a0]+")
_PAGE_NO = re.compile(r"^(?:-\s*\d+\s*-|\d+\s*/\s*\d+|page\s*\d+|\d{1,3})$", re.I)
_PUA = re.compile("[\ue000-\uf8ff\U000f0000-\U000ffffd\U00100000-\U0010fffd]")
_TABLE_HEADER_CELLS = {
    "구분", "내용", "비고", "세부내용", "지원내용", "지원항목", "항목", "필수", "선택", "번호",
    "연번", "대상", "지원대상", "제출서류", "서류", "서류목록", "방법", "일정", "기간", "해당시 표시",
    "유형", "종류", "사업명", "사업유형", "지원한도", "최대한도", "첨부", "양식", "평가항목", "배점",
}
_UNIT_WON = {"조": 10**12, "억": 10**8, "천만": 10**7, "백만": 10**6, "만": 10**4, "천": 10**3, "": 1}
_NUMBER = r"(?:\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)"
_LIMIT_RE = re.compile(r"(?:최대|한도|지원금액|지원규모|지원한도|이내|까지)?[^.\n0-9]{0,12}(" + _NUMBER + r")\s*(조|억|천만|백만|만|천)?\s*(원)?")
_RATE = re.compile(r"(?:연|연리|금리)\s*(?::|은|는)?\s*(\d+(?:\.\d+)?)\s*%\s*(?:p|%p)?\s*(고정|변동|이내|대|수준)?")

# 한도와 '전체 자금 규모'를 가르는 말 — 2026-12-06 라이브: 전남광주 청년기업 인증 공고의
# "중소기업육성자금 4,000억 원 운용"(전체 운용 규모)을 기업당 한도로 올려 "지원 금액 4,000억원"
# 이라고 표시했다. 실제 기업당 한도는 같은 공고의 "융자한도 상향: 시설 20억·운영 6억" 이다.
# '기업당 한도'는 사장님이 받을 수 있는 금액이다 — 한도 후보로 친다.
# 2026-12-13: '과제당'이 빠져 "과제당 총 사업비의 50%(최대 9.5천만원)"를 총사업비로 오판해
# 128359·128358·128091 의 한도가 카드에서 사라졌다. '과제당'·'사업당'도 받는 돈이다.
_PER_UNIT = re.compile(
    r"업체당|기업당|개사당|업소당|점포당|사업장당|과제\s*당|사업\s*당|1\s*개사|1\s*개\s*기업|기업\s*별|업체\s*별"
)
# '1인당·건당·명당'은 단가다 — 인건비 월 234만원, 관광객 1인당 8,000원처럼 **한 사람·한 건**에 붙는 금액이라
# 지원 한도로 올리면 "이 공고로 234만원을 받는다"로 잘못 읽힌다(2026-12-07 4개 사이트 통합 점검).
_PER_UNIT_RATE = re.compile(
    r"1\s*인|인\s*당|명\s*당|건\s*당|팀\s*당|회\s*당|척\s*당|대\s*당|개\s*당"
    # 한 사람에게 나가는 월액 — "참여청년 임금 : 월 최대 234만원", "인건비 월 200만원"
    r"|임금|인건비|급여|시급|수당"
)
# 2026-12-24: 128426 전북 마을기업 — "○ 지원규모 : 5천만원" 처럼 **지원규모 = 한도**인 표기까지 총사업비로 보아
# 정상 한도(5천만·3천만·2천만원)를 막았다. `지원규모`를 받는 돈 라벨로 옮기고, 바로 앞이 `총` 인 경우만
# 전체 규모(`지원규모: 총 100억원`·`총 6.6억원`)로 본다.
_TOTAL_SCALE = re.compile(
    r"총\s*사업비|총\s*사업\s*규모|총\s*규모|총\s*액|총\s*$|조\s*성|운\s*용|융자\s*규\s*모|융자\s*금\s*액|자금\s*규\s*모|사업\s*규\s*모|예산(?:\s*규\s*모)?"
)
# 금액 바로 앞에 붙으면 '받는 돈'이 아닌 말 — 비용·분담금 (2026-12-10 라이브).
#   삼척 "월 사무관리비 50만원"(실제 지원 1,000만원) · 경남 "기업부담금 167만원"(월 120만원 지원)
#   · 하동 "총사업비 140억원"(실제 기업당 6억원) 이 '지원 금액'으로 나갔다.
# 28자 창으로 보면 같은 문장의 다른 금액까지 걸러 내므로, 숫자 앞 14자만 본다.
_COST_LABEL = re.compile(
    r"(?:기업\s*부담금|자기\s*부담금|참가\s*부담금|사업\s*부담금|부담금|자부담|사무\s*관리비|관리비|"
    r"운영비|임차료|수수료|사업비|예산)\s*$"
)

# ── 금액이 '받는 돈'인지 '전체 규모'인지 가르는 라벨 (2026-12-15) ──────────────
# 2026-12-15 통합 점검 라이브: 128340 은 「(주민창업) 연 50,000천 원 한도 지원」처럼 **한도**로 적었는데,
# 같은 금액이 다른 줄에서 '총사업비' 곁에 한 번 나온 탓에 AI 가 쓴 정상 한도가 차단됐다. 반대로 예시 표의
# 「(예시) 5,500만원(공급가액 5,000만원+부가세)」는 전체 사업 규모로 오판됐다.
# 그래서 금액 하나마다 **바로 앞에서 가장 가까운 라벨**로 가른다(앞에 없으면 바로 뒤 10자를 본다 —
# `50,000천 원 한도 지원`·`140억원 규모`처럼 라벨이 숫자 뒤에 붙는 공고문이 많다).
# 2026-12-22: 공고문이 글자 사이를 띄워 적은 `(지 원 금)` 과 표의 `예산지원 (50,000천원)` 을
# 받는 돈 라벨로 읽는다 — 128447 충북 마을기업은 `지 원 금` 이 라벨에 안 걸리고 `예산지원` 의
# `예산` 이 전체 사업 규모 라벨에 먼저 걸려, 정상 한도(5천만·3천만·2천만원)가 총사업비로 오판됐다.
_RECEIVE_LABEL = re.compile(
    r"한도|지\s*원\s*금액|지원\s*한도|지\s*원\s*금|지원\s*규\s*모|지원액|보조금|지원비|지급액|"
    r"예\s*산\s*지\s*원|기업당|업체당|개소당|점포당|과제\s*당|사업\s*당|1\s*인당|최대"
)
_EXAMPLE_LABEL = re.compile(r"예\s*시|\(예\)|예\)|사례|가정|모의")


def _nearest_label(segment: str) -> str:
    """이 조각에서 숫자에 가장 가까운(끝이 가장 뒤인) 라벨 — scale·receive·example·''"""
    best_end, best = -1, ""
    for kind, pattern in (("scale", _TOTAL_SCALE), ("receive", _RECEIVE_LABEL), ("example", _EXAMPLE_LABEL)):
        for found in pattern.finditer(segment):
            if found.end() > best_end:
                best_end, best = found.end(), kind
    return best


def amount_label_kind(line: str, start: int, end: int) -> str:
    """금액 라벨 — `scale`(전체 사업 규모) · `receive`(받는 돈) · `example`(예시 중 표) · ''(모름)

    `line` 안에서 금액이 `start`~`end` 에 있는 것으로 보고 앞 24자 → 뒤 10자 순으로 본다.
    """
    kind = _nearest_label(line[max(0, start - 24):start])
    if kind:
        return kind
    return _nearest_label(line[end:end + 10])


_PHONE = re.compile(r"\d{2,4}\s?[-–~]\s?\d{3,4}\s?[-–~]\s?\d{4}")
_SIGNATURE = re.compile(
    r"(?:이사장|장관|청장|원장|본부장|지사장|센터장|단장|팀장|과장|사무관|주무관|담당관|시장|군수|구청장)\s*$"
)
# 제목·머리표 조각 — "…사업 참여 소상공인 2차 통합 공고", "중소벤처기업부공고 제2026–616호"
_TITLE_TAIL = ("공고", "공고문", "모집공고", "통합 공고", "안내", "안내문", "공지", "시행계획", "시행 계획")
_NOTICE_NO = re.compile(r"공고\s*제\s*\d{4}|^제\s*\d{4}\s*[-–]\s*\d+\s*호")
# 조건 문장이지 서류 이름이 아닌 줄 — "…확인서를 발급받은 소상공인"
_CONDITION_TAIL = re.compile(r"(?:발급받은|신청한|받은|해당하는|선정된|지원받은)\s*(?:소상공인|기업|사업자|자|업체|경우)\s*$")

_CAUTION_WORDS = ("마감", "조기", "중복", "환수", "제재", "자부담", "기한", "허위", "취소", "미제출", "선착순", "예산", "불이익", "제한", "반드시", "필수")
_PITFALL_WORDS = ("마감", "조기", "중복", "환수", "제재", "자부담", "기한", "허위", "취소", "미제출", "선착순", "예산")


def build_guide(program: dict[str, Any], *, generated_at: dt.datetime | None = None) -> dict[str, Any]:
    """공고 하나(dict) → 2차 가공 결과(guide). 순수 함수 — 네트워크·키 없이 돈다."""
    text = (program.get("attachment_text") or "").strip()
    blocks = _attachment_blocks(text)
    best = _best_block(blocks) if blocks else ""
    notice_text = _notice_text(program)
    body = best or text or notice_text

    lines = _lines(body)
    sections = _sections(lines)
    files = _attachment_names(program)

    evidence: list[str] = []
    limit = _pick_limit(sections, lines, evidence)
    rate = _pick_rate(lines, evidence)
    targets = _pick_targets(sections, lines)
    exclusions = _pick_exclusions(sections, lines)
    targets = _without_exclusions(targets, exclusions)
    documents = _pick_documents(sections, lines)
    pitfalls = _pick_pitfalls(sections, lines)
    # 신청기간 — 기업마당 API(reqstBeginEndDe)가 변경·수시·융자계획 공고에서 비어 오는 날이 많다.
    # 공고문의 `신청기간/접수기간/모집기간` 줄과 "자금 소진 시까지·상시" 문구를 읽어 채운다.
    period = _pick_period(program, lines, evidence)

    # 첨부 본문 없이 공고 요약(사업개요·지원대상·신청방법)만 있을 때는 서류·제외·함정을 뽑지 않는다.
    # 요약의 '지원 대상' 줄이 '사업자등록증…' 같은 낱말 때문에 제출서류로, '중소 제조업체' 때문에
    # 제외 대상·놓치면 안 되는 조건으로 둔갑해 화면이 틀린 안내를 하던 문제(2026-12-01 라이브 확인).
    # 비우면 화면이 그 칸을 감추고 "공고 확인" 만 남긴다 — 추측보다 빈 칸이 낫다.
    if not text:
        documents, exclusions, pitfalls = [], [], []

    # 같은 문장이 여러 칸에 겹쳐 나오지 않게 — 서류·함정은 제외·대상 칸에 이미 있으면 뺀다
    documents = _without_duplicate_fields(documents, exclusions, pitfalls)
    pitfalls = _without_duplicate_fields(pitfalls, exclusions)
    # 해설 리스트도 원문 기호·`ž` 덩어리·빠진 번호를 다듬는다(2026-12-05) —
    # 화면의 체크리스트가 공고문 표 모양을 그대로 물려받지 않게.
    targets = tidy_list([_strip_footnote(item) for item in targets], limit=150)
    exclusions = tidy_list([_strip_footnote(item) for item in exclusions], limit=150)
    documents = tidy_list([_strip_footnote(item) for item in documents], limit=90)
    pitfalls = tidy_list([_strip_footnote(item) for item in pitfalls], limit=160, max_items=3)

    missing = missing_of(
        {
            "limit_text": limit,
            "rate_text": rate,
            "targets": targets,
            "exclusions": exclusions,
            "documents": documents,
            "pitfalls": pitfalls,
        }
    )

    headline = _headline(program, lines)
    summary_lines = _summary_lines(program, limit, rate, targets, files)
    guide_text = _guide_text(program, headline, limit, rate, targets, pitfalls, missing)
    meaningful = [(title, bullets) for title, bullets in sections if bullets and title != "본문"]
    if not meaningful:
        meaningful = [(title, bullets) for title, bullets in sections if bullets]
    sections_out = [
        {"title": title, "lines": [_clip(line, 110) for line in bullets[:4]]}
        for title, bullets in meaningful
    ][:5]

    # 웹 후기 — 규칙 기반 가공은 후기를 찾지 않는다. 이미 해설에 적어 둔 후기(사람·에이전트가 채운 값)는
    # 규격(규칙 7항)에 맞는 것만 그대로 이어 싣는다 — 다시 가공해도 후기가 사라지지 않게.
    kept_reviews, review_errors = review_rules.clean_reviews(
        _raw_reviews(program),
        name=program.get("name") or "",
        checked=_reviews_checked(program),
    )
    guide: dict[str, Any] = {
        "version": GUIDE_VERSION,
        "generated_at": (generated_at or dt.datetime.now(dt.timezone.utc)).isoformat(timespec="seconds"),
        "headline": headline,
        "attachment_summary": "\n".join(summary_lines),
        "limit_text": limit or "",
        "rate_text": rate or "",
        "targets": targets,
        "exclusions": exclusions,
        "documents": documents,
        "pitfalls": pitfalls,
        # 내려받을 서식 — 상세의 `다운로드 ↗` 와 `/programs/{id}/download?i=N` 가 쓴다.
        # 자리표시 이름(첨부파일없음.hwp)·http 주소·같은 주소 중복은 normalize.parse_forms 가 거른다.
        "forms": parse_forms(program.get("attachments")),
        "guide_text": guide_text,
        "sections": sections_out,
        "evidence": evidence[:3],
        # 신청기간은 API 값이 있으면 그대로 두고, 비어 있을 때만 공고문에서 읽은 값을 쓴다.
        "apply_start": str(program.get("apply_start") or period.get("start") or "")[:10],
        "apply_end": str(program.get("apply_end") or period.get("end") or "")[:10],
        "apply_status": _apply_status(program, period, text),
        "apply_note": _apply_note(program, period, text),
        # 마감 시각(HH:MM) — 날짜 칸 apply_end 는 date 라 시각을 넣지 않고 여기·extra.deadline_time 에 둔다 (2026-12-21)
        "deadline_time": str(period.get("deadline_time") or ""),
        "missing": missing,
        "source": "attachment" if best else ("attachment-other" if text else ("notice" if notice_text else "none")),
        "attachment_chars": len(text),
        "attachment_files": files,
    }
    checked = _reviews_checked(program)
    if kept_reviews:
        guide["reviews"] = kept_reviews
    if checked:
        guide["reviews_checked"] = checked
    if review_errors:
        # 규격에 못 미친 후기는 싣지 않았음을 남긴다 — 조용히 사라지면 다시 채울 수 없다
        guide["review_errors"] = review_errors
    # 공개 여부 판정 — 수집 직후 바로 공개하지 않고 이 검증을 통과한 것만 사이트에 올린다
    # 검사 시각도 generated_at 으로 맞춘다 — 같은 원문으로 두 번 만들면 같은 결과가 나와야 한다(테스트가 고정 비교)
    # 2026-12-20: 시작일=종료일인데 본문·해설이 "소진 시까지" 면 firstcome 으로 보정(128390)
    normalize_period(guide, text=f"{program.get('summary') or ''}\n{text}")
    return quality.annotate(guide, attachment_chars=len(text), attachment_text=text, checked_at=generated_at)


_MISSING_LABEL = {
    "limit_text": "지원한도",
    "rate_text": "금리",
    "targets": "지원대상",
    "exclusions": "제외조건",
    "documents": "제출서류",
    "pitfalls": "유의사항",
}


def missing_of(guide: dict[str, Any]) -> list[str]:
    """공고문에서 확인하지 못해 비워 둔 칸 — 화면이 "공고 확인"으로 보여 준다(규칙 가공·AI 가공이 같이 쓴다)."""
    return [label for key, label in _MISSING_LABEL.items() if not guide.get(key)]


def _raw_reviews(program: dict[str, Any]) -> Any:
    """이어 실을 후기 — 프로그램 dict 의 reviews 칸, 없으면 지금 해설의 reviews."""
    if isinstance(program.get("reviews"), list):
        return program.get("reviews")
    current = program.get("guide")
    return (current or {}).get("reviews") if isinstance(current, dict) else None


def _reviews_checked(program: dict[str, Any]) -> str:
    """후기를 마지막으로 찾아본 날 — 프로그램 dict 또는 지금 해설에서."""
    value = program.get("reviews_checked")
    if not value:
        current = program.get("guide")
        value = (current or {}).get("reviews_checked") if isinstance(current, dict) else ""
    return str(value or "")[:10]


def columns_from_guide(guide: dict[str, Any]) -> dict[str, Any]:
    """guide → biz_programs 의 개별 컬럼(2차 가공 반영용)."""
    columns: dict[str, Any] = {
        "attachment_summary": guide.get("attachment_summary", ""),
        "limit_text": guide.get("limit_text", ""),
        "rate_text": guide.get("rate_text", ""),
        "exclusions": guide.get("exclusions", []),
        "documents": guide.get("documents", []),
        "pitfalls": guide.get("pitfalls", []),
        "guide": guide,
    }
    # 공고문에서 읽은 신청기간 — 비어 있으면 DB 값(API)을 덮지 않도록 아예 넣지 않는다.
    for key in ("apply_start", "apply_end"):
        if guide.get(key):
            columns[key] = guide[key]
    # 2026-12-20: normalize_period 가 종료일을 비운 경우(소진 시까지 보정) — DB 에도 종료일을 지우도록 표시한다
    if guide.get("apply_status") == "firstcome" and not guide.get("apply_end"):
        columns["apply_end"] = ""
        columns["clear_apply_end"] = True
    if guide.get("apply_status"):
        columns["status"] = guide["apply_status"]
    return columns


# ── 첨부 묶음·줄 나누기 ─────────────────────────────────────
_BLOCK_MARK = re.compile(r"^\[([^\]\n]{2,120})\]$")


def _attachment_blocks(text: str) -> list[tuple[str, str]]:
    """enrich 가 붙인 `[파일명]` 경계로 첨부별 본문을 나눈다."""
    if not text:
        return []
    blocks: list[tuple[str, str]] = []
    current_name = ""
    buffer: list[str] = []
    for line in text.splitlines():
        match = _BLOCK_MARK.match(line.strip())
        if match:
            if current_name or buffer:
                blocks.append((current_name, "\n".join(buffer)))
            current_name = match.group(1).strip()
            buffer = []
            continue
        buffer.append(line)
    if current_name or buffer:
        blocks.append((current_name, "\n".join(buffer)))
    return blocks


def _best_block(blocks: list[tuple[str, str]]) -> str:
    """공고문 성격이 가장 강한 블록 — 제목 구획 수 + '공고' 가중치."""
    best_score = -1
    best_text = ""
    for name, body in blocks:
        lines = _lines(body)
        headings = sum(1 for line in lines if _heading_of(line))
        score = headings * 2 + (3 if "공고" in name else 0) + (2 if "신청서" in name else 0) - (2 if "동의서" in name or "서식" in name else 0)
        score += min(len(lines) // 40, 3)
        if score > best_score:
            best_score = score
            best_text = body
    return best_text


def _lines(text: str) -> list[str]:
    raw_lines: list[str] = []
    for raw in text.splitlines():
        line = _SPACES.sub(" ", _PUA.sub("", raw)).strip()
        if not line or _PAGE_NO.match(line):
            continue
        for part in re.split(r"\s(?=[○◦•▶❏☞□■※])", line):
            part = part.strip()
            if part:
                raw_lines.append(part)
    return _merge_wrapped(raw_lines)


def _merge_wrapped(lines: list[str]) -> list[str]:
    """PDF·HWP 에서 줄바꿈으로 끊긴 문장을 잇는다(제목·표·글머리표는 그대로)."""
    merged: list[str] = []
    for line in lines:
        if merged:
            previous = merged[-1]
            wraps = (
                30 <= len(previous) <= 150
                and not previous.endswith((".", "다", "요", "함", "음", "됨", ")", "」", "』", ":", "？", "!", "?"))
                and not _BULLET.match(line)
                and not _heading_of(line)
                and not line.startswith(("※", "【", "[", "("))
                and "|" not in previous
                and "|" not in line
                and len(line) >= 4
                and not re.match(r"^\d{1,2}[\s.)]", line)
                and not any(line.startswith(word) for word in _TABLE_LABELS)
                and len(previous) + len(line) <= 200
            )
            # 괄호로 끊긴 줄 — PDF·HWP 는 「소상공인기본법」 같은 이름을 여는 괄호와 닫는 괄호
            # 사이에서 끊기도 한다. 그대로 두면 '｢'·'소상공인기본법｣' 조각이 지원 대상 칸에 남는다.
            bracket_join = (
                previous.rstrip().endswith(("「", "｢", "『", "(", "[", "【"))
                or line.lstrip().startswith(("」", "｣", "』", "]", "】"))
            ) and len(previous) + len(line) <= 200
            if wraps or bracket_join:
                merged[-1] = f"{previous} {line}"
                continue
        merged.append(line)
    return merged


_TABLE_LABELS = (
    "지 원 명", "지원명", "지원내용", "지원대상", "지원규모", "지원기간", "모집기간", "신청기간",
    "사업기간", "접수기간", "지원한도", "금리", "제출서류", "구분", "소재지", "대상", "내용",
)


def _heading_of(line: str) -> str | None:
    candidate = _BULLET.sub("", line).strip(" []【】<>《》")
    candidate = re.sub(r"^\d{1,2}\s*[.)]?\s*", "", candidate).strip()
    compact = _SPACES.sub("", candidate)
    if not compact or len(compact) > 18:
        return None
    if compact.endswith((":", "：")):
        compact = compact[:-1]
    for word, key in _SECTION_OF.items():
        target = _SPACES.sub("", word)
        if compact == target or compact.startswith(target + "및") or compact.startswith(target + "관련"):
            return key
        if compact.startswith(target) and len(compact) - len(target) <= 4:
            return key
    if "제출" in compact and len(compact) <= 14:
        return "서류"
    return None


def _sections(lines: Iterable[str]) -> list[tuple[str, list[str]]]:
    sections: list[tuple[str, list[str]]] = []
    current_title = "본문"
    current: list[str] = []
    for line in lines:
        key = _heading_of(line)
        if key:
            if current:
                sections.append((current_title, current))
            current_title = _LABEL[key]
            current = []
            continue
        current.append(line)
    if current:
        sections.append((current_title, current))
    return sections


def _section_lines(sections: list[tuple[str, list[str]]], key: str) -> list[str]:
    title = _LABEL.get(key, "")
    return [item for name, lines in sections if name == title for item in _bullets(lines)]


def _row_cells(line: str) -> list[str]:
    if "|" not in line:
        return []
    cells = [_SPACES.sub(" ", cell).strip(" -–") for cell in line.split("|")]
    cells = [cell for cell in cells if cell and cell not in _TABLE_HEADER_CELLS and not _PAGE_NO.match(cell)]
    return cells


def _table_row_text(line: str) -> str:
    """'1 | 사업제안서 (붙임4) | 단독·컨소시엄 …' → '사업제안서 (붙임4) — 단독·컨소시엄 …'."""
    cells = _row_cells(line)
    if not cells:
        return ""
    cells = [cell for cell in cells if not re.fullmatch(r"\d{1,3}", cell)]
    if not cells:
        return ""
    head = cells[0]
    rest = [cell for cell in cells[1:] if len(cell) > 1]
    if not rest:
        return head
    return f"{head} — {' · '.join(rest[:2])}"


def _bullets(lines: Iterable[str]) -> list[str]:
    out: list[str] = []
    for line in lines:
        if _heading_of(line):
            continue
        if "|" in line:
            text = _table_row_text(line)
            if text and len(text) >= 4:
                out.append(text)
            continue
        text = _BULLET.sub("", line).strip()
        text = re.sub(r"^[·•\s]+", "", text).strip()
        if len(text) >= 4:
            out.append(text)
    return out


# ── 항목 뽑기 ────────────────────────────────────────────────
def _pick_limit(sections, lines: list[str], evidence: list[str]) -> str:
    candidates: list[tuple[str, str]] = []
    for name, section in sections:
        if name not in ("지원 내용", "사업 개요", "본문"):
            continue
        for line in section:
            if "|" in line:
                cells = _row_cells(line)
                if cells:
                    label = cells[0] if len(cells[0]) <= 14 and not _is_label(cells[0]) else ""
                    candidates.append((" | ".join(cells), label))
                continue
            candidates.append((line, ""))
    candidates.extend((line, "") for line in lines)

    best: tuple[int, int, str, str] | None = None
    order = 0
    for line, label in candidates:
        order += 1
        if not re.search(r"최대|한도|지원금|지원액|지원규모|보조금|보조사업|융자|대출|보증|사업비|이내", line):
            continue
        if re.search(r"요율|%|개월", line) and not re.search(r"최대|한도", line):
            continue
        for match in _LIMIT_RE.finditer(line):
            # '제27조' 같은 법령 조항을 금액으로 읽지 않는다
            if re.search(r"제\s*$", line[max(0, match.start() - 2):match.start()]):
                continue
            value = _amount_won(match.group(1), match.group(2), match.group(3))
            if value <= 0 or value >= 10**12:  # 1조원 넘는 '한 건 한도'는 오독으로 본다
                continue
            # 금액 앞뒤 가까운 말로 '기업당 한도'인지 '전체 자금 규모'인지 가른다.
            # "…육성자금 4,000억 원 운용"은 총 운용 규모이므로 기업당 한도로 쓰지 않는다(2026-12-06).
            window = line[max(0, match.start() - 28):match.end() + 10]
            per_unit = bool(_PER_UNIT.search(window))
            # 금액 라벨(amount_label_kind) — 예시 표의 숫자는 한도가 아니고, '전체 사업 규모'로 읽히는
            # 금액도 한도가 아니다. 다만 같은 금액이 '한도·기업당'으로 적혔으면 받는 돈이다(2026-12-15).
            label_kind = amount_label_kind(line, match.start(1), match.end())
            if label_kind == "example":
                continue
            total_scale = label_kind == "scale"
            # 바로 앞이 비용·분담금 이름이면 한도가 아니다 — "기업부담금 167만원", "월 사무관리비 50만원"
            prefix_text = line[max(0, match.start(1) - 14):match.start(1)]
            if _COST_LABEL.search(prefix_text.rstrip(" :：\t")):
                continue
            # 단가(1인당·건당)는 한도가 아니다 — 기업당 한도가 함께 적혀 있을 때만 그 값을 쓴다
            if _PER_UNIT_RATE.search(window) and not per_unit:
                continue
            if total_scale and not per_unit:
                continue
            amount = _format_won(value)
            score = 0
            if "한도" in line:
                score += 3
            if per_unit:
                score += 5
            if "최대" in window or "이내" in window:
                score += 1
            if best is None or (score, -order) > (best[0], -best[1]):
                best = (score, order, f"{label} {amount}".strip(), line)
    if best is None:
        return ""
    evidence.append(_clip(best[3], 120))
    return best[2]


def _amount_text(number: str, unit: str | None, won: str | None) -> str:
    """숫자+단위를 '1,000만원' 꼴로. 단위가 없으면 금액으로 보지 않는다(예: '최대 3인')."""
    value = _amount_won(number, unit, won)
    return _format_won(value) if value > 0 else ""


def _amount_won(number: str, unit: str | None, won: str | None) -> float:
    if not unit and not won:
        return 0.0
    try:
        return float(number.replace(",", "")) * _UNIT_WON[unit or ""]
    except (ValueError, KeyError):
        return 0.0


def _format_won(value: float) -> str:
    if value >= 10**8:
        amount = value / 10**8
        text = f"{amount:,.2f}".rstrip("0").rstrip(".") + "억원"
    elif value >= 10**4:
        amount = value / 10**4
        text = f"{amount:,.0f}만원"
    else:
        text = f"{value:,.0f}원"
    return text


def _pick_rate(lines: list[str], evidence: list[str]) -> str:
    for line in lines:
        match = _RATE.search(line)
        if not match:
            continue
        value = match.group(1)
        try:
            if float(value) > 30:  # 금리로 보기 어려운 숫자(비율·할인율 등)
                continue
        except ValueError:
            continue
        text = f"연 {value}%"
        if match.group(2):
            text += f" {match.group(2)}"
        evidence.append(_clip(line, 120))
        return text
    return ""


# ── 신청기간 ────────────────────────────────────────────────
# 기업마당 API(`reqstBeginEndDe`)가 변경·수시·융자계획 공고에서 비어 오는 날이 많다.
# 공고문의 `신청기간/접수기간/모집기간` 줄과 "자금 소진 시까지" 문구를 읽어 채운다 — 2026-12-06
# 라이브 `/open` 187건 중 75건이 '기간 확인'이었다(공고문 23건에 기간이 적혀 있었음).
_PERIOD_LABEL = re.compile(
    r"^(?:\(\s*)?(?P<label>신청\s*[·ㆍ]\s*접수|신청|접수|모집|공모)\s*기간\s*\)?\s*[:：]?\s*(?P<body>.+)$"
)
# 2026. 12. 1. / ‘26. 10. 23. / 2026-12-01 / 2026년 12월 1일
_FULL_DATE = re.compile(
    r"(?:(?P<y4>20\d{2})|(?P<y2>[‘'’]?\s?(?P<y2d>\d{2})))\s*[.\-/년]\s*(?P<m>\d{1,2})\s*[.\-/월]\s*(?P<d>\d{1,2})\s*일?"
)
# 년도 없는 12. 24. — 앞 날짜의 해를 빌린다
_MONTH_DAY = re.compile(r"(?<![\d.])(?P<m>\d{1,2})\s*[.]\s*(?P<d>\d{1,2})(?!\s*\.?\s*\d)")
_RANGE_MARK = re.compile(r"~|～|〜")
_ALWAYS_PHRASE = re.compile(r"소진\s*시|상시|연중|수시|예산\s*소진|충원\s*시|모집\s*완료|마감\s*시|조기\s*마감")
# 선착순·예산 소진 마감 — 공고문이 "선착순 모집이라 예산이 소진되면 조기 마감"처럼 적은 글(2026-12-11).
# 마감일이 없어 status 가 unknown 이 되면 화면이 '기간 확인' 배지를 달아 마감 압박이 사라진다.
_FIRST_COME = re.compile(r"선착순|예산\s*(?:소진|범위|한도)|자금\s*소진|소진\s*시(?:까지)?|조기\s*마감")
# 마감일 바로 뒤에 붙은 마감 시각 — "12. 24.(목) 17:00까지" · "1. 8.(금), 13:00까지" · "2. 2.(화) 14:00까지" (2026-12-21)
_TIME_AFTER_DATE = re.compile(r"^[^\d:]{0,6}?([01]?\d|2[0-3])\s*:\s*([0-5]\d)\s*(?:까지|마감|종료)")
# 2026-12-22: 마감일이 적힌 줄 뒤에 붙은 시간 범위 — `2026. 12. 23.(수), 09:00 ~ 18:00` (128321) → 끝 시각
_TIME_RANGE_AFTER_DATE = re.compile(
    r"^[^\d:]{0,10}?([01]?\d|2[0-3])\s*:\s*[0-5]\d\s*[~∼〜\-–]\s*([01]?\d|2[0-3])\s*:\s*([0-5]\d)"
)
# 날짜 없이 적은 마감 시각 문형 (2026-12-22)
#   ① `접수마감일 18시까지` (128453) → 18:00
#   ② `접수마감일 17:00 이후 전자접수가 마감되므로` (128402) → 17:00
_DEADLINE_HOUR_UNTIL = re.compile(r"(?<!\d)([01]?\d|2[0-3])\s*시\s*(?:까지|마감|종료)")
_DEADLINE_BEFORE_CLAUSE = re.compile(r"(?<!\d)([01]?\d|2[0-3])\s*:\s*([0-5]\d)\s*이후[^\n]{0,25}마감")
# 여러 회차로 나눠 받는 공고 — "제1회 | 2027. 01. 04. ∼ 2027. 01. 22." · "1회차 2027-01-04~2027-01-22"
_ROUND_LABEL = re.compile(r"제\s*(\d+)\s*회|(\d+)\s*회\s*차|(\d+)\s*차")
# 기간이 이만큼(일) 넘게 벌어졌는데 본문에 회차 일정이 있으면 합산 기간으로 본다 (128425: 2027-01-04~2027-09-17)
_ROUND_SPAN_DAYS = 120


def _date_tokens(text: str) -> list[tuple[int, int, dt.date, bool]]:
    """글 안의 날짜를 (시작 위치, 끝 위치, 날짜, 연도가 적혔는가) 로 — 기간·마감 시각·회차 일정이 같이 쓴다."""
    today = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=9)).date()
    tokens: list[tuple[int, int, dt.date, bool]] = []
    masked = list(text)
    for match in _FULL_DATE.finditer(text):
        year = int(match.group("y4")) if match.group("y4") else 2000 + int(match.group("y2d"))
        try:
            value = dt.date(year, int(match.group("m")), int(match.group("d")))
        except ValueError:
            continue
        if not (2015 <= value.year <= 2040):
            continue
        tokens.append((match.start(), match.end(), value, True))
        for index in range(match.start(), match.end()):
            masked[index] = " "
    remainder = "".join(masked)
    year_hint = next((item[2].year for item in tokens), today.year)
    for match in _MONTH_DAY.finditer(remainder):
        try:
            value = dt.date(year_hint, int(match.group("m")), int(match.group("d")))
        except ValueError:
            continue
        tokens.append((match.start(), match.end(), value, False))
    tokens.sort(key=lambda item: item[0])
    return tokens


def _time_after(text: str, position: int) -> str:
    """날짜 끝 위치 뒤에 `HH:MM까지` 가 붙었으면 'HH:MM' 으로 돌려준다."""
    match = _TIME_AFTER_DATE.match(text[position:])
    if not match:
        return ""
    return f"{int(match.group(1)):02d}:{match.group(2)}"


def _time_range_after(text: str, position: int) -> str:
    """날짜 끝 위치 뒤 같은 줄에 `HH:MM ~ HH:MM` 범위가 있으면 끝 시각을 'HH:MM' 으로 돌려준다."""
    match = _TIME_RANGE_AFTER_DATE.match(text[position:])
    if not match:
        return ""
    return f"{int(match.group(2)):02d}:{match.group(3)}"


def _find_deadline_time(text: str, end: str) -> str:
    """본문에서 마감일(end, YYYY-MM-DD)에 붙은 HH:MM 마감 시각을 찾는다.

    라이브 예(2026-12-21): 128459 `… ∼ 12. 24.(목) 17:00까지`, 128458 `'27. 2. 2.(화) 14:00까지`,
    128462 `(접수) … ∼ 2027. 1. 11.(월) 16:00까지`, 128385 `2027. 1. 8.(금), 13:00까지`.
    2026-12-22: 날짜 뒤 시간 범위(`… 12. 23.(수), 09:00 ~ 18:00` → 18:00)와, 날짜 없이 적은
    `접수마감일 18시까지`·`17:00 이후 …마감` 문형을 함께 읽는다.
    """
    try:
        want = dt.date.fromisoformat(str(end)[:10])
    except ValueError:
        return ""
    for line in str(text or "").splitlines():
        if ":" not in line:
            continue
        for _start, end_pos, value, _explicit in _date_tokens(line):
            if value != want:
                continue
            time = _time_after(line, end_pos) or _time_range_after(line, end_pos)
            if time:
                return time
    for line in str(text or "").splitlines():
        if "마감" not in line:
            continue
        hour = _DEADLINE_HOUR_UNTIL.search(line)
        if hour:
            return f"{int(hour.group(1)):02d}:00"
        clock = _DEADLINE_BEFORE_CLAUSE.search(line)
        if clock:
            return f"{int(clock.group(1)):02d}:{clock.group(2)}"
    return ""


def _round_windows(text: str) -> list[tuple[int, dt.date, dt.date]]:
    """본문의 회차별 신청기간 표 → [(회차, 시작일, 종료일), …]. 회차 이름이 없으면 빈 목록.

    128425: `제1회 | 2027. 01. 04. ∼ 2027. 01. 22.` / `제2회 | 2027. 05. 04. ∼ 2027. 05. 21.` /
    `제3회 | 2027. 09. 01. ∼ 2027. 09. 17.` 처럼 회차마다 다른 날짜가 있으면 회차 일정으로 본다.
    """
    found: dict[int, tuple[dt.date, dt.date]] = {}
    for line in str(text or "").splitlines():
        labels = list(_ROUND_LABEL.finditer(line))
        if not labels:
            continue
        tokens = _date_tokens(line)
        if len(tokens) < 2:
            continue
        for index, label in enumerate(labels):
            number = int(label.group(1) or label.group(2) or label.group(3))
            start_pos = label.end()
            stop_pos = labels[index + 1].start() if index + 1 < len(labels) else len(line)
            window = [tok for tok in tokens if start_pos <= tok[0] < stop_pos]
            if len(window) < 2:
                # 회차 이름이 줄 앞에 하나뿐인 표 행(`제1회 | 2027. 01. 04. ∼ 2027. 01. 22.`)
                if index == 0 and len(labels) == 1:
                    window = tokens
                else:
                    continue
            start_date, end_date = window[0][2], window[-1][2]
            if end_date < start_date:
                if window[-1][3]:
                    continue
                try:
                    end_date = end_date.replace(year=end_date.year + 1)
                except ValueError:
                    continue
            if number not in found or start_date < found[number][0]:
                found[number] = (start_date, end_date)
    return [(number, start, end) for number, (start, end) in sorted(found.items())]


# 통합 공고 — 여러 사업을 한 공고문에 담아 사업마다 접수 시기가 갈리는 공고 (2027-01-01 128625).
# 표 한 줄에 한 사업의 "소진 시까지"가 섞여 있어도 공고 전체를 선착순(예산 소진)으로 적지 않는다.
_UMBRELLA_TITLE = re.compile(r"통합\s*공고")
_UMBRELLA_PERIOD_ROW = re.compile(r"(?:접\s*수|신\s*청|모\s*집)\s*기\s*간")
_UMBRELLA_NOTE = "사업별 상이 — 개별 공고를 확인하세요"


def _umbrella_notice(program: dict[str, Any], text: str) -> bool:
    """통합 공고이고 사업별 접수 시기 줄이 둘 이상(날짜·시기가 다르게) 있는가 — 128625."""
    name = str(program.get("name") or "")
    body = str(text or "")
    if not _UMBRELLA_TITLE.search(name) and not _UMBRELLA_TITLE.search(body[:4000]):
        return False
    rows = {line.strip() for line in body.splitlines() if _UMBRELLA_PERIOD_ROW.search(line) and re.search(r"\d", line)}
    return len(rows) >= 2


def _first_come(program: dict[str, Any], text: str) -> bool:
    """마감일 없이 '선착순·예산 소진'으로 끝나는 공고인가 — 해설 요약·공고문 본문 앞부분만 본다."""
    haystack = f"{program.get('summary') or ''}\n{text[:4000]}"
    return bool(_FIRST_COME.search(haystack))


def _apply_status(program: dict[str, Any], period: dict[str, Any], text: str, *, today: dt.date | None = None) -> str:
    """화면 상태 — 'always'(상시 접수) · 'firstcome'(선착순·예산 소진 시까지) · 빈 값(날짜·DB 상태 그대로).

    날짜가 있는 공고는 건드리지 않는다(수집값 apply_end 가 있으면 화면이 D-day 로 센다).
    2026-12-25: 시작일이 아직 오지 않았으면(미래 시작일) `always`/`firstcome` 이 아니라 빈 값 —
    아직 접수 전인 공고를 "상시 접수"로 적으면 접수하러 가서 빈손으로 돌아온다(128512: 2027-01-04 시작 +
    "연간 계획된 예산소진 시까지"). 화면·`publish_status` 가 `recruit_status` 로 `upcoming`(접수 예정)을 고른다.
    """
    if program.get("apply_end") or period.get("end"):
        return ""
    # 통합 공고 — 사업마다 접수 시기가 달라 한 줄로 선착순·상시로 적지 않는다 (2027-01-01 128625)
    if _umbrella_notice(program, text):
        return ""
    start = str(program.get("apply_start") or period.get("start") or "")[:10]
    if start:
        day = today or (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=9)).date()
        try:
            if dt.date.fromisoformat(start) > day:
                return ""
        except ValueError:
            pass
    if period.get("always"):
        return "always"
    return "firstcome" if _first_come(program, text) else ""


def _apply_note(program: dict[str, Any], period: dict[str, Any], text: str) -> str:
    """마감 칸에 함께 보여 줄 한 줄 — '예산 소진 시까지(선착순)' 같은 원문 표기."""
    if not (program.get("apply_end") or period.get("end")) and _umbrella_notice(program, text):
        return _UMBRELLA_NOTE
    if period.get("note"):
        return str(period["note"])
    if not (program.get("apply_end") or period.get("end")) and _first_come(program, text):
        return "예산 소진 시까지(선착순)"
    return ""

def _pick_period(program: dict[str, Any], lines: list[str], evidence: list[str]) -> dict[str, Any]:
    """공고문에서 신청기간을 읽는다. API 에 시작·마감이 다 있으면 빈 dict(API 값을 그대로 둔다)."""
    if program.get("apply_start") and program.get("apply_end"):
        return {}
    found: list[tuple[int, dict[str, Any], str]] = []
    notice_date = _notice_date_of(program, lines)
    for line in lines:
        stripped = _BULLET.sub("", line).strip()
        match = _PERIOD_LABEL.match(stripped)
        if not match:
            continue
        parsed = _parse_period(match.group("body")[:140], notice_date=notice_date)
        if not parsed:
            continue
        score = (2 if parsed.get("start") else 0) + (2 if parsed.get("end") else 0) + (1 if parsed.get("always") else 0)
        found.append((score, parsed, line))
    if not found:
        # 2026-12-20: 라벨 줄 없이 월별 일정 표만 있는 공고(128463 벤처나라 — `온라인신청 | 01.04.~ 01.08. | …`)
        # 2026-12-31: `□ 접수 시기` 절에 날짜별 접수 개시일만 적은 공고(128599 소상공인 정책자금)
        return _pick_monthly_schedule(lines, evidence, program) or _pick_receipt_start(lines, evidence, program) or {}
    best = max(found, key=lambda item: (item[0], -len(item[2])))
    # 날짜가 없어도 `상시` 만 적은 라벨(128443 `신청기간 상시`)은 버리지 않는다 (2026-12-22)
    if not (best[1].get("start") or best[1].get("end") or best[1].get("always")):
        return _pick_monthly_schedule(lines, evidence, program) or _pick_receipt_start(lines, evidence, program) or {}
    evidence.append(_clip(best[2], 120))
    return dict(best[1])


# ── `접수 시기` 절 — 날짜별 접수 개시일만 적은 공고 (2026-12-31 · 128599) ─────────────
# 128599 소상공인 정책자금: 기업마당 API 기간 칸이 비어 `기간 확인` 배지가 달렸고,
# `신청기간` 같은 라벨 줄도 없다. 공고문에는
#   □ 접수 시기
#   ◦ 대리대출 1월 4일, 직접대출 1월 11일 접수 개시
#   * 단, 성장촉진자금은 1월 26일 접수 개시
# 처럼 **시작일만** 적혀 있다. 이 절에서 `… 접수 개시` 줄의 날짜 중 가장 이른 날을 시작일로 쓰고
# 자금별 개시일은 apply_note 로 남긴다. 끝 날짜는 원문에 없으니 비워 둔다 — 지어내지 않는다.
_RECEIPT_SECTION_HEAD = re.compile(r"^[□■▣◈●○◯❍◎]\s*접\s*수\s*시\s*기")
_RECEIPT_SECTION_END = re.compile(r"^[□■▣◈●○◯❍◎]\s*\S")
_RECEIPT_START_LINE = re.compile(r"접수\s*(?:개시|시작)")
_KOREAN_DAY = re.compile(r"(?<![\d.])(\d{1,2})\s*월\s*(\d{1,2})\s*일")


def _pick_receipt_start(lines: list[str], evidence: list[str], program: dict[str, Any] | None = None) -> dict[str, Any] | None:
    """`□ 접수 시기` 절의 `○ … 1월 4일 접수 개시` 줄에서 가장 이른 시작일을 읽는다 (2026-12-31 128599)."""
    notice_date = _notice_date_of(program or {}, lines)
    today_kst = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=9)).date()
    try:
        base = dt.date.fromisoformat(notice_date) if notice_date else today_kst
    except ValueError:
        base = today_kst
    for index, line in enumerate(lines):
        if not _RECEIPT_SECTION_HEAD.match(line):
            continue
        found: dict[dt.date, str] = {}
        matched_row: str | None = None
        for row in lines[index + 1 : index + 6]:
            if _RECEIPT_SECTION_END.match(row):
                break
            if not _RECEIPT_START_LINE.search(row):
                continue
            before = len(found)
            body = _BULLET.sub("", row).strip()
            for part in re.split(r"[,、/]", body):
                match = _KOREAN_DAY.search(part)
                if not match:
                    continue
                try:
                    value = dt.date(base.year, int(match.group(1)), int(match.group(2)))
                except ValueError:
                    continue
                if value < base - dt.timedelta(days=30):
                    try:
                        value = value.replace(year=base.year + 1)
                    except ValueError:
                        continue
                if not (base - dt.timedelta(days=30) <= value <= base + dt.timedelta(days=400)):
                    continue
                label = part[: match.start()].strip(" :-–—*·,").strip()
                label = re.sub(r"(?:은|는|이|가)$", "", label).strip()
                if len(label) > 20:
                    label = ""
                found.setdefault(value, label)
            if len(found) > before and matched_row is None:
                matched_row = row
        if not found:
            continue
        earliest = min(found)
        parts = [f"{found[value]} {value.month}/{value.day}" if found[value] else f"{value.month}/{value.day}" for value in sorted(found)]
        evidence.append(_clip(matched_row or line, 120))
        return {"start": earliest.isoformat(), "note": " · ".join(parts) + " 접수 개시"}
    return None


# 공고일 — 공고문 앞머리에 홀로 적힌 날짜(`2026년 12월 24일`) 또는 수집된 날짜
_NOTICE_DATE_LINE = re.compile(
    r"^\s*(?:공고일|게시일|등록일)?\s*[:：]?\s*"
    r"(20\d{2})\s*[.년/-]\s*(\d{1,2})\s*[.월/-]\s*(\d{1,2})\s*일?\s*(?:공고|기준|현재)?\s*$"
)
# "공고일로부터 ~ 2027.11.30."처럼 시작일을 공고일로 적은 기간 문구 (2026-12-29 128561)
_FROM_NOTICE_DATE = re.compile(r"공고일\s*(?:로부터|부터)")


def _notice_date_of(program: dict[str, Any], lines: list[str]) -> str | None:
    """공고일 — 공고문 앞머리의 날짜 우선, 없으면 원문 수정일·기업마당 등록일."""
    for line in lines[:60]:
        match = _NOTICE_DATE_LINE.match(line)
        if not match:
            continue
        try:
            return dt.date(*(int(part) for part in match.groups())).isoformat()
        except ValueError:
            continue
    extra = program.get("extra") if isinstance(program.get("extra"), dict) else {}
    for value in (program.get("updated_at"), extra.get("registered_at")):
        text = str(value or "").strip()[:10].replace(".", "-").replace("/", "-")
        try:
            return dt.date.fromisoformat(text).isoformat()
        except ValueError:
            continue
    return None


def _parse_period(body: str, *, notice_date: str | None = None) -> dict[str, Any]:
    """'‘26. 10. 23.(금) ~ 12. 24.(목) (연중 수시)' → start/end/always/deadline_time."""
    text = _SPACES.sub(" ", str(body or "")).strip()
    always = bool(_ALWAYS_PHRASE.search(text))
    tokens = _date_tokens(text)
    if not tokens:
        # 2026-12-22: 날짜 없이 `신청기간 : 상시` 만 적은 공고(128443, 교통안전공단 미활용특허) —
        # 상시 문구가 있어도 날짜가 없으면 빈 dict 로 버려져 `기간 확인` 배지가 달렸다.
        # 상시만 담아 돌려주면 `_apply_status` 가 status='always' 로 바꾼다.
        if always:
            return {"always": True, "note": "상시 접수"}
        return {}
    result: dict[str, Any] = {}
    if len(tokens) >= 2:
        start, end = tokens[0][2], tokens[-1][2]
        if end < start:
            if not tokens[-1][3]:
                try:
                    end = end.replace(year=end.year + 1)
                except ValueError:
                    return {}
            else:
                return {}
        result["start"] = start.isoformat()
        result["end"] = end.isoformat()
        # 마감 시각 — 마지막 날짜에 붙은 HH:MM까지 (예: `12. 24.(목) 17:00까지`)
        time = _time_after(text, tokens[-1][1])
        if time:
            result["deadline_time"] = time
    else:
        position, end_pos, value, _explicit = tokens[0]
        before = text[:position]
        # '~ 2026. 12. 31.' 처럼 날짜 앞에 범위 기호만 있으면 마감일
        if _RANGE_MARK.search(before):
            result["end"] = value.isoformat()
            time = _time_after(text, end_pos)
            if time:
                result["deadline_time"] = time
        else:
            result["start"] = value.isoformat()
    if notice_date and not result.get("start") and result.get("end") and _FROM_NOTICE_DATE.search(text):
        # "공고일로부터 ~ 2027.11.30." — 시작일은 공고일이다 (2026-12-29 128561)
        if notice_date <= result["end"]:
            result["start"] = notice_date
    if always and not result.get("end"):
        result["always"] = True
        if "소진" in text:
            result["note"] = "예산 소진 시까지"
        elif "충원" in text:
            result["note"] = "모집 인원 충원 시까지"
        elif "상시" in text:
            result["note"] = "상시 접수"
        elif "수시" in text or "연중" in text:
            result["note"] = "연중 수시"
    elif always and result.get("end"):
        # 끝 날짜가 있어도 "사업비 소진 시까지 상시 접수"처럼 병기한 문구는 그대로 남긴다 (2026-12-29 128561)
        phrase = re.search(r"[\(（]\s*([^\)（]{2,30}?소진[^\)（]{0,20})\s*[\)）]", text)
        if phrase:
            result["note"] = _SPACES.sub(" ", phrase.group(1)).strip()
        elif "소진" in text:
            result["note"] = "예산 소진 시까지"
        elif "상시" in text:
            result["note"] = "상시 접수"
    return result


# 월별 일정 표의 한 회차 — `01.04.~ 01.08.` (苹은 `01.04 ~ 01.08`)
_MONTHLY_RANGE = re.compile(
    r"(?<!\d)(\d{1,2})\s*\.\s*(\d{1,2})\s*\.?\s*[~∼〜]\s*(\d{1,2})\s*\.\s*(\d{1,2})\s*\.?(?!\d)"
)
_YEAR_IN_LINE = re.compile(r"(20\d{2})\s*년")
# 회차 표 — `1차 (1.11.~1.20.) | 2차 (4.5.~4.9.) …` 앞줄 머리글에 `접수일정` 이 있다 (2026-12-29 128547)
_SCHEDULE_HEADER = re.compile(r"접수\s*일정|신청\s*기간|접수\s*기간")
_ROUND_MARK = re.compile(r"\d+\s*차\s*\(")
_ROUND_ITEM = re.compile(r"(\d+)\s*차\s*\(\s*([^)]{2,40}?)\s*\)")


def _round_note(line: str) -> str:
    """`1차 (1.11.~1.20.) | 2차 (…)` → `1회차 1.11~1.20 · 2회차 4.5~4.9 · …` (2026-12-29 128547)."""
    parts: list[str] = []
    for number, span in _ROUND_ITEM.findall(line):
        text = re.sub(r"\s+", "", span).replace(".~", "~").strip(".")
        if text:
            parts.append(f"{int(number)}회차 {text}")
    return " · ".join(parts)


def _pick_monthly_schedule(lines: list[str], evidence: list[str], program: dict[str, Any] | None = None) -> dict[str, Any] | None:
    """월별 지정·접수 일정 표에서 **오늘 이후 가장 이른 회차**를 골라 신청기간으로 돌려준다 (2026-12-20).

    128463 벤처나라: `온라인신청 | | 01.04.~ 01.08. | | | 02.01.~ 02.05. | …` 줄이 월별 회차를 담고 있는데
    `신청기간:` 같은 라벨 줄이 없어 기간을 못 잎었다. 연도는 같은 줄·앞 줄의 `2027년` 에서 읽고,
    연도가 없으면 공고명의 연도·올해를 쓰며(이미 지났으면 내년), 이미 끝난 회차는 건너뛴다.
    """
    today = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=9)).date()
    title_year = None
    title = str((program or {}).get("name") or "")
    m = _YEAR_IN_LINE.search(title)
    if m:
        title_year = int(m.group(1))
    for index, line in enumerate(lines):
        if not _MONTHLY_RANGE.search(line):
            continue
        # 일정 표의 줄만 — 신청·접수·심사 같은 일정 낱말이 있는 줄(예: `온라인신청 | 01.04.~ 01.08.`)
        if not re.search(r"신청|접수|모집|심사|일정", line):
            # 2026-12-29 128547: `1차 (1.11.~1.20.) | 2차 (…)` 회차 줄은 앞 머리글(`자금명 | 지원 규모 | 접수일정`)에만
            # 일정 낱말이 있다 — 회차 표식이 있고 앞 1~2줄이 접수·신청 일정 머리글이면 회차 표로 인정한다.
            header = " ".join(lines[max(0, index - 2): index])
            if not (_ROUND_MARK.search(line) and _SCHEDULE_HEADER.search(header)):
                continue
        nearby_year = None
        for back in (index, index - 1, index - 2, index - 3, index - 4):
            if back < 0:
                break
            m = _YEAR_IN_LINE.search(lines[back])
            if m:
                nearby_year = int(m.group(1))
                break
        # 앞줄의 해가 다른 해일 수 있다 — 128547 은 앞줄의 `2026년`(제외 조건 문장)을 먼저 보고 2027년 회차를 놓쳤다.
        # 가까운 해 → 제목의 해 → (둘 다 없으면) 올해·내년 순으로, 오늘 이후 회차가 있는 해를 골라 쓴다.
        candidates: list[int] = []
        for candidate in (
            nearby_year,
            title_year,
            None if title_year else today.year,
            None if title_year else today.year + 1,
        ):
            if candidate and candidate not in candidates:
                candidates.append(candidate)

        def windows_of(year: int) -> list[tuple[dt.date, dt.date]]:
            out: list[tuple[dt.date, dt.date]] = []
            for match in _MONTHLY_RANGE.finditer(line):
                m1, d1, m2, d2 = (int(part) for part in match.groups())
                try:
                    start = dt.date(year, m1, d1)
                    end = dt.date(year, m2, d2)
                except ValueError:
                    continue
                if end < start:
                    try:
                        end = end.replace(year=year + 1)
                    except ValueError:
                        continue
                out.append((start, end))
            return out

        upcoming: list[tuple[dt.date, dt.date]] = []
        for candidate_year in candidates:
            upcoming = sorted((start, end) for start, end in windows_of(candidate_year) if end >= today)
            if upcoming:
                break
        if not upcoming:
            continue
        start, end = upcoming[0]
        evidence.append(_clip(line, 120))
        result = {"start": start.isoformat(), "end": end.isoformat()}
        note = _round_note(line)
        if note:
            result["note"] = note
        return result
    return None


# 접수기간 줄에 시작일만 적힌 공고 — 문서의 더 넓은 공모기간 시작일로 채운다 (2026-12-23 128322)
_RECEIPT_PERIOD_LABEL = re.compile(r"(?:접수|신청)\s*기간")
_ANNOUNCE_PERIOD_LABEL = re.compile(r"(?:공모|모집|사업\s*공고)\s*기간")


def _wider_announcement_start(text: str, start: str, end: str) -> str | None:
    """접수기간 줄에 시작일만 있고 공모기간 줄이 더 넓게 있으면 그 시작일 — 없으면 None.

    2026-12-23 128322 인천 예비마을기업: 기업마당 신청기간 칸이 `2026.12.21 ~ 2026.12.23` 인데,
    공고문은 `◯ 공모기간 : 2026. 12. 9.(수) ~ 2026. 12. 23.(수) [14일]` 이고
    `◯ 접수기간 : 2026. 12. 21.(월)` 은 시작일만 적었다. 끝이 같은 end 이고 시작이 더 이른
    공모기간 줄이 있으면 그 시작을 카드 기간의 시작으로 쓴다.
    """
    try:
        want_start, want_end = dt.date.fromisoformat(start), dt.date.fromisoformat(end)
    except ValueError:
        return None
    single_start = False
    wider: str | None = None
    for line in str(text or "").splitlines():
        if _RECEIPT_PERIOD_LABEL.search(line):
            tokens = _date_tokens(line)
            if len(tokens) == 1 and tokens[0][2] == want_start:
                single_start = True
        if _ANNOUNCE_PERIOD_LABEL.search(line):
            tokens = _date_tokens(line)
            if len(tokens) >= 2 and tokens[-1][2] == want_end and tokens[0][2] < want_start:
                wider = tokens[0][2].isoformat()
    return wider if single_start else None


def dedupe_apply_note_text(note: object) -> str:
    """`17:00 마감 · 17:00 마감` → `17:00 마감` — 같은 조각이 두 번 붙은 기간 한 줄을 하나로 (2027-01-02).

    규칙 가공의 `normalize_period` 가 매번 `HH:MM 마감` 을 덧붙여 기존 공고 40건(활성 31)에 같은 말이
    두 번 남았다. 조각을 띄어쓰기만 빼고 견주어 같은 것은 처음 하나만 남긴다.
    """
    text = str(note or "").strip()
    if "·" not in text:
        return text
    kept: list[str] = []
    seen: set[str] = set()
    for part in (piece.strip() for piece in re.split(r"\s*·\s*", text)):
        key = re.sub(r"\s+", "", part)
        if not key or key in seen:
            continue
        seen.add(key)
        kept.append(part)
    return " · ".join(kept)


# 오늘(KST)로부터 이만큼(일)을 넘게 떨어진 마감일은 원문 기간과 대조한다 (2027-01-02 · 128631)
_FAR_APPLY_END_DAYS = 366


def far_apply_end(apply_end: object, *, today: dt.date | None = None) -> bool:
    """`apply_end` 가 오늘(KST)로부터 1년을 넘게 떨어진 값인가."""
    end = str(apply_end or "").strip()[:10]
    if not end:
        return False
    try:
        end_date = dt.date.fromisoformat(end)
    except ValueError:
        return True
    base = today or (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=9)).date()
    return (end_date - base).days > _FAR_APPLY_END_DAYS


def _guard_far_apply_end(guide: dict[str, Any], text: str) -> None:
    """1년 넘게 먼 마감일·뒤집힌 기간을 원문의 `신청기간` 줄과 대조해 바로잡거나 경고를 남긴다.

    2027-01-02 128631: 공고문은 `’27. 1. 6. ~ 1. 20.` 인데 `apply_end` 가 `2028-01-20` 으로 들어와
    헤더·FAQ·llms 는 "2027년 1월 6일부터 2028년 1월 20일까지"로, 같은 화면 해설은 "1월 6일부터 20일까지"로
    서로 다른 말을 했다. 원문에서 기간을 다시 읽을 수 있고 그 값이 정상이면 그 값으로 고치고,
    아니면 `apply_warning` 을 남긴다(값을 지어내지 않는다).
    """
    end = str(guide.get("apply_end") or "").strip()[:10]
    start = str(guide.get("apply_start") or "").strip()[:10]
    if not end:
        return
    too_far = far_apply_end(end)
    flipped = bool(start and end < start)
    if not (too_far or flipped):
        return
    parsed_start, parsed_end = "", ""
    if text:
        period = _pick_period({}, _lines(text), [])
        parsed_start = str(period.get("start") or "")[:10]
        parsed_end = str(period.get("end") or "")[:10]
    if parsed_end and parsed_end == end and not flipped:
        # 공고문의 기간이 저장값과 같다 — 먼 날짜여도 원문이 그렇게 말하므로 경고하지 않는다
        return
    if (
        parsed_end
        and parsed_end != end
        and not far_apply_end(parsed_end)
        and (not parsed_start or parsed_end >= parsed_start)
        and _within_one_year(end, parsed_end)
    ):
        # 연도만 한 해 어긋난 값(2028-01-20 ↔ 2027-01-20)만 원문 기간으로 바로잡는다.
        # 2099 처럼 훨씬 먼 값은 지어낸 규칙으로 덮지 않고 경고만 남긴다.
        guide["apply_end"] = parsed_end
        if parsed_start:
            guide["apply_start"] = parsed_start
        elif start and parsed_end < start:
            guide["apply_start"] = ""
        guide["apply_warning"] = f"apply_end {end} → {parsed_end} (원문 신청기간 문구로 교정)"
        return
    guide["apply_warning"] = f"apply_end {end} — 오늘로부터 1년 넘게 떨어져 원문 확인 필요"


def _within_one_year(first: str, second: str) -> bool:
    """두 날짜(YYYY-MM-DD)가 1년 안쪽으로만 어긋나는가 — 연도 오기의 범위."""
    try:
        gap = (dt.date.fromisoformat(first) - dt.date.fromisoformat(second)).days
    except ValueError:
        return False
    return abs(gap) <= 366


def normalize_period(guide: dict[str, Any], *, text: str = "") -> dict[str, Any]:
    """신청기간 표기를 바로잡는다 — 같은 날 하나(소진 시까지) · 회차 합산 기간 · 마감 시각.

    2026-12-20 ① 128390 식품진흥원: API 가 2027-01-04~2027-01-04 로 와 카드·FAQ 가 "2027년 1월 4일부터
    1월 4일까지"라고 읽혔다 — 공고문·해설은 `지원금 소진 시까지`. 종료일을 비우고 firstcome 으로 바꿔 덮는다.

    2026-12-21 ② 128425 우수조달공동상표: API 신청기간이 2027-01-04~2027-09-17(3회차 합산)으로 와 카드·FAQ 가
    그대로 읽혔다 — 공고문은 제1회 1.4~22 · 제2회 5.4~21 · 제3회 9.1~17. 기간이 120일 넘게 벌어졌고 본문에
    회차 일정이 있으면 오늘 이후 가장 이른 회차를 대표 기간으로 잡고, 전체 회차는 apply_note 에 남긴다.

    2026-12-21 ③ 공고문에 `12. 24.(목) 17:00까지` 같은 마감 시각이 있으면 deadline_time 에 넣고
    apply_note 에 `17:00 마감` 을 남긴다 (apply_end 는 date 칸이라 시각을 넣지 않는다).
    """
    start = str(guide.get("apply_start") or "").strip()[:10]
    end = str(guide.get("apply_end") or "").strip()[:10]
    haystack = "\n".join(
        [str(guide.get("guide_text") or ""), str(guide.get("attachment_summary") or ""), str(text or "")]
    )
    if start and start == end:
        if not re.search(r"소진\s*시\s*까지", haystack):
            return guide
        guide["apply_end"] = ""
        guide["apply_status"] = "firstcome"
        guide["apply_note"] = "예산 소진 시까지(선착순)"
        return guide

    notes: list[str] = []
    # ④ 접수기간 줄이 시작일만 적어 카드가 좁아진 공고 — 문서의 더 넓은 공모기간 시작일 (2026-12-23 128322)
    if start and end and start < end:
        wider = _wider_announcement_start(text or "", start, end)
        if wider:
            guide["apply_start"] = wider
            start = wider
            notes.append(f"공모기간 시작일 {wider} 반영")
    # ② 회차 합산 기간 — 120일 초과 & 본문에 회차별 일정표
    if start and end:
        try:
            span = (dt.date.fromisoformat(end) - dt.date.fromisoformat(start)).days
        except ValueError:
            span = 0
        if span > _ROUND_SPAN_DAYS:
            rounds = _round_windows(text or "")
            if len(rounds) >= 2:
                today = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=9)).date()
                upcoming = [item for item in rounds if item[2] >= today]
                _pick_round, pick_start, pick_end = upcoming[0] if upcoming else rounds[-1]
                guide["apply_start"] = pick_start.isoformat()
                guide["apply_end"] = pick_end.isoformat()
                guide["apply_rounds"] = [
                    {"round": number, "start": r_start.isoformat(), "end": r_end.isoformat()}
                    for number, r_start, r_end in rounds
                ]
                notes.append(
                    ", ".join(f"{number}회차 {r_start.isoformat()}~{r_end.isoformat()}" for number, r_start, r_end in rounds)
                )

    # ③ 마감 시각 — 지금 마감일(end)에 붙은 HH:MM
    end = str(guide.get("apply_end") or "").strip()[:10]
    if end and text:
        time = _find_deadline_time(text, end)
        if time:
            guide["deadline_time"] = time
            notes.append(f"{time} 마감")
    if notes:
        existing = dedupe_apply_note_text(guide.get("apply_note"))
        guide["apply_note"] = dedupe_apply_note_text(" · ".join(([existing] if existing else []) + notes))
    elif guide.get("apply_note"):
        guide["apply_note"] = dedupe_apply_note_text(guide.get("apply_note"))
    # 2027-01-02: 1년 넘게 먼 마감일·뒤집힌 기간 — 원문 기간 문구와 대조해 교정하거나 경고를 남긴다 (128631)
    _guard_far_apply_end(guide, text or "")
    return guide


def _pick_targets(sections, lines: list[str]) -> list[str]:
    def clean(line: str) -> str:
        return _clean_target_text(_strip_target_label(_drop_row_label(line)))

    out = [clean(line) for line in _section_lines(sections, "자격") if _is_target_line(line)]
    if not out:
        for line in _bullets(lines):
            if _is_target_line(line) and len(line) <= 110:
                out.append(clean(line))
    # 제목·서명·조문 조각은 대상이 아니다 — "사업 참여 소상공인 2차 통합 공고",
    # "소상공인시장진흥공단 이사장", "소상공인기본법｣"(2026-12-03 라이브 확인)
    out = [item for item in out if item and not _is_target_fragment(item)]
    return [_clip(item, 150) for item in _dedupe(out)[:6]]


# 첨부 파일 이름 — 확장자가 붙은 낱말(`2026년 12월 … 계획.hwpx`). `*.pdf` 처럼 확장자만 적은 안내는 잡지 않는다.
_ATTACH_FILE = re.compile(
    r"(?:^|[\s\]])[A-Za-z0-9가-힣()\]\[_-]{2,}\.(?:hwp|hwpx|hml|pdf|docx?|xlsx?|pptx?|zip|alz|7z|rar)\b",
    re.I,
)
# 다른 칸의 라벨이 앞에 붙은 줄 — 지원 대상 칸에 서류 목록·개요·신청방법이 섞이던 자리(2026-12-07)
_OTHER_FIELDS = (
    r"(?:지원\s*내용|지원\s*조건|지원\s*기준|사업\s*개요|사업\s*목적|신청\s*방법|지급\s*방법"
    r"|평가\s*방법|사업\s*비|지원\s*규모|지원\s*한도|지원\s*혜택|문의\s*처|접수\s*처)"
)
_OTHER_FIELD_LABEL = re.compile(
    r"^(?:구비|제출|첨부|신청|필요|준비|청구)\s*서류\s*(?:[:：—]|$)|^" + _OTHER_FIELDS + r"\s*[:：—]"
)
# 서류 목록에서만 쓰는 규칙 — `제출서류 : …` 는 서류를 나열한 줄일 수 있어 건드리지 않는다
_OTHER_FIELD_ONLY = re.compile(r"^" + _OTHER_FIELDS + r"\s*[:：—]")

# 연락처·목록 머리 — 지원 대상 칸에 올리면 안 되는 모양 (2026-12-14)
#  라이브 127845: "법률 부문 : 상가임대차 분쟁, 불공정 거래, … 이메일 접수 (cabeceo@kfme.or.kr)"
#  → 상담 분야 목록에 담당자 이메일까지 붙은 값이라 '지원 대상'이 아니다. 같은 문장이 요약·JSON-LD 로도 나갔다.
_CONTACT = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+|https?://|0\d{1,2}[-)\s]?\d{3,4}[-\s]?\d{4}")
_LIST_HEAD = re.compile(r"^\s*[가-힣A-Za-z()·\s]{1,20}?(?:부문|분야|항목|과제|유형)\s*[:：]")
_RECEIPT_TAIL = re.compile(r"(?:이메일|우편|방문|온라인|팩스)\s*접수\s*(?:\(|$)")

# 지원 대상 줄 앞에 붙은 라벨 — "사 업 명 : …", "지원자격 : …", "지원 대상․상품 : ｢ 소상공인기본법｣".
# 2026-12-06 라이브: 공개 105건 중 24건의 지원 대상 첫 줄이 값이 아니라 라벨 조각이었다.
_TARGET_LABEL = re.compile(
    r"^\s*(?:사\s*업\s*명|지\s*원\s*대\s*상(?:\s*[·ㆍㆍ․]\s*[가-하]{1,4})?|지원\s*자격|신청\s*자격|신청\s*대상|지원\s*대상자|대\s*상|자\s*격)\s*[:：]\s*(.*)$"
)


def _strip_target_label(text: str) -> str:
    """'지원 대상 : …' 라벨을 떼고 값만 남긴다. 값이 라벨 조각뿐이면 빈 문자열."""
    value = str(text or "").strip()
    match = _TARGET_LABEL.match(value)
    if not match:
        return value
    rest = re.sub(r"^[\s｢「\[]+", "", match.group(1)).strip()
    # 값이 없는 라벨("사 업 명 :")이나 괄호 속 법령 이름만 남은 조각은 버린다
    if len(rest) < 6:
        return ""
    if re.fullmatch(r"[「｢『【\[][^」｣』\])】]{2,60}[」｣』】\]]", rest):
        return ""
    return rest


def _clean_target_text(text: str) -> str:
    """표 머리('구 분 | 내 용')가 앞에 붙은 줄에서 대상 문장만 남긴다.

    PDF 표를 글자로 풀면 '사업 공통사항 구 분 — 내 용 소상공인 기준 · 신청일 기준 …' 처럼
    머리·라벨이 한 줄에 섞인다. 머리 뒤 칸 중 가장 긴 칸(설명)을 쓴다.
    """
    if re.search(r"구\s*분", text) and re.search(r"내\s*용", text):
        tail = re.split(r"내\s*용", text, maxsplit=1)[1]
        tail = re.sub(r"^[\s—·:]+", "", tail)
        cells = [cell.strip(" ·—") for cell in re.split(r"\s*[·∙]\s*", tail) if cell.strip(" ·—")]
        best = max(cells, key=len) if cells else ""
        if len(best) >= 10:
            text = best
    return text.strip()


def _is_target_fragment(text: str) -> bool:
    """지원 대상 칸에 올리면 안 되는 조각 — 제목 꼬리·서명·조문·표 숫자·첨부 파일명. (2026-12-03, 2026-12-07)"""
    t = text.strip()
    if not t:
        return True
    # 첨부 파일명이 대상으로 올라오던 자리 — "[공고문]…hwp] 『2026년 …』", "[[공고문 및 서식]… .hwpx] 2026년 …"
    if _ATTACH_FILE.search(t):
        return True
    # 대괄호 짝이 안 맞는 조각 — 파일명 머리를 자르다 남은 `[[…]`
    if t.count("[") != t.count("]") or t.lstrip().startswith("[["):
        return True
    # 다른 칸의 라벨이 앞에 붙은 줄 — "구비서류 — …", "지원내용 : …"
    if _OTHER_FIELD_LABEL.match(t):
        return True
    # 표의 절차 흐름 줄 — "기업체 ↔ 관내 협약은행 — 구미시(문자메시지)" (2026-12-07)
    if re.search(r"[↔→]", t) and not re.search(r"대상|자격", t):
        return True
    if _SIGNATURE.search(t) or _NOTICE_NO.search(t):
        return True
    if t.endswith(_TITLE_TAIL) and len(t) <= 60:
        return True
    # 「소상공인기본법」 처럼 괄호 안 이름만 남은 조각 (여는 괄호로 시작해야 한다)
    if re.fullmatch(r"[「｢『【\[][^」｣』\])】]{2,60}[」｣』】\]]", t):
        return True
    # 조문 조각 — "제2조및같은 법시행령제3조의소상공인"
    if re.match(r"^제\s?\d+\s?조", t):
        return True
    # 표 숫자 꼬리 — "…지원하는 자금 1,000 8쪽", "…자금 260 22쪽 합 계 36,820 -"
    if re.search(r"\d[\d,]*\s*\d{1,2}\s*쪽$", t):
        return True
    if re.search(r"\d{1,3}\s*쪽", t) and len(re.findall(r"\d[\d,]{2,}", t)) >= 2:
        return True
    # 조사로 끊긴 조각 — "매출감소 … 겪는 소상공인을", "… 받은 소상공인의 성장을"
    if re.search(r"(?:을|를|의|에|에서|으로|로|와|과|및|하며|하고|그리고)$", t):
        return True
    # 연락처가 붙은 줄 — 대상이 아니라 접수 안내다 (2026-12-14)
    # 라이브 127845: "법률 부문 : 상가임대차 분쟁, … 이메일 접수 (cabeceo@kfme.or.kr)" 가 지원 대상으로 나갔다.
    if _CONTACT.search(t):
        return True
    # 상담·접수 **분야 목록** — "법률 부문 : …", "상담 분야 : …". 항목 이름이 앞에 붙은 줄은 대상 문장이 아니다
    if _LIST_HEAD.match(t) or _RECEIPT_TAIL.search(t):
        return True
    if t.count("」") + t.count("｣") > t.count("「") + t.count("｢"):
        return True
    return False


def _is_target_line(text: str) -> bool:
    if len(text) < 8 or _is_label(text) or _looks_like_meta(text):
        return False
    if re.search(r"공고합니다|안내드립니다|알려드립니다|모집합니다|추진합니다|붙임", text):
        return False
    return any(word in text for word in ("대상", "자격", "기업", "사업자", "소상공인", "이하", "업력", "예비창업"))


def _looks_like_meta(text: str) -> bool:
    """대상이 아닌 표 항목(지원규모·모집기간·접수처 …)을 걸러 낸다."""
    head = text[:10].replace(" ", "").lstrip("(（[")
    return head.startswith(
        (
            "지원규모", "모집기간", "신청기간", "지원기간", "사업기간", "접수기간", "지원방법",
            "선정방법", "문의처", "접수처", "융자한도", "지원한도", "융자규모", "지원조건",
            # 다른 칸의 라벨이 그대로 붙어 온 줄 — 지원 대상 칸에 서류·개요·신청방법이 섞이던 자리(2026-12-07)
            "구비서류", "제출서류", "첨부서류", "신청서류", "필요서류", "준비서류", "지원내용",
            "사업개요", "사업목적", "신청방법", "지급방법", "사업비", "평가방법", "지원혜택",
        )
    )


def _drop_row_label(text: str) -> str:
    """표에서 '정의 — …', '지원대상 — …' 처럼 붙은 라벨을 떼어 문장만 남긴다."""
    match = re.match(r"^(?:정의|기준일|기준|대상|자격|구분|내용|비고|요건|지원대상|신청자격)\s*—\s*(.+)$", text)
    return match.group(1).strip() if match else text


def _pick_exclusions(sections, lines: list[str]) -> list[str]:
    keyword = ("제외", "제한", "불가", "불이익", "참여 제한", "지원 대상이 아", "선정취소", "선정 취소", "신청할 수 없")
    # '참여제한' 같은 구획 제목 아래 줄은 그 자체가 제외 조건이다
    out = [line for line in _section_lines(sections, "제외") if len(line) >= 4]
    if not out:
        out = [line for line in _bullets(lines) if any(word in line for word in keyword) and len(line) <= 180]
    # 공고 '변경' 안내(규정 완화·시행일 변경)는 제외 조건이 아니다
    out = [line for line in out if not re.search(r"완화|변경\s*시행일|변경\s*공고|추가\s*공고", line)]
    # 제외 구획에 섞여 들어온 수행기관 안내·연락처·머리표를 걷어 낸다 (2026-12-03)
    out = [line for line in out if not _is_not_exclusion(line, keyword)]
    out = [_clean_target_text(line) for line in out]
    return [_clip(item, 150) for item in _dedupe(out)[:8]]


def _is_not_exclusion(text: str, keyword: tuple[str, ...]) -> bool:
    """제외 조건이 아닌 줄 — 전화번호, 수행기관 소개, 계약 안내, 짧은 머리표.

    라이브(2026-12-03) 지원제외 칸에 '한진 — 02-728-5526, 5899', '수행기관 현황',
    '운영방식' 이 올라가 사장님이 조건으로 오해했다.
    """
    t = text.strip()
    if _PHONE.search(t):
        return True
    if any(word in t for word in ("문의", "안내드립니다", "참고하시기")):
        return True
    if t.startswith(("수행기관", "운영방식", "계약사항", "협약", "최종 선정", "세부 지원")):
        return True
    if t.endswith("현황") and len(t) <= 20:
        return True
    # 술어 없이 짧은 머리표(운영방식·수행기관 현황)는 조건이 아니다
    if len(t) <= 8 and not any(word in t for word in keyword):
        return True
    return False


def _pick_documents(sections, lines: list[str]) -> list[str]:
    # `(제출서류)` 라벨이 붙은 줄을 가장 먼저 믿는다 — 공고문이 실제 서류를 나열한 자리다.
    # 2026-12-06 라이브: 4차 온라인 홍보 공고의 `◦ (제출서류) 사업자등록증명원, …` 줄은 빠지고
    # 유의사항("제출 방식 · 허위 기재 시 취소 · 미제출 시 제외 · 중복지원 제한")이 체크리스트를 채웠다.
    out: list[str] = []
    for line in _bullets(lines):
        if not _DOC_LABEL.search(line):
            continue
        body = _DOC_LABEL.split(line, maxsplit=1)[-1]
        parts = [part.strip(" .·") for part in re.split(r"[,、]", body)]
        names = [
            part
            for part in parts
            if len(part) >= 3 and _is_document_name(part) and not _DOC_CAUTION.search(part)
        ]
        if len(names) >= 2:
            out.extend(names)
        elif _is_document_name(line) and not _DOC_CAUTION.search(line):
            out.append(line)
    for line in _section_lines(sections, "서류"):
        if _DOC_CAUTION.search(line):
            continue
        if _is_document_name(line) and len(line) <= 110:
            out.append(line)
    if not out:
        for line in _bullets(lines):
            if _DOC_CAUTION.search(line):
                continue
            if _is_document_name(line) and 4 <= len(line) <= 90 and not _looks_like_schedule(line):
                out.append(line)
    cleaned = []
    for item in out:
        value = re.sub(r"^[□○●◻\s]+", "", item).strip()
        value = re.sub(r"^\((?:제출서류|서류|구비서류)\)\s*", "", value).strip()
        value = re.sub(r"\[(?:서식|별첨|붙임)\s*\d*\]\s*", "", value).strip()
        if not value or len(value) < 3 or _is_label(value):
            continue
        # 머리말("구비서류")·서식 입력칸·조건문은 체크리스트 항목이 아니다(2026-12-07)
        if _DOC_HEADER.match(value) or _DOC_FIELD_ROW.match(value):
            continue
        if len(value) >= 40 and _DOC_SENTENCE.search(value) and not re.search(r"1부|사본|각\s*1부", value):
            continue
        # 다른 칸의 라벨이 붙은 줄 — "지원조건 : 서류심사 후 인센티브 지급"(2026-12-07)
        if _OTHER_FIELD_ONLY.match(value):
            continue
        cleaned.append(value)
    return [_clip(item, 90) for item in _dedupe(cleaned)[:12]]


_DOCUMENT_WORDS = (
    "신청서", "계획서", "제안서", "증명서", "증명원", "등본", "명부", "확약서", "동의서",
    "서약서", "증빙", "납세", "보험", "등기", "사업자등록", "견적서", "확인서", "신고서",
    "정산서", "이력서", "소개서", "보고서", "서류",
)
# 서류가 아니라 유의사항·제출 방식인 줄 — 체크리스트에 올리면 신청서가 없는 것처럼 보인다(2026-12-06).
_DOC_CAUTION = re.compile(
    r"허위|미\s*제출|미비|중복\s*지원|제출\s*방식|제출\s*방법|반환하지|불이익|취소|탈락|유의사항|주의사항|제한됩니다|접수\s*반려"
)
_DOC_LABEL = re.compile(r"\(?\s*제출\s*서류\s*\)?\s*[:：]")
# 서류 목록의 머리말만 있는 줄 — "구비서류", "제출서류(각 1부)" 는 항목이 아니다(2026-12-07)
_DOC_HEADER = re.compile(
    r"^(?:구비|제출|첨부|신청|필요|준비|청구|확인|지급)?\s*서\s*류"
    r"(?:\s*(?:목록|안내|참고|제출|확인|구비|첨부|일체))*\s*(?:\(.*\))?$"
)
# 서식의 입력칸 이름만 옮겨 온 줄 — "사업자등록번호 — 법인등록번호"
_DOC_FIELD_ROW = re.compile(
    r"^(?:성명|주소|연락처|전화번호|팩스|이메일|대표자|사업자등록번호|법인등록번호|생년월일|소\s*재\s*지)\s*(?:\(|—|-|:)"
)
# 서류가 아니라 조건·절차 문장 — 끝이 서술형이고 수량(1부·사본)이 없을 때만 뺀다
_DOC_SENTENCE = re.compile(
    r"(?:하여야|어야\s*(?:함|한다|합니다)|해야\s*(?:함|한다|합니다)|하십시오|바랍니다|합니다|한다|된다|됩니다"
    r"|완료하고|점검|인정|불인정|불필요|환수|누락|미제출|제외|반환|제출|작성|확인)\s*[.。]?$"
)


def _is_document_name(text: str) -> bool:
    if _looks_like_schedule(text):
        return False
    if re.match(r"^(?:메일제목|파일양식|파일명|제출부수|접수처|마감|문의|평가|심사|선정)", text):
        return False
    t = text.strip()
    # 각주·조건 문장은 서류 이름이 아니다 — "* 비은행권: 저축은행…", "…확인서를 발급받은 소상공인",
    # "(법무·세무 등 전문서비스, 금융 및 보험업 등)" 이 제출서류 칸에 올라간 라이브 사례(2026-12-03)
    if any(word in t for word in ("문의", "안내", "경우에는", "해당 업종")):
        return False
    if re.match(r"^\(.*\)$", t) and ("," in t or "등" in t):
        return False
    if _CONDITION_TAIL.search(t):
        return False
    if ":" in t and any(word in t for word in ("저축은행", "상호금융", "여신금융", "보험사")):
        return False
    return any(word in text for word in _DOCUMENT_WORDS)


def _looks_like_schedule(text: str) -> bool:
    if re.search(r"\d{4}\.\s*\d{1,2}\.|\d{1,2}\s*월\s*~|결과통보|평가\s*결과|1단계|2단계|3단계", text):
        return True
    return False


def _pick_pitfalls(sections, lines: list[str]) -> list[str]:
    pool: list[tuple[int, int, str]] = []
    index = 0
    for name, section in sections:
        caution_section = name == "유의 사항"
        for line in _bullets(section):
            index += 1
            if "|" in line:
                continue
            score = sum(1 for word in _PITFALL_WORDS if word in line)
            if score == 0:
                continue
            if caution_section:
                score += 2
            pool.append((score, index, line))
    picked: list[str] = []
    for _, _, line in sorted(pool, key=lambda item: (-item[0], item[1])):
        if len(line) < 8 or _is_label(line):
            continue
        if any(line[:20] == existing[:20] for existing in picked):
            continue
        picked.append(_clean_target_text(line))
        if len(picked) == 3:
            break
    return [_clip(item, 160) for item in picked]


def _without_exclusions(targets: list[str], exclusions: list[str]) -> list[str]:
    """같은 문장이 '지원 대상'과 '제외 조건' 두 칸에 겹쳐 나오지 않게 한다.

    표 한 줄이 자격과 제외를 함께 적은 경우(2026-12-03 128092) 두 칸에 같은 문장이 올라
    사장님이 어느 쪽으로 읽어야 할지 헷갈렸다. 제외 칸에 이미 있으면 대상 칸에서는 뺀다
    (화면은 공고 요약의 '지원 대상'(program.target)으로 대신 채운다).
    """
    if not targets or not exclusions:
        return targets
    seen = {_squash(item)[:40] for item in exclusions}
    return [item for item in targets if _squash(item)[:40] not in seen]


def _squash(text: str) -> str:
    return re.sub(r"\s+", "", text)


def _strip_footnote(text: str) -> str:
    """각주 별표를 떼어 낸다 — `…구축기업**` → `…구축기업`, `* ’27.3.4. …` → `’27.3.4. …`."""
    value = _FOOTNOTE_LEAD.sub("", str(text or ""))
    value = _FOOTNOTE.sub("", value)
    return re.sub(r"\s{2,}", " ", value).strip()


def _without_duplicate_fields(items: list[str], *others: list[str]) -> list[str]:
    """다른 칸에 이미 있는 문장은 이 칸에서 뺀다.

    공고문 한 줄이 제출서류·지원제외·유의사항에 걸쳐 있으면 같은 문장이 세 칸에 올라
    사장님이 어느 쪽으로 읽어야 할지 헷갈린다(2026-12-05 라이브: 공개 103건 중 72건).
    같은 사실을 두 번 보여 주지 않는다 — 먼저 담긴 칸(제외·함정)을 남긴다.
    """
    if not items:
        return items
    seen = {_squash(item)[:40] for group in others for item in (group or [])}
    return [item for item in items if _squash(item)[:40] not in seen]


def _headline(program: dict[str, Any], lines: list[str]) -> str:
    summary = (program.get("summary") or "").strip()
    if summary:
        sentence = re.split(r"(?<=[.!?])\s|\n", summary)[0].strip()
        tidy = _tidy_headline(sentence)
        if 10 <= len(tidy):
            if not _is_run_on(tidy):
                return _clip(tidy, 140)
            # 도입부가 붙은 문장은 제목으로 쓸 수 없다 — 공고 이름(원문 제목)이 그 자리를 맡는다.
            # 본문 줄에서 다시 찾으면 표·서식 이름 같은 조각이 뽑혀 더 나빠진다(2026-12-06).
            name = str(program.get("name") or "").strip()
            if 10 <= len(name):
                return _clip(name, 140)
    best_score = 0
    best = ""
    for line in lines:
        if _heading_of(line) or _BULLET.match(line):
            continue
        if re.search(r"공고\s*제|^\[|^【|→|회원가입|홈페이지", line):
            continue
        if not (20 <= len(line) <= 150):
            continue
        line = _tidy_headline(line)
        if len(line) < 10 or _is_run_on(line):
            continue
        score = sum(2 for word in ("모집", "지원", "공고", "사업") if word in line)
        score -= sum(3 for word in ("바랍니다", "감사합니다", "문의", "붙임", "별첨") if word in line)
        if score > best_score:
            best_score = score
            best = line
    if best:
        return _clip(best.rstrip(". 제공"), 140)
    return _clip(program.get("name", ""), 140)


# 공고문 도입 문장 — "…을 다음과 같이 공고하오니 많은 참여 바랍니다."
# 상세 맨 위 '공고문에서 뽑은 핵심'에 이 문장이 그대로 올라가면 사장님도 AI 검색도 쓸 게 없다
# (2026-12-05 라이브: 공개 103건 중 41건).
_ANNOUNCE_PHRASE = re.compile(r"\s*(?:다음|아래)\s*(?:과|와)?\s*같이\s*")
_ANNOUNCE_TAIL = re.compile(
    r"\s*(?:(?:재)?(?:공고|모집|안내|공모|접수)\s*)+(?:하오니|하여|합니다|드립니다|바랍니다)[^.]*\.?$"
    r"|\s*바랍니다\.?$"
)
_HEADLINE_TAIL = re.compile(r"(?:을|를|의|에|에서|으로|로|와|과|및|등)\s*$")

# 공고문 도입부가 남은 문장 — 제목으로 쓰면 "… 모집하고자 다음과 같이 공고(3차)합니다." 가
# 상세 맨 위에 그대로 올라간다(2026-12-06 라이브: 공개 105건 중 5건). 이런 문장은 버리고 공고 이름을 쓴다.
# "…을 지원합니다" 처럼 사업을 한 줄로 말하는 문장은 막지 않는다 — 그건 제목으로 읽힌다.
_RUN_ON = re.compile(
    r"(?:다음|아래)\s*(?:과|와)?\s*같이"  # …을 다음과 같이 공고
    r"|(?:공고|모집|안내|공모|접수)\s*(?:\([^)]{1,12}\))?\s*(?:합니다|하오니|드립니다)"  # …을 공고(3차)합니다
    r"|(?:공고|모집|안내|공모|접수)\s*하고자"  # …을 모집하고자
    r"|모집하고자|도모(?:하기|하고자)|바랍니다|주시기\s*바랍니다"
)


def _is_run_on(text: str) -> bool:
    """공고문 도입부가 붙은 문장인가 — 제목으로 쓰면 "…바랍니다" 로 끝나 읽을 수 없다."""
    return bool(_RUN_ON.search(str(text or "")))


def _tidy_headline(text: str) -> str:
    """공고문 도입부를 걷어 내 '무엇을 주는 사업인지'만 남긴다. 남는 게 없으면 빈 값.

    도입부가 없던 문장은 손대지 않는다 — 마침표·어미를 함부로 떼면 제목이 어색해진다.
    """
    raw = _SPACES.sub(" ", str(text or "")).strip()
    value = _ANNOUNCE_TAIL.sub("", raw).strip()
    if value == raw:
        return raw
    value = _ANNOUNCE_PHRASE.sub(" ", value).strip()
    value = _ANNOUNCE_TAIL.sub("", value).strip(" .,:;·")
    # 꼬리에 남은 조사("…지원사업을")를 떼어 낸다
    for _ in range(2):
        trimmed = _HEADLINE_TAIL.sub("", value).strip(" .,:;·")
        if trimmed == value:
            break
        value = trimmed
    if value.endswith(("사항", "내용", "경우", "때", "것", "위해", "하여", "관련", "및", "따라", "통해")):
        return ""
    return value


def _summary_lines(program, limit: str, rate: str, targets: list[str], files: list[str]) -> list[str]:
    lines: list[str] = []
    if limit:
        lines.append(f"지원 한도 {limit}")
    if rate:
        lines.append(f"금리 {rate}")
    if program.get("apply_start") or program.get("apply_end"):
        lines.append(f"신청 {program.get('apply_start') or '?'} ~ {program.get('apply_end') or '?'}")
    if targets:
        lines.append(f"대상 {_clip(targets[0], 110)}")
    if not lines:
        text = (program.get("summary") or "").strip()
        if text:
            lines.append(_clip(re.split(r"(?<=[.!?])\s|\n", text)[0], 120))
    if files:
        lines.append(f"근거 공고문 {_clip(_pretty_name(files[0]), 60)}")
    return lines[:5]


def _guide_text(program, headline: str, limit: str, rate: str, targets: list[str], pitfalls: list[str], missing: list[str]) -> str:
    """해설 — 확인된 사실만 3~5문장. 없는 값은 '공고 확인'으로 남긴다."""
    parts: list[str] = []
    provider = (program.get("provider") or "").strip()
    if headline:
        opener = headline.rstrip(".")
        parts.append(opener if provider and opener.startswith(provider) else f"{provider + '의 ' if provider else ''}{opener}.")
    money = []
    if limit:
        money.append(f"지원 한도는 {limit}")
    if rate:
        money.append(f"금리는 {rate}")
    if money:
        parts.append(", ".join(money) + "입니다.")
    if targets:
        parts.append(f"신청 대상 — {_clip(targets[0], 110).rstrip('.')}")
    if pitfalls:
        parts.append(f"놓치기 쉬운 점 — {_clip(pitfalls[0], 110).rstrip('.')}")
    if missing:
        parts.append("공고문에서 확인하지 못한 항목(" + ", ".join(missing) + ")은 원문 공고에서 확인하세요.")
    return " ".join(parts)


# ── 도우미 ──────────────────────────────────────────────────
def _notice_text(program: dict[str, Any]) -> str:
    return "\n".join(
        part for part in [program.get("summary") or "", program.get("target") or "", program.get("apply_method") or ""] if part
    ).strip()


def _attachment_names(program: dict[str, Any]) -> list[str]:
    names = [str(meta.get("name")) for meta in program.get("attachment_meta") or [] if meta.get("chars") and meta.get("name")]
    if names:
        return names
    return [str(item.get("name")) for item in program.get("attachments") or [] if item.get("name")]


def _pretty_name(name: str) -> str:
    name = re.sub(r"^(?:PBLN|FILE)_\d+__", "", name)
    name = re.sub(r"\.(?:hwp|hwpx|pdf)$", "", name, flags=re.I)
    return name.replace("_", " ").strip()


def _is_label(text: str) -> bool:
    compact = _SPACES.sub("", text)
    return compact in _TABLE_HEADER_CELLS or compact.endswith(("구분", "비고", "목록"))


def _dedupe(items: Iterable[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for item in items:
        key = _SPACES.sub("", item)
        if not key or key in seen:
            continue
        seen.add(key)
        out.append(item)
    return out


def _clip(text: str, limit: int) -> str:
    text = _SPACES.sub(" ", text).strip()
    if len(text) <= limit:
        return text
    return text[: limit - 1].rstrip(" ,·-") + "…"
