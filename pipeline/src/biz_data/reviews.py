"""웹 후기 규격 — 해설(guide.reviews)에 실을 후기와 후기 게시판 글의 규칙.

복지모아(gov_project)의 PR #109·#110 에서 정한 규칙 9항을 비즈모아에 옮긴 것이다.
이 파일은 DB·네트워크 없이 도는 순수 함수와, DB 를 받아 쓰는 동기화 함수 하나로 나뉜다.

규칙 (docs/refine-rules.md 7항)

  1) **한 후기 = 한 사람의 1인칭 경험.** 신청해 본 사람이 자기 일을 적는 자리다.
     "…의 이야기예요", "…라고 해요", "…사례입니다" 같은 3인칭·전언 표현은 저장 전에 거절한다
     (`review_text_problem`). 원문 주소·글쓴이를 가리키는 출처 표현도 후기 문장에 넣지 않는다.
  2) **요약 길이를 맞추지 않는다.** summary 는 원문의 경험을 빼지 않고 담되 700자까지.
     headline 은 그 후기에서 뽑은 제목 한 줄(50자) — 후기 게시판 글의 제목이 된다.
  3) **후기 1건 = 게시판 글 1건.** 여러 사람의 후기를 한 글로 합치지 않는다.
     도입·마무리 문구를 붙이거나 어미를 기계로 바꾸지 않고, summary 를 그대로 싣는다.
     팁(guide.tips·site_tips)은 글에 섞지 않는다 — 안내문 말투라 후기답지 않다.
  4) **같은 원문은 한 사업에만.** 원문 주소의 지문(source_key)으로 다른 사업의 글과 겹치지 않게 한다.
  5) 글은 화면에서 **'웹 후기'** 로 표시된다(WEB_REVIEW_AUTHOR). 회원이 쓴 글처럼 꾸미지 않는다.

  2026-11-30 이전에 찾아본 후기는 headline 이 없을 수 있다 — 그런 글은 `reviews_need_recollect` 로
  표시해 원문을 다시 열어 9항대로 다시 쓰게 한다(대기열 항목에 `reviews_recollect` 가 붙는다).
"""

from __future__ import annotations

import hashlib
import re
from datetime import date

REVIEW_SUMMARY_MAX = 700  # guide.reviews[].summary 상한
REVIEW_HEADLINE_MAX = 50  # guide.reviews[].headline 상한
REVIEW_TITLE_FALLBACK_MAX = 40  # headline 이 없을 때 첫 문장에서 잘라 쓰는 길이
REVIEW_SITE_MAX = 30
REVIEW_TITLE_MAX = 80

# 이 날짜까지 찾아본 후기는 옛 기준(제목 없음)으로 적혔을 수 있다 — 그 뒤에 찾아본 후기는 headline 이 필수다
REVIEWS_RULE_SINCE = "2026-11-30"

# 화면·DB 에서 웹 후기 글을 표시하는 이름 (회원 글은 '익명')
WEB_REVIEW_AUTHOR = "웹 후기"

# 후기가 3인칭 해설·전언으로 흐른 곳 — 저장 전에 거른다
REVIEW_VOICE_BANNED = (
    "이야기예요",
    "이야기입니다",
    "이야기였다",
    "사례예요",
    "사례입니다",
    "사례였다",
    "분의 이야기",
    "분이 겪",
    "분은 이렇게",
    "라는 후기",
    "라는 글",
    "다는 후기",
    "다는 이야기",
    "다는 글",
    "다고 합니다",
    "다고 해요",
    "라고 합니다",
    "라고 해요",
    "라고 하더라고요",
    "하신 분",
    "계신 분",
    "받은 분",
    "한 분이",
)
# 후기 문장에 싣지 않는 출처 표현 (사이트·작성자는 site·url 칸에만 적는다)
REVIEW_SOURCE_BANNED = ("http://", "https://", "글쓴이", "블로거")

MIGRATION_HINT = "pipeline/sql/003_biz_community_web_reviews.sql 필요"

_DATE = re.compile(r"^20\d{2}-(0[1-9]|1[0-2])$")
_SPACES = re.compile(r"\s+")


class ReviewPatchError(ValueError):
    """review_patch 를 적용할 수 없을 때 — 사유를 그대로 사람에게 보여 준다."""


