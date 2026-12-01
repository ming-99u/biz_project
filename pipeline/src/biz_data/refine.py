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
from .normalize import parse_forms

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

_BULLET = re.compile(r"^(?:[○◦•·∙▶▷❏☞◇◆□■◈※*\-–—]|[oO]\s|\d{1,2}[.)]|[①-⑳]|[가-하][.)])\s*")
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
    documents = _pick_documents(sections, lines)
    pitfalls = _pick_pitfalls(sections, lines)

    # 첨부 본문 없이 공고 요약(사업개요·지원대상·신청방법)만 있을 때는 서류·제외·함정을 뽑지 않는다.
    # 요약의 '지원 대상' 줄이 '사업자등록증…' 같은 낱말 때문에 제출서류로, '중소 제조업체' 때문에
    # 제외 대상·놓치면 안 되는 조건으로 둔갑해 화면이 틀린 안내를 하던 문제(2026-12-01 라이브 확인).
    # 비우면 화면이 그 칸을 감추고 "공고 확인" 만 남긴다 — 추측보다 빈 칸이 낫다.
    if not text:
        documents, exclusions, pitfalls = [], [], []

    missing = []
    if not limit:
        missing.append("지원한도")
    if not rate:
        missing.append("금리")
    if not targets:
        missing.append("지원대상")
    if not exclusions:
        missing.append("제외조건")
    if not documents:
        missing.append("제출서류")
    if not pitfalls:
        missing.append("유의사항")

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
    return quality.annotate(guide, attachment_chars=len(text))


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
    return {
        "attachment_summary": guide.get("attachment_summary", ""),
        "limit_text": guide.get("limit_text", ""),
        "rate_text": guide.get("rate_text", ""),
        "exclusions": guide.get("exclusions", []),
        "documents": guide.get("documents", []),
        "pitfalls": guide.get("pitfalls", []),
        "guide": guide,
    }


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
            if wraps:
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
        if not re.search(r"최대|한도|지원금|지원액|지원규모|보조금|보조사업|융자|대출|보증|사업비", line):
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
            amount = _format_won(value)
            # 업체당·한도 같은 '한 건 기준' 표현을 총 규모보다 우선한다
            score = 0
            if "한도" in line:
                score += 4
            if re.search(r"업체당|기업당|개사당|업소당|팀당|건당|1개사|1개 기업|기업 별|기업별", line):
                score += 3
            if "최대" in line or "이내" in line:
                score += 1
            if "규모" in line and "한도" not in line:
                score -= 4
            if re.search(r"총\s*사업비|총\s*규모|조성|운용", line) and score == 0:
                score -= 2
            if best is None or (score, -order) > (best[0], -best[1]):
                best = (score, order, f"{label} {amount}".strip(), line)
            break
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


def _pick_targets(sections, lines: list[str]) -> list[str]:
    out = [
        _drop_row_label(line)
        for line in _section_lines(sections, "자격")
        if _is_target_line(line)
    ]
    if not out:
        for line in _bullets(lines):
            if _is_target_line(line) and len(line) <= 110:
                out.append(_drop_row_label(line))
    return [_clip(item, 150) for item in _dedupe(item for item in out if item)[:6]]


def _is_target_line(text: str) -> bool:
    if len(text) < 8 or _is_label(text) or _looks_like_meta(text):
        return False
    if re.search(r"공고합니다|안내드립니다|알려드립니다|모집합니다|추진합니다|붙임", text):
        return False
    return any(word in text for word in ("대상", "자격", "기업", "사업자", "소상공인", "이하", "업력", "예비창업"))


def _looks_like_meta(text: str) -> bool:
    """대상이 아닌 표 항목(지원규모·모집기간·접수처 …)을 걸러 낸다."""
    head = text[:10].replace(" ", "")
    return head.startswith(("지원규모", "모집기간", "신청기간", "지원기간", "사업기간", "접수기간", "지원방법", "선정방법", "문의처", "접수처"))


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
    return [_clip(item, 150) for item in _dedupe(out)[:8]]


def _pick_documents(sections, lines: list[str]) -> list[str]:
    out = [line for line in _section_lines(sections, "서류") if _is_document_name(line)]
    if not out:
        for line in _bullets(lines):
            if _is_document_name(line) and 4 <= len(line) <= 90 and not _looks_like_schedule(line):
                out.append(line)
    cleaned = []
    for item in out:
        value = re.sub(r"^[□○●◻\s]+", "", item).strip()
        value = re.sub(r"^\((?:제출서류|서류|구비서류)\)\s*", "", value).strip()
        value = re.sub(r"\[(?:서식|별첨|붙임)\s*\d*\]\s*", "", value).strip()
        if value and len(value) >= 3 and not _is_label(value):
            cleaned.append(value)
    return [_clip(item, 90) for item in _dedupe(cleaned)[:12]]


_DOCUMENT_WORDS = (
    "신청서", "계획서", "제안서", "증명서", "증명원", "등본", "명부", "확약서", "동의서",
    "서약서", "증빙", "납세", "보험", "등기", "사업자등록", "견적서", "확인서", "신고서",
    "정산서", "이력서", "소개서", "보고서", "서류",
)


def _is_document_name(text: str) -> bool:
    if _looks_like_schedule(text):
        return False
    if re.match(r"^(?:메일제목|파일양식|파일명|제출부수|접수처|마감|문의|평가|심사|선정)", text):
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
        picked.append(line)
        if len(picked) == 3:
            break
    return [_clip(item, 160) for item in picked]


def _headline(program: dict[str, Any], lines: list[str]) -> str:
    summary = (program.get("summary") or "").strip()
    if summary:
        sentence = re.split(r"(?<=[.!?])\s|\n", summary)[0].strip()
        if 10 <= len(sentence):
            return _clip(sentence, 140)
    best_score = 0
    best = ""
    for line in lines:
        if _heading_of(line) or _BULLET.match(line):
            continue
        if re.search(r"공고\s*제|^\[|^【|→|회원가입|홈페이지", line):
            continue
        if not (20 <= len(line) <= 150):
            continue
        score = sum(2 for word in ("모집", "지원", "공고", "사업") if word in line)
        score -= sum(3 for word in ("바랍니다", "감사합니다", "문의", "붙임", "별첨") if word in line)
        if score > best_score:
            best_score = score
            best = line
    if best:
        return _clip(best.rstrip(". 제공"), 140)
    return _clip(program.get("name", ""), 140)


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
