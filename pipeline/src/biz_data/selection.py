"""소상공인과 무관한 공고를 걸러내는 판정 — 수집 단계의 선별 기준.

왜 (2026-12-04)
  기업마당은 소상공인 지원사업만 올라오는 곳이 아니다. 농림·어업·임업(유기질비료 지원,
  청년어촌정착지원), 대학·연구기관, 대형 데이터센터 사업까지 함께 올라온다. 그대로 모으면
  "소상공인 정책자금" 사이트의 목록에 사장님이 받을 수 없는 공고가 섞여, 목록을 믿기 어려워진다.
  (이용자 검토 2026-12-04: 유기질비료·청년어촌·AI데이터센터 공고가 기본 목록에 섞여 있었다)

판정 원칙 — **확실할 때만 뺀다**
  * 소상공인·자영업·개인사업자를 대상으로 적은 공고는 절대 빼지 않는다.
  * 다른 업종(농어업 등) 낱말이 있고, 동시에 소상공인을 가리키는 낱말이 하나도 없을 때만 뺀다.
  * 애매하면 남긴다(대기열·웹 필터에서 사람이 다시 볼 수 있다). 잘못 빼면 그 공고는 영영 사라진다.

수집(`collect`)은 여기서 빠진 공고를 저장하지 않는다. `--include-out-of-scope` 로 끄고 볼 수 있다.
웹 목록(lib/program-filter.ts)은 같은 기준의 제목 판정을 써서, 이미 DB에 쌓인 공고도 기본 목록에서 숨긴다.
"""

from __future__ import annotations

import re
from typing import Any

# 소상공인·자영업을 가리키는 낱말 — 하나라도 있으면 무관 공고로 보지 않는다
SMALL_BIZ_HINTS = (
    "소상공인",
    "자영업",
    "개인사업자",
    "소상공인기본법",
    "소상공인시장진흥공단",
    "소진공",
    "점포",
    "골목상권",
    "상점가",
    "전통시장",
    "사장님",
    "소공인",
)

# 소상공인과 다른 대상의 공고를 가리키는 낱말 — 제목·지원대상·해시태그에 있으면 후보.
# '농림'·'농촌'·'연구기관'·'대학' 처럼 넓게 걸리는 낱말은 넣지 않는다 — 중소기업·창업 공고 요약에도
# 흔히 나와 멀쩡한 공고를 지운다(2026-12-04 스냅샷 118건으로 확인).
OUT_OF_SCOPE_KEYWORDS = (
    "유기질비료",
    "청년어촌",
    "청년어업인",
    "어촌정착",
    "수산자원",
    "수산공익",
    "수산업",
    "수산물",
    "농수산",
    "농수산물",
    "어업인",
    "양식어가",
    "농업경영체",
    "유기농업자재",
    "농가",
    "귀농",
    "귀어",
    "임업",
    "임산물",
    "축산",
    "스마트팜",
    "농기계",
    "농작물",
    # 2026-12-17 — 기업마당에 시군별로 올라오는 농업 단독 공고. 소상공인 점포·사업장이 대상이 아니고
    # 제목에 업종 낱말만 있어(소상공인 언급 0) 목록에 남아 있었다(`웹 lib/program-filter.ts` 와 같은 목록).
    "청년창업농",
    "청년농업인",
    "농업인",
    "원예특작",
    "시설원예",
    "노지채소",
    "과수",
    "AI데이터센터",
    "데이터센터",
    # 2026-12-27 — AI 가 skip 해도 매일 대기열에 다시 올라오던 시군 농업·에너지 단독 공고.
    #   여수시 `128399`(농업기술보급) · 진주시 `128441`(농산물 유통분야) · `128540`(AI 기반 분산에너지 특화지역).
    #   `공동영농` 은 공개 `128370`(2027년 공동영농 확산지원)까지 빠지므로 넣지 않는다.
    #   `농산물 유통` 은 마감 `128110` 공주시 유통시설에 걸려 `농산물 유통분야`만, `분산에너지`만 넣으면 공개 1건을
    #   잘못 거르므로 `분산에너지 특화지역` 문구 전체만 넣는다(웹 lib/program-filter.ts 와 같은 목록).
    "농업기술보급",
    "분산에너지 특화지역",
    "농산물 유통분야",
    # 2026-12-28 — 12-27 키워드로도 통과해 AI 가 skip 한 시군 농업 단독 공고 2건.
    #   `128465` 산청군 농산물 건조기·저온저장고(농업경영체 전용) · `128513` 강원 농촌융복합활성화 기능보강
    #   (농업법인·농촌융복합인증 경영체 전용). 공개 스냅샷 470행에 이 낱말로 빠지는 공고는 0건
    #   (소상공인 낱말이 함께 있으면 SMALL_BIZ_HINTS 로 남는다). 웹 lib/program-filter.ts 와 같은 목록.
    "농산물 건조기",
    "저온저장고",
    "농촌융복합",
    "농업법인",
)

# 위 낱말이 있어도 소상공인 대상이 분명한 경우가 있다 — 이 조합은 남긴다
KEEP_PATTERNS = (
    re.compile(r"소상공인|자영업|개인사업자"),
    re.compile(r"전통시장|상점가|골목"),
)


def _text(item: Any) -> str:
    """NormalizedProgram·dict 어느 쪽이든 판정에 쓸 글자를 모은다."""
    if isinstance(item, dict):
        name = str(item.get("name") or "")
        target = str(item.get("target") or "")
        tags = " ".join(str(t) for t in (item.get("hashtags") or []))
        sub = str(item.get("subcategory") or "")
    else:
        name = str(getattr(item, "name", "") or "")
        target = str(getattr(item, "target", "") or "")
        tags = " ".join(str(t) for t in (getattr(item, "hashtags", None) or []))
        sub = str(getattr(item, "subcategory", "") or "")
    return f"{name} {sub} {target} {tags}"


def out_of_scope_reason(item: Any) -> str | None:
    """소상공인과 무관해 기본 목록에서 빼야 하면 그 이유(낱말)를, 아니면 None."""
    text = _text(item)
    if not text.strip():
        return None
    if any(hint in text for hint in SMALL_BIZ_HINTS):
        return None
    if any(pattern.search(text) for pattern in KEEP_PATTERNS):
        return None
    for word in OUT_OF_SCOPE_KEYWORDS:
        if word in text:
            return word
    return None


def is_out_of_scope(item: Any) -> bool:
    return out_of_scope_reason(item) is not None


def split_by_scope(items: list[Any]) -> tuple[list[Any], list[tuple[Any, str]]]:
    """(남길 것, 뺄 것+이유) 로 나눈다."""
    kept: list[Any] = []
    dropped: list[tuple[Any, str]] = []
    for item in items:
        reason = out_of_scope_reason(item)
        if reason is None:
            kept.append(item)
        else:
            dropped.append((item, reason))
    return kept, dropped