def one_line(text: object) -> str:
    """줄바꿈·연속 공백을 한 칸으로 — 글의 본문·제목에 쓴다."""
    return _SPACES.sub(" ", str(text or "")).strip()


def review_text_problem(text: object) -> str | None:
    """후기 문장이 1인칭 당사자 경험답이 아니면 그 이유를 돌려준다 (맞으면 None).

    저장 전(clean_reviews)과 후기 문장 교체(review_patch) 둘 다 이 기준을 쓴다.
    """
    s = one_line(text)
    if not s:
        return "비어 있음"
    for word in REVIEW_VOICE_BANNED:
        if word in s:
            return f"3인칭·전언 표현 '{word}' — 신청한 사람이 자기 일로 쓴 1인칭 후기여야 함"
    for word in REVIEW_SOURCE_BANNED:
        if word in s:
            return f"출처 표현 '{word}' — 원문 주소·글쓴이는 글에 싣지 않음(site·url 칸에만)"
    return None


def review_source_key(url: object) -> str:
    """원문 주소의 지문 — 게시판 글이 어느 후기에서 왔는지 맞추는 내부 키(화면에 나가지 않는다)."""
    return hashlib.sha1(str(url or "").strip().encode("utf-8")).hexdigest()[:16]


def review_title(review: dict, name: str = "") -> str:
    """글 제목 — 후기에 적어 둔 headline. 없으면 본문 첫 문장(길면 낱말 경계에서 자른다)."""
    headline = one_line(review.get("headline"))
    if headline:
        return headline[:REVIEW_TITLE_MAX]
    summary = one_line(review.get("summary"))
    first = re.split(r"(?<=[.!?])\s+", summary, maxsplit=1)[0].rstrip(".!? ")
    if len(first) > REVIEW_TITLE_FALLBACK_MAX:
        cut = first[:REVIEW_TITLE_FALLBACK_MAX]
        space = cut.rfind(" ")
        first = (cut[:space] if space >= 12 else cut).rstrip(" ,·") + "…"
    return first or f"{(one_line(name) or '지원사업')[:60]} 웹 후기"


def clean_reviews(
    raw: object,
    *,
    name: str = "",
    checked: str = "",
    today: date | None = None,
) -> tuple[list[dict], list[str]]:
    """해설에 적힌 후기 목록을 규격에 맞게 거른다 — (살아남은 후기, 사유 목록).

    summary·site·date·https 주소가 없거나, 3인칭·전언이 섞였거나, 같은 원문이 두 번 나오면 그 후기는 뺀다.
    `checked`(reviews_checked)가 2026-11-30 이후면 headline 이 없는 후기도 뺀다 — 새 기준으로 다시 써야 한다.
    """
    items: list[dict] = []
    errors: list[str] = []
    if raw is None:
        return items, errors
    if not isinstance(raw, list):
        return items, ["reviews 는 목록이어야 한다"]
    seen: set[str] = set()
    need_headline = bool(checked) and checked > REVIEWS_RULE_SINCE
    for i, x in enumerate(raw):
        if not isinstance(x, dict):
            errors.append(f"reviews[{i}] 는 {{summary, headline, site, url, date, title?}}")
            continue
        summary = one_line(x.get("summary"))
        if len(summary) > REVIEW_SUMMARY_MAX:
            errors.append(f"reviews[{i}].summary — {len(summary)}자 ({REVIEW_SUMMARY_MAX}자까지)")
            continue
        headline = one_line(x.get("headline"))
        if len(headline) > REVIEW_HEADLINE_MAX:
            errors.append(f"reviews[{i}].headline — {len(headline)}자 ({REVIEW_HEADLINE_MAX}자까지)")
            continue
        site = one_line(x.get("site"))[:REVIEW_SITE_MAX]
        title = one_line(x.get("title"))[:REVIEW_TITLE_MAX]
        url = str(x.get("url") or "").strip()
        written = str(x.get("date") or "").strip()[:7]
        if not summary:
            errors.append(f"reviews[{i}].summary 가 비어 있음")
            continue
        if not site:
            errors.append(f"reviews[{i}].site 가 비어 있음")
            continue
        if not _DATE.match(written):
            errors.append(f"reviews[{i}].date 는 작성 연월 YYYY-MM")
            continue
        if not url.startswith("https://"):
            errors.append(f"reviews[{i}].url 은 https 주소여야 함")
            continue
        problem = next(
            (
                f"{field} — {why}"
                for field, part in (("summary", summary), ("headline", headline))
                if part and (why := review_text_problem(part))
            ),
            None,
        )
        if problem:
            errors.append(f"reviews[{i}].{problem} (규칙 7항)")
            continue
        if need_headline and not headline:
            errors.append(f"reviews[{i}] 에 headline 없음 — 후기 내용에서 뽑은 제목 한 줄(50자)을 단다")
            continue
        key = review_source_key(url)
        if key in seen:
            errors.append(f"reviews[{i}] — 같은 원문이 두 번 실렸다: {url[:80]}")
            continue
        seen.add(key)
        item: dict = {"summary": summary}
        if headline:
            item["headline"] = headline
        item.update({"site": site, "url": url, "date": written})
        if title:
            item["title"] = title
        items.append(item)
    return items, errors


def community_review_posts(guide: dict | None, name: str = "") -> list[dict]:
    """해설의 웹 후기 → 게시판 글 목록 [{source_key, title, content}] — 후기 1건이 글 1건.

    본문은 summary 그대로(공백만 정리). 원문 주소가 없거나 같은 주소가 두 번 나오면 그 후기는 건너뛴다.
    """
    g = guide if isinstance(guide, dict) else {}
    posts: list[dict] = []
    seen: set[str] = set()
    for review in g.get("reviews") or []:
        if not isinstance(review, dict):
            continue
        content = one_line(review.get("summary"))
        url = str(review.get("url") or "").strip()
        if not content or not url:
            continue
        key = review_source_key(url)
        if key in seen:
            continue
        seen.add(key)
        posts.append({"source_key": key, "title": review_title(review, name), "content": content})
    return posts


def reviews_need_recollect(guide: dict | None) -> bool:
    """옛 기준으로 적힌 후기인가 — headline 이 없는 후기가 하나라도 있으면 다시 수집한다.

    새 기준으로 저장한 후기는 headline 이 있어야 통과하므로(clean_reviews), 다시 쓰고 나면 여기서 빠진다.
    """
    g = guide if isinstance(guide, dict) else {}
    reviews = [r for r in (g.get("reviews") or []) if isinstance(r, dict)]
    return bool(reviews) and not all(one_line(r.get("headline")) for r in reviews)


RECOLLECT_MESSAGE = (
    "옛 기준 후기 — 지금 후기의 원문(url)을 다시 열어 규칙 7항대로 summary 를 다시 쓰고 headline 을 단다. "
    "원문이 사라졌거나 이 사업을 신청한 경험이 아니면 그 후기는 뺀다"
)


def plan_review_posts(existing: list[dict], desired: list[dict], taken: set[str] | None = None) -> dict:
    """한 사업의 웹 후기 글을 해설에 맞추려면 무엇을 써야 하나 — DB 를 건드리지 않는 계산.

    existing: 지금 그 사업의 웹 후기 글 [{id, title, content, is_hidden, author_label, source_key}]
    desired:  community_review_posts() 결과
    taken:    다른 사업의 글이 이미 쓰고 있는 source_key — 같은 원문을 두 사업에 싣지 않는다
    돌려주는 값: {create: [글], update: [(id, 글)], hide: [id], unchanged: n, duplicate: n}

    source_key 가 같은 글끼리 맞추고, 키가 없는 옛 글(사업별 1건이던 때의 글)은 남는 후기에 차례로 물려준다 —
    글 id 가 그대로라 달려 있던 댓글이 남는다. 해설에서 빠진 후기의 글은 지우지 않고 숨긴다.
    """
    taken = taken or set()
    by_key = {r["source_key"]: r for r in existing if r.get("source_key")}
    legacy = [r for r in existing if not r.get("source_key")]
    plan: dict = {"create": [], "update": [], "hide": [], "unchanged": 0, "duplicate": 0}
    for post in desired:
        if post["source_key"] in taken:
            plan["duplicate"] += 1
            continue
        row = by_key.pop(post["source_key"], None) or (legacy.pop(0) if legacy else None)
        if row is None:
            plan["create"].append(post)
        elif (
            row.get("source_key") == post["source_key"]
            and row.get("title") == post["title"]
            and row.get("content") == post["content"]
            and row.get("author_label") == WEB_REVIEW_AUTHOR
            and not row.get("is_hidden")
        ):
            plan["unchanged"] += 1
        else:
            plan["update"].append((row["id"], post))
    plan["hide"] = [r["id"] for r in [*by_key.values(), *legacy] if not r.get("is_hidden")]
    return plan


def plan_action(plan: dict) -> str:
    """계획을 한 낱말로 — 반영 결과 표에 싣는 값."""
    for key, word in (("create", "created"), ("update", "updated"), ("hide", "hidden")):
        if plan[key]:
            return word
    return "unchanged"


def plan_counts(plan: dict) -> dict:
    return {
        "created": len(plan["create"]),
        "updated": len(plan["update"]),
        "hidden": len(plan["hide"]),
        "unchanged": plan["unchanged"],
        "duplicate": plan["duplicate"],
    }


def apply_review_patch(guide: dict | None, patch: object) -> tuple[dict, int]:
    """기존 글의 **후기 문장만** 바꾼 새 guide 를 만든다 — 지금 문장이 expect 와 같을 때만.

    patch 항목: {url, expect(지금 문장), set(새 문장), headline?(제목 한 줄)} 또는 {url, drop: true}(후기 빼기).
    다른 칸(forms·documents·pitfalls …)은 건드리지 않는다. 하나라도 어긋나면 ReviewPatchError 로 멈춘다.
    """
    base = dict(guide or {})
    reviews = [r for r in (base.get("reviews") or []) if isinstance(r, dict)]
    by_url = {str(r.get("url") or "").strip(): r for r in reviews}
    if not isinstance(patch, list) or not patch:
        raise ReviewPatchError("review_patch 는 목록이어야 한다")
    ops: dict[str, dict] = {}
    for p in patch:
        if not isinstance(p, dict):
            raise ReviewPatchError("review_patch 항목은 객체여야 한다")
        url = str(p.get("url") or "").strip()
        if not url or url not in by_url:
            raise ReviewPatchError(f"review_missing — 그 주소의 후기가 없다: {url[:80]}")
        ops[url] = p
    # 먼저 전부 확인 — 하나라도 다르면 아무것도 쓰지 않는다
    for url, p in ops.items():
        if p.get("drop"):
            continue
        now = one_line(by_url[url].get("summary"))
        expect = one_line(p.get("expect"))
        if expect and now != expect:
            raise ReviewPatchError("reviews_changed — 그사이 후기 문장이 바뀌었다 (덮어쓰지 않는다)")
        new_text = str(p.get("set") or "").strip()
        if not new_text:
            raise ReviewPatchError("review_patch 에 set(새 문장) 또는 drop 이 있어야 한다")
        if len(new_text) > REVIEW_SUMMARY_MAX:
            raise ReviewPatchError(f"reviews_too_long — {len(new_text)}자 ({REVIEW_SUMMARY_MAX}자까지)")
        problem = review_text_problem(new_text)
        if problem:
            raise ReviewPatchError(f"review_voice — {problem}")
        headline = str(p.get("headline") or "").strip()
        if headline:
            if len(headline) > REVIEW_HEADLINE_MAX:
                raise ReviewPatchError(f"headline_too_long — {len(headline)}자 ({REVIEW_HEADLINE_MAX}자까지)")
            problem = review_text_problem(headline)
            if problem:
                raise ReviewPatchError(f"review_voice — headline: {problem}")
    changed = 0
    new_reviews: list[dict] = []
    for review in reviews:
        url = str(review.get("url") or "").strip()
        p = ops.get(url)
        if p and p.get("drop"):
            changed += 1
            continue
        if p and str(p.get("set") or "").strip():
            review = {**review, "summary": str(p["set"]).strip()}
            if str(p.get("headline") or "").strip():
                review["headline"] = str(p["headline"]).strip()
            changed += 1
        new_reviews.append(review)
    updated = {**base}
    if new_reviews:
        updated["reviews"] = new_reviews
    else:
        updated.pop("reviews", None)
    return updated, changed


def sync_community_summary(
    program_id: str,
    guide: dict | None,
    name: str | None = None,
    slug: str | None = None,
    *,
    db,
    dry_run: bool = False,
) -> dict:
    """해설을 저장한 뒤 그 사업의 게시판 웹 후기 글을 맞춘다 — 후기마다 한 건(있으면 고침·없으면 만듦).

    해설에서 빠진 후기의 글은 지우지 않고 숨긴다(회원이 달아 둔 댓글이 있을 수 있다).
    003 마이그레이션 전 DB(source_key 칸 없음)면 글 적재만 건너뛰고 해설 저장은 그대로 끝난다.
    dry_run 이면 무엇이 바뀔지만 계산하고 쓰지 않는다.
    """
    if not program_id:
        return {"skipped": "program_id 없음"}
    desired = community_review_posts(guide, name or "")
    try:
        existing = db.community_summary_rows(program_id)
        taken = db.community_summary_keys_elsewhere([p["source_key"] for p in desired], program_id)
        plan = plan_review_posts(existing, desired, taken)
        if not dry_run:
            for post in plan["create"]:
                db.community_summary_insert(program_id, post, program_name=name, program_slug=slug)
            for post_id, post in plan["update"]:
                db.community_summary_update(post_id, post)
            for post_id in plan["hide"]:
                db.community_summary_hide(post_id)
    except Exception as error:  # noqa: BLE001 — 글 적재 실패가 해설 저장을 되돌리지 않는다
        return {"skipped": f"{MIGRATION_HINT} — {str(error)[:160]}"}
    return {"action": plan_action(plan), **plan_counts(plan), "dry_run": dry_run}


def seed_community_posts(db, limit: int = 20, dry_run: bool = False) -> dict:
    """해설에 웹 후기가 있는 공개 글의 게시판 글을 맞춘다 (백필·수동).

    글이 없는 후기는 create, 문장이 바뀐 글은 update, 해설에서 빠진 후기의 글은 hide 로 잡는다.
    같은 원문이 이미 다른 사업의 글로 보이면 duplicate 로 건너뛴다. limit 은 손댈 사업 수.
    `python -m biz_data reviews-sync` 가 부른다.
    """
    n_items = min(max(limit, 1), 50)
    try:
        rows = db.programs_with_guide(min(max(n_items * 5, 40), 2000))
        existing_rows = db.community_summary_all()
    except Exception as error:  # noqa: BLE001
        return {"count": 0, "items": [], "error": f"{MIGRATION_HINT} — {str(error)[:160]}"}
    by_program: dict[str, list[dict]] = {}
    owners: dict[str, set[str]] = {}
    for row in existing_rows:
        pid = str(row.get("program_id") or "")
        if not pid:
            continue
        by_program.setdefault(pid, []).append(row)
        if row.get("source_key") and not row.get("is_hidden"):
            owners.setdefault(row["source_key"], set()).add(pid)
    picked: list[tuple[dict, dict]] = []
    checked = kept = 0
    for row in rows:
        pid = str(row.get("id") or "")
        if not pid:
            continue
        desired = community_review_posts(row.get("guide"), row.get("name") or "")
        existing = by_program.get(pid, [])
        if not desired and not existing:
            continue
        checked += 1
        taken = {key for key, pids in owners.items() if pids - {pid}}
        plan = plan_review_posts(existing, desired, taken)
        if not (plan["create"] or plan["update"] or plan["hide"]):
            kept += 1
            continue
        for post in [*plan["create"], *(p for _, p in plan["update"])]:
            owners.setdefault(post["source_key"], set()).add(pid)
        picked.append((row, plan))
        if len(picked) >= n_items:
            break
    items: list[dict] = []
    for row, plan in picked:
        item: dict = {
            "program_id": row["id"],
            "name": row.get("name"),
            "titles": [p["title"] for p in [*plan["create"], *(p for _, p in plan["update"])]],
            "mode": "create" if plan["create"] and not plan["update"] else "update",
            **plan_counts(plan),
        }
        if not dry_run:
            try:
                for post in plan["create"]:
                    db.community_summary_insert(row["id"], post, program_name=row.get("name"), program_slug=row["id"])
                for post_id, post in plan["update"]:
                    db.community_summary_update(post_id, post)
                for post_id in plan["hide"]:
                    db.community_summary_hide(post_id)
                item["action"] = plan_action(plan)
            except Exception as error:  # noqa: BLE001 — 한 사업이 실패해도 나머지는 계속한다
                item["skipped"] = f"{MIGRATION_HINT} — {str(error)[:160]}"
        items.append(item)
    return {
        "count": len(items),
        "created": sum(i["created"] for i in items),
        "updated": sum(i["updated"] for i in items),
        "hidden": sum(i["hidden"] for i in items),
        "duplicate": sum(i["duplicate"] for i in items),
        "already_ok": kept,
        "checked": checked,
        "dry_run": dry_run,
        "items": items,
    }
