"""2차 가공 파이프라인 — 수집 → 대기열 → 가공 → 반영.

  collect        기업마당 API → 공고 + 첨부 본문 텍스트 → web/data/programs.json
  export-pending 대기열 뽑기 → pending_refine.json (DB 의 biz_refine_queue 또는 로컬 스냅샷)
  refine         규칙 기반 2차 가공 → refined.json (guide·한도·금리·서류·함정) — AI 가 읽는 초안
  apply-refined  Supabase biz_upsert_program + biz_apply_refined → refined_at 갱신 (새 글은 status='pending')
  ai-export / ai-apply · MCP refine_next / refine_save  AI 2차 가공 — 통과한 글만 공개 (ai_refine.py)

모든 단계가 멱등이다: 같은 입력을 다시 넣으면 같은 결과가 되고, 공고 원문(content_hash)이나
첨부(attachment_hash)가 바뀌었을 때만 해설을 다시 만든다.
"""

from __future__ import annotations

import datetime as dt
import json
import sys
from pathlib import Path
from typing import Any, Iterable
from zoneinfo import ZoneInfo

from . import normalize, quality, refine, reviews
from .models import NormalizedProgram
from .supabase import Supabase

QUEUE_VERSION = 1

# 날짜 계산은 한국 시간 기준 — 사이트·사용자가 보는 날짜와 맞춘다
KST = ZoneInfo("Asia/Seoul")

# 하루에 새로 공개(DB 에 insert)하는 공고 수 상한 — 대량 발행 대신 매일 조금씩 쌓는다(2026-12-02)
DAILY_NEW_LIMIT = 30

# 상한을 넘어 다음 날로 미룬 공고를 대기열에서 며칠까지 이어 들고 갈지 — 이 보관이 없으면
# 수집이 대기열 파일을 오늘 후보로 갈아 끼우면서 이월분이 증발한다(2026-12-05).
CARRY_LIMIT = 150

# 접수 기간이 없고 원문 수정일이 이만큼 지난 공고는 '오래된 변경공고'로 보고 새로 공개하지 않는다
STALE_NOTICE_DAYS = 60

QUEUE_FIELDS = (
    "id",
    "source",
    "source_id",
    "name",
    "url",
    "category",
    "subcategory",
    "region",
    "provider",
    "agency",
    "contact",
    "target",
    "summary",
    "apply_method",
    "apply_start",
    "apply_end",
    "status",
    "views",
    "hashtags",
    "attachments",
    "updated_at",
    "extra",
    "content_hash",
    "attachment_text",
    "attachment_meta",
    "attachment_hash",
    "guide",
)


# ── 파일 입출력 ─────────────────────────────────────────────
def load_rows(path: str | Path) -> list[dict[str, Any]]:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    if isinstance(data, dict):
        items = data.get("items") or data.get("programs") or []
        return [item for item in items if isinstance(item, dict)]
    if isinstance(data, list):
        return [item for item in data if isinstance(item, dict)]
    raise ValueError(f"공고 목록 형식이 아닙니다: {path}")


def write_rows(path: str | Path, rows: list[dict[str, Any]], *, queue: bool = False) -> None:
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    if queue:
        payload: Any = {
            "version": QUEUE_VERSION,
            "generated_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            "count": len(rows),
            "items": rows,
        }
    else:
        payload = rows
    target.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def now_kst(now: dt.datetime | None = None) -> dt.datetime:
    """지금(한국 시간). 테스트에서 시각을 고정하려고 인자를 받는다."""
    moment = now or dt.datetime.now(dt.timezone.utc)
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=dt.timezone.utc)
    return moment.astimezone(KST)


def today_kst(now: dt.datetime | None = None) -> dt.date:
    return now_kst(now).date()


def kst_day_start_utc(now: dt.datetime | None = None) -> str:
    """오늘(KST) 0시를 UTC ISO 로 — DB created_at 비교용."""
    start = now_kst(now).replace(hour=0, minute=0, second=0, microsecond=0)
    return start.astimezone(dt.timezone.utc).isoformat(timespec="seconds")


def is_expired(row: dict[str, Any], today: dt.date | None = None) -> bool:
    """마감일(apply_end)이 오늘(KST)보다 앞섰나 — 마감일 당일은 아직 접수 중으로 본다."""
    return is_expired_end(row.get("apply_end"), today=today)


def is_expired_end(apply_end: str | None, *, today: dt.date | None = None) -> bool:
    """신청 마감일 하나로 판단 — 날짜가 아닌 글자(상시모집 등)·빈 값은 마감으로 보지 않는다."""
    text = str(apply_end or "").strip()
    if not text:
        return False
    try:
        end_date = dt.date.fromisoformat(text[:10])
    except ValueError:
        return False
    return end_date < (today or today_kst())


def notice_date(row: dict[str, Any]) -> dt.date | None:
    """원문 수정일(updated_at) 우선, 없으면 등록일(extra.registered_at) — YYYY-MM-DD 로 읽는다."""
    candidates = [row.get("updated_at")]
    extra = row.get("extra")
    if isinstance(extra, dict):
        candidates.append(extra.get("registered_at"))
    for value in candidates:
        text = str(value or "").strip()[:10].replace(".", "-").replace("/", "-").replace(" ", "")
        if len(text) != 10:
            continue
        try:
            return dt.date.fromisoformat(text)
        except ValueError:
            continue
    return None


def is_stale_notice(row: dict[str, Any], *, today: dt.date | None = None, days: int = STALE_NOTICE_DAYS) -> bool:
    """접수 기간이 없는데 원문 수정일이 오래된 공고인가 — 게시 60일을 넘긴 변경공고(2026-12-05).

    접수 기간이 적혀 있으면 날짜로 판단하므로 여기서 보지 않는다. 날짜를 모르는 공고(원문 수정일 없음)도
    보류하지 않는다 — 근거 없이 내리지 않는다는 규칙(CLAUDE.md 4항)과 같은 이유다.
    """
    if str(row.get("apply_end") or "").strip() or str(row.get("apply_start") or "").strip():
        return False
    day = notice_date(row)
    if day is None:
        return False
    return (today or today_kst()) - day > dt.timedelta(days=days)


def filter_closed(
    programs: Iterable[NormalizedProgram], *, today: dt.date | None = None
) -> tuple[list[NormalizedProgram], int]:
    """이미 신청이 끝난 공고를 수집 직후에 뺀다 — 돌려주는 값: (남은 공고, 뺀 건수).

    마감된 공고는 어차피 공개되지 않고( split_for_publish ) DB 에도 새로 들어가지 않는다.
    그런데도 수집 목록에 남겨 두면 첨부 다운로드·정렬 자리( --limit )·대기열만 쓴다
    (2026-12-04: 기업마당 응답에 마감 공고가 섞여 들어옴).
    이미 DB 에 공개된 공고의 마감 처리는 `expire` 가 그대로 맡는다.
    """
    day = today or today_kst()
    alive: list[NormalizedProgram] = []
    closed = 0
    for program in programs:
        if is_expired_end(program.apply_end, today=day):
            closed += 1
            continue
        alive.append(program)
    return alive, closed


def carry_over_pending(
    collected: Iterable[dict[str, Any]],
    previous: Iterable[dict[str, Any]],
    *,
    previously_public: Iterable[str] = (),
    today: dt.date | None = None,
    limit: int = CARRY_LIMIT,
) -> list[dict[str, Any]]:
    """어제 공개 스냅샷에 있었는데 오늘 수집 목록에는 없는 공고를 대기열에 이어 둔다.

    왜 필요한가: 하루 신규 상한(DAILY_NEW_LIMIT)을 넘어 미뤄진 공고는 DB 에 들어가지 않은 채
    `web/data/queue.json` 에만 남는데, 다음 날 수집이 그 파일을 **오늘 후보로 통째로 갈아 끼워**
    이월분이 사라졌다(2026-12-05 실측: 어제 발행분 110건 중 71건 404). 이 함수가 그 구멍을 막는다.

    기준 — ① 어제 공개 목록(`previously_public`)에 있던 것 ② 오늘 다시 수집되지 않은 것
    ③ 아직 마감 전 ④ 검증(quality) 통과 해설 ⑤ 게시 60일을 넘긴 '오래된 변경공고'가 아닌 것.
    돌려주는 값: 대기열에 이어 둘 행(최대 limit건, 마감 임박 → 조회수 순).
    """
    day = today or today_kst()
    seen = {str(row.get("id") or "") for row in collected if row.get("id")}
    public = {str(item) for item in previously_public if item}
    picked: list[dict[str, Any]] = []
    for row in previous:
        program_id = str(row.get("id") or "")
        if not program_id or program_id in seen or program_id not in public:
            continue
        if str(row.get("status") or "").lower() == "closed" or is_expired(row, day):
            continue
        if is_stale_notice(row, today=day):
            continue
        if not quality.publishable(row.get("guide")):
            continue
        seen.add(program_id)
        picked.append(dict(row))
    picked.sort(key=lambda item: (str(item.get("apply_end") or "9999-12-31"), -int(item.get("views") or 0)))
    return picked[:limit] if limit else picked


def row_to_program(row: dict[str, Any]) -> NormalizedProgram:
    """스냅샷·DB 행 → NormalizedProgram (첨부 내려받기·해시 계산을 다시 쓰기 위해)."""
    return NormalizedProgram(
        source=str(row.get("source") or ""),
        source_id=str(row.get("source_id") or ""),
        name=str(row.get("name") or ""),
        url=str(row.get("url") or ""),
        category=str(row.get("category") or ""),
        subcategory=str(row.get("subcategory") or ""),
        region=str(row.get("region") or "전국"),
        provider=str(row.get("provider") or ""),
        agency=str(row.get("agency") or ""),
        contact=str(row.get("contact") or ""),
        target=str(row.get("target") or ""),
        summary=str(row.get("summary") or ""),
        apply_method=str(row.get("apply_method") or ""),
        apply_start=row.get("apply_start") or None,
        apply_end=row.get("apply_end") or None,
        status=str(row.get("status") or "unknown"),
        views=int(row.get("views") or 0),
        hashtags=list(row.get("hashtags") or []),
        attachments=[dict(item) for item in row.get("attachments") or []],
        attachment_text=str(row.get("attachment_text") or ""),
        attachment_meta=[dict(item) for item in row.get("attachment_meta") or []],
        updated_at=row.get("updated_at") or None,
        extra=dict(row.get("extra") or {}),
    )


def attach_deadline_time(row: dict[str, Any], guide: dict[str, Any] | None) -> None:
    """해설에 뽑은 마감 시각(HH:MM)을 extra.deadline_time 에도 적는다 — guide 없이도 보게 (2026-12-21)."""
    time = str((guide or {}).get("deadline_time") or "").strip()
    if not time:
        return
    extra = dict(row.get("extra") or {})
    if extra.get("deadline_time") == time:
        return
    extra["deadline_time"] = time
    row["extra"] = extra


def program_to_row(program: NormalizedProgram, *, guide: dict[str, Any] | None = None) -> dict[str, Any]:
    row = program.to_dict()
    if guide is not None:
        row.update(refine.columns_from_guide(guide))
        row["guide"] = guide
        attach_deadline_time(row, guide)
    return row


def source_row(program: NormalizedProgram) -> dict[str, Any]:
    """방금 읽은 첨부 전문 → biz_program_sources 한 행. 수집(collect)과 리필(source-refill)이 같이 쓴다.

    스냅샷 행(program_to_row)의 attachment_text 는 발췌지만, 여기에는 자르지 않은 본문이 들어간다.
    """
    return {
        "program_id": program.id,
        "text": program.attachment_text or "",
        "meta": [dict(item) for item in program.attachment_meta or []],
        "attachment_hash": program.attachment_hash(),
    }


# ── 대기열 ──────────────────────────────────────────────────
def needs_refine(row: dict[str, Any]) -> bool:
    """해설이 없거나, 첨부 본문이 바뀌었으면 다시 가공한다."""
    guide = row.get("guide") or {}
    if not guide or (not guide.get("headline") and not guide.get("attachment_summary")):
        return True
    return str(guide.get("attachment_hash") or "") != str(row.get("attachment_hash") or "")


def _queue_bucket(row: dict[str, Any]) -> int:
    """대기열 우선순위 — 0: 이번 가공·반영으로 공개까지 갈 수 있는 행, 1: 스냅샷에서 quality 가 잘린 행.

    2026-12-26: `--include-refined` 대기열이 공개 스냅샷 행(`guide` 에 `quality` 가 없어 publishable=False)으로
    200칸을 채워, 정작 검증을 통과한 미공개 대기열(queue.json) 45건이 창 밖으로 밀렸다(매일 "검증 미달 195").
    2026-12-27: bucket 1 행은 `export_pending` 후보에서 아예 뺀다 — 스냅샷 트림 행(guide 에 attachment_hash·
    quality 가 없음)은 `needs_refine()` 이 늘 True 를 돌려주지만 `refine --keep-guide` 가 건드리지 않고
    `apply_refined` 는 `skipped_trimmed` 로 세기만 해, `--limit 200` 창을 채우고 실제 후보를 밀어냈다.
    """
    guide = row.get("guide") or {}
    if quality.publishable(guide):
        return 0
    if guide.get("headline") or guide.get("attachment_summary"):
        return 1  # 해설은 있으나 검증 기록이 없다 — refine --keep-guide 가 다시 검사하지 않는다
    return 0  # 해설이 없어 이번에 새로 만든다


def export_pending(
    rows: Iterable[dict[str, Any]],
    *,
    limit: int = 30,
    skip_closed: bool = True,
    only_missing: bool = True,
    today: dt.date | None = None,
) -> list[dict[str, Any]]:
    """반영 대기열을 고른다 — 반영까지 갈 수 있는 행(bucket 0)만, 조회수 내림차순 → 마감 임박순.

    2026-12-27: 해설은 있으나 `quality.publishable` 이 아닌 행(bucket 1 — 스냅샷에서 quality 가 트림된
    공개 글·검증 미달 대기열)은 `only_missing` 과 무관하게 후보에서 뺀다. 예전에는 창 뒤로만 보내
    `--limit 200` 을 이 행들이 채운 뒤 `apply_refined` 가 `skipped_trimmed` 로 세기만 했다.
    """
    picked: list[dict[str, Any]] = []
    for row in rows:
        if not row.get("id"):
            continue
        # DB 의 status 는 수집 때만 갱신되므로, 마감일로도 한 번 더 거른다
        if skip_closed and (str(row.get("status")) == "closed" or is_expired(row, today)):
            continue
        if _queue_bucket(row) == 1:
            continue
        if only_missing and not needs_refine(row):
            continue
        item = {key: row.get(key) for key in QUEUE_FIELDS if key in row}
        # 옛 기준(2026-11-30 이전)으로 적힌 후기는 원문을 다시 열어 7항대로 다시 쓴다 — 대기열에 이유를 붙인다
        if reviews.reviews_need_recollect(row.get("guide")):
            item["reviews_recollect"] = reviews.RECOLLECT_MESSAGE
        picked.append(item)
    # 반영까지 갈 수 있는 행(bucket 0)을 먼저 — 같은 bucket 안은 조회수 내림차순 → 마감 임박순
    picked.sort(
        key=lambda item: (
            _queue_bucket(item),
            -int(item.get("views") or 0),
            str(item.get("apply_end") or "9999-12-31"),
        )
    )
    return picked[:limit] if limit else picked


def refine_items(items: Iterable[dict[str, Any]], *, generated_at: dt.datetime | None = None) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for item in items:
        guide = refine.build_guide(item, generated_at=generated_at)
        guide["attachment_hash"] = str(item.get("attachment_hash") or "")
        row = {key: item.get(key) for key in QUEUE_FIELDS if key in item}
        row.update(refine.columns_from_guide(guide))
        row["guide"] = guide
        attach_deadline_time(row, guide)
        out.append(row)
    return out


def merge_rows(
    snapshot: Iterable[dict[str, Any]],
    refined: Iterable[dict[str, Any]],
    *,
    sync_state: bool = False,
) -> tuple[list[dict[str, Any]], int]:
    """가공 결과를 스냅샷에 합친다 — 스냅샷 순서를 지키고, 없는 id 는 무시한다.

    반환: (합친 행 목록, 실제로 바뀐 행 수)

    2026-12-17 — `sync_state=True` 면 **공고 상태·신청 기간도 최신 값으로 맞춘다**.
    DB 를 기준으로 스냅샷을 짜는 `ai_refine.snapshot` 이 이 값을 넘긴다. 예전에는 해설·한도·서류만
    옮겨서, DB 에서 마감(`closed`)이 된 글 5건(127583·128027·128172·128298·128346)이 스냅샷에서는
    계속 `open`/`soon` 으로 남았다(2026-12-17 4개 사이트 점검).

    기본값이 False 인 이유: 수집 대기열·규칙 가공 결과를 합칠 때는 그 행의 상태가 DB 보다 오래됐을 수 있다
    (`merged-refined`). 그 경로에서 옛 `open` 으로 마감 글을 되살리지 않도록, 상태를 기준으로 삼는
    호출자만 켜게 한다. 빈 값으로는 지우지 않는다 — 원문에 기간이 없을 때 스냅샷의 기간을 지우면 안 된다.

    2026-12-20 — `sync_state=True` 면 **해시태그(`hashtags`)도 DB 값으로 맞춘다**.
    이전 스냅샷 트림에서 마감 글 162건의 `hashtags` 가 빠졌는데, `merge_rows` 가 상태·기간만 복사하고
    `hashtags` 는 복사하지 않아 스냅샷을 다시 만들어도 복원되지 않았다. 목록의 소상공인 무관 판정
    (`isOffTopic`)이 제목+해시태그를 보므로, 마감 글 해시태그가 비면 무관 공고 3건이 목록에 되살아나
    목록·통계(331/135)가 운영자 화면(328/132)과 어긋났다. DB 값이 비어 있으면 스냅샷 값을 지우지 않는다.
    """
    by_id = {str(row.get("id")): row for row in refined if row.get("id")}
    merged: list[dict[str, Any]] = []
    changed = 0
    for row in snapshot:
        update = by_id.get(str(row.get("id")))
        if not update:
            merged.append(row)
            continue
        new_row = dict(row)
        for key in ("attachment_summary", "limit_text", "rate_text", "exclusions", "documents", "pitfalls", "guide"):
            if key in update:
                new_row[key] = update[key]
        if sync_state:
            for key in ("status", "apply_start", "apply_end"):
                value = update.get(key)
                if value:
                    new_row[key] = value
            tags = update.get("hashtags")
            if isinstance(tags, (list, tuple)) and tags:
                new_row["hashtags"] = [str(tag) for tag in tags]
        if new_row != row:
            changed += 1
        merged.append(new_row)
    return merged, changed


# ── 공개 게이트 ───────────────────────────────────────────────
def split_for_publish(
    rows: Iterable[dict[str, Any]],
    *,
    previously_public: Iterable[str] = (),
    today: dt.date | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """행을 '지금 공개할 것'과 '가공이 더 필요한 것'으로 나눈다.

    수집 직후 바로 사이트에 올리지 않는다(2026-12-01 사용자 결정). 공개 스냅샷에 남는 것은
    **어제 이미 공개됐고 이번에도 수집된 공고**뿐이다 — 갑자기 사라지지 않게 그대로 둔다.

    새 글은 규칙 해설이 검증을 통과해도 여기서 공개하지 않는다(2026-12-07). AI 가 쓴 해설이 검사를
    통과해 DB 에서 공개된 뒤(ai_refine.apply), `ai-snapshot`(ai_refine.snapshot)이 스냅샷에 넣는다.

    돌려주는 값: (공개할 행, 대기열에 둘 행)
    """
    keep = {str(item) for item in previously_public if item}
    day = today or today_kst()
    public: list[dict[str, Any]] = []
    pending: list[dict[str, Any]] = []
    for row in rows:
        program_id = str(row.get("id") or "")
        # 마감일이 지난 공고는 어제 공개됐더라도 다시 공개하지 않는다(2026-12-02)
        if is_expired(row, day):
            pending.append(row)
        elif program_id in keep:
            # 어제 공개된 글은 그대로 — 갑자기 사라지지 않게
            public.append(row)
        else:
            # 새 글 — AI 가 쓴 뒤에만 공개한다(규칙 해설은 초안)
            pending.append(row)
    return public, pending


def carry_over_attachments(
    programs: Iterable[NormalizedProgram],
    previous: Iterable[dict[str, Any]],
    hashes: dict[str, str] | None = None,
) -> int:
    """지난 스냅샷에 이미 추출해 둔 첨부 본문을 같은 공고에 다시 붙인다.

    수집은 매번 새 객체를 만들기 때문에, 이게 없으면 첨부 내려받기 한도(하루 30건)가 늘 같은
    앞쪽 공고에만 쓰여 나머지 공고는 영영 본문을 못 얻는다. 첨부 목록(이름·주소)이 그대로인 공고만 옮긴다.
    돌려주는 값: 본문을 되살린 공고 수.

    hashes: 넘기면 되살린 공고의 지난 attachment_hash 를 담는다. 되살린 본문은 발췌라서 그것으로 해시를
    다시 계산하면 전문으로 계산한 값과 달라진다 — 호출부가 지난 값을 그대로 써야 한다.
    """
    by_id = {str(row.get("id") or ""): row for row in previous if row.get("id")}
    restored = 0
    for program in programs:
        old = by_id.get(program.id)
        if not old:
            continue
        # 첨부를 3번 실패해 영구 보류한 공고는 그 표시도 이어 받는다 — 매일 다시 받지 않게
        old_extra = old.get("extra")
        if isinstance(old_extra, dict):
            for key in ("attach_fail", "attach_skip"):
                if old_extra.get(key):
                    program.extra[key] = old_extra[key]
        if not (old.get("attachment_text") or "").strip():
            continue
        if (old.get("attachments") or []) != [dict(item) for item in (program.attachments or [])]:
            continue
        program.attachment_text = str(old.get("attachment_text") or "")
        program.attachment_meta = [dict(item) for item in (old.get("attachment_meta") or [])]
        if hashes is not None:
            hashes[program.id] = str(old.get("attachment_hash") or "")
        restored += 1
    return restored


def public_ids(rows: Iterable[dict[str, Any]]) -> set[str]:
    """지금 공개 중인 공고 id (공개 스냅샷 또는 DB 에서)."""
    return {str(row.get("id") or "") for row in rows if row.get("id")}


# ── 반영 ────────────────────────────────────────────────────
def upsert_payload(row: dict[str, Any]) -> dict[str, Any]:
    """biz_upsert_program(payload) — DB 함수가 읽는 키만 담는다."""
    return {
        "id": row.get("id") or "",
        "source": row.get("source") or "",
        "source_id": row.get("source_id") or "",
        "name": row.get("name") or "",
        "url": row.get("url") or "",
        "category": row.get("category") or "",
        "subcategory": row.get("subcategory") or "",
        "region": row.get("region") or "전국",
        "provider": row.get("provider") or "",
        "agency": row.get("agency") or "",
        "contact": row.get("contact") or "",
        "target": row.get("target") or "",
        "summary": row.get("summary") or "",
        "apply_method": row.get("apply_method") or "",
        "apply_start": row.get("apply_start") or "",
        "apply_end": row.get("apply_end") or "",
        "status": row.get("status") or "unknown",
        "views": int(row.get("views") or 0),
        "hashtags": list(row.get("hashtags") or []),
        "attachments": list(row.get("attachments") or []),
        "updated_at": row.get("updated_at") or "",
        "extra": dict(row.get("extra") or {}),
        "content_hash": row.get("content_hash") or "",
        "attachment_text": row.get("attachment_text") or "",
        "attachment_meta": list(row.get("attachment_meta") or []),
        "attachment_hash": row.get("attachment_hash") or "",
    }


def refined_payload(row: dict[str, Any]) -> dict[str, Any]:
    """biz_apply_refined(payload) — 해설 컴럼 + refined_at 갱신."""
    guide = dict(row.get("guide") or {})
    guide.setdefault("attachment_hash", row.get("attachment_hash") or "")
    return {
        "id": row.get("id") or "",
        "content_hash": row.get("content_hash") or "",
        "attachment_hash": row.get("attachment_hash") or "",
        "attachment_summary": row.get("attachment_summary") or "",
        "limit_text": row.get("limit_text") or "",
        "rate_text": row.get("rate_text") or "",
        "exclusions": list(row.get("exclusions") or []),
        "documents": list(row.get("documents") or []),
        "pitfalls": list(row.get("pitfalls") or []),
        # 공고문에서 읽은 신청기간 — 비어 있으면 SQL 함수가 기존 값을 그대로 둔다(coalesce)
        "apply_start": row.get("apply_start") or "",
        "apply_end": row.get("apply_end") or "",
        "status": row.get("status") or "",
        "guide": guide,
        **({"clear_apply_end": True} if row.get("clear_apply_end") else {}),
    }


# ── AI 가 쓴 뒤에만 공개 ────────────────────────────────
# biz_programs.status 는 원래 공고 상태(open·soon·always·unknown·closed)다. 새 글은 'pending' 으로 들어가고
# 화면(web/lib/programs.ts)은 pending·skipped 를 읽지 않는다. AI 2차 가공(ai_refine.apply)이 검사를 통과한
# 해설을 쓰면 그때 공고 상태(publish_status)로 바뀌어 화면에 나온다.
PENDING_STATUS = "pending"
SKIPPED_STATUS = "skipped"  # AI 가 "이 글은 올리지 않는다"고 판단한 글 — 원문이 바뀌면 다시 pending
HIDDEN_STATUS = (PENDING_STATUS, SKIPPED_STATUS)
AI = "ai"


def is_ai(state: dict[str, Any] | None) -> bool:
    return bool(state) and (state or {}).get("refined_by") == AI


def is_hidden(state: dict[str, Any] | None) -> bool:
    """화면에 안 나오는 글인가 — DB 에 아직 없는 글(None)도 들어가면 pending 이므로 숨은 글이다."""
    return state is None or str(state.get("status") or "") in HIDDEN_STATUS


def upsert_status(row: dict[str, Any], state: dict[str, Any] | None) -> str | None:
    """규칙 경로가 DB 에 실어 보낼 status — None 이면 싣지 않는다(DB 값 유지).

    규칙 경로는 글을 공개로 올리지 못한다: 새 글은 pending, AI 를 기다리는 글은 그대로 둔다.
    이미 공개돼 있던 글(AI 도입 전 글 포함)의 상태 처리는 예전과 같다.
    """
    if state is None:
        return PENDING_STATUS
    current = str(state.get("status") or "")
    if current == PENDING_STATUS:
        return None
    if current == SKIPPED_STATUS:
        changed = str(row.get("content_hash") or "") != str(state.get("content_hash") or "")
        return PENDING_STATUS if changed else None
    return str(row.get("status") or "unknown")


def publish_status(row: dict[str, Any], *, today: dt.date | None = None) -> str:
    """AI 가 쓴 해설이 통과해 공개할 때 되돌릴 공고 상태 — 상시(always)·접수중·마감임박·기간 확인."""
    always = str((row.get("guide") or {}).get("apply_status") or "")
    if always:
        return always
    start, end = (str(row.get(key) or "")[:10] or None for key in ("apply_start", "apply_end"))
    return normalize.recruit_status(start, end, today or today_kst())


def expire_programs(
    db: Supabase,
    *,
    today: dt.date | None = None,
    dry_run: bool = False,
    now: dt.datetime | None = None,
) -> int:
    """마감일이 지난 공고를 내린다(status='closed') — 지우지 않으므로 모집 중인 공고는 그대로 쌓인다.

    돌려주는 값: 내린(드라이런이면 내릴) 공고 수.
    """
    return db.expire_programs(str(today or today_kst(now)), dry_run=dry_run)


def apply_refined(
    rows: Iterable[dict[str, Any]],
    db: Supabase | None,
    *,
    dry_run: bool = False,
    max_new: int = DAILY_NEW_LIMIT,
    now: dt.datetime | None = None,
    changed: list[str] | None = None,
) -> dict[str, int]:
    """가공 결과를 DB 에 반영한다.

    max_new: 하루(KST) 새로 넣는 공고 수 상한. 이미 공개된 글의 갱신은 상한과 무관하게 반영하고,
    상한을 넘은 새 공고는 다음 날로 미룬다(deferred) — 대량 발행 대신 매일 꾸준히 올린다.
    0 이나 음수면 상한 없음.

    changed: 넘기면 새로 들어갔거나 해설이 실제로 바뀐 공고 id 를 담는다 — IndexNow 로 알릴 주소.
    """
    counts = {
        "uploaded": 0,
        "inserted": 0,
        "deferred": 0,
        "refined": 0,
        "stale": 0,
        "missing": 0,
        "errors": 0,
        "rejected": 0,
        "skipped_trimmed": 0,
        "posts_created": 0,
        "posts_updated": 0,
        "posts_hidden": 0,
        "posts_skipped": 0,
        "kept_ai": 0,
    }
    rows = [row for row in rows if row.get("id")]

    # 글마다 지금 상태를 먼저 읽는다 — 새 글인지, AI 가 쓴 해설이 있는지에 따라 쓰는 것이 달라진다.
    # 못 읽으면 "새 글을 공개로 올리는" 사고가 날 수 있으므로 여기서 멈춘다(SupabaseError 를 그대로 올린다).
    states: dict[str, dict[str, Any]] = {}
    if db is not None and not dry_run:
        states = {str(state.get("id")): state for state in db.program_states([str(row.get("id")) for row in rows])}

    # 오늘 이미 넣은 공고 수를 빼서 남은 몫을 구한다(하루에 여러 번 돌아도 상한을 넘지 않게)
    existing = set(states)
    remaining: int | None = None
    if max_new > 0:
        if db is not None and not dry_run:
            remaining = max(0, max_new - db.count_created_since(kst_day_start_utc(now)))
        else:
            remaining = max_new

    for row in rows:
        # 목록 상한을 넘긴 해설은 공고를 버리지 않고 상한까지 잘라서 공개한다(2026-12-06)
        quality.fit_row(row)
        # 검증을 통과하지 못한 해설은 DB 에 쓰지 않는다 — DB 가 공개 원본이므로 여기서 막으면 공개도 막힌다
        guide = row.get("guide")
        if not quality.publishable(guide):
            # 스냅샷에서 quality 칸이 트림된 공개 글(해설은 있는데 검증 기록이 없다)은 반려할 해설이 아니다 — 따로 센다 (2026-12-26)
            if isinstance(guide, dict) and guide and "quality" not in guide:
                counts["skipped_trimmed"] += 1
            else:
                counts["rejected"] += 1
            continue
        is_new = str(row.get("id")) not in existing
        if is_new and remaining is not None and remaining <= 0:
            counts["deferred"] += 1
            continue
        if dry_run or db is None:
            counts["uploaded"] += 1
            counts["refined"] += 1
            if is_new:
                counts["inserted"] += 1
                if remaining is not None:
                    remaining -= 1
            if changed is not None:
                changed.append(str(row.get("id")))
            continue
        state = states.get(str(row.get("id")))
        # 규칙 경로는 숨은 글(새 글·AI 대기)의 status 를 공고 상태로 바꾸지 못한다 — 공개는 ai_refine.apply 만 한다
        status = upsert_status(row, state)
        meta = upsert_payload(row)
        refined = refined_payload(row)
        if status is None:
            meta.pop("status", None)
        else:
            meta["status"] = status
        if is_hidden(state):
            refined["status"] = ""  # biz_apply_refined 는 빈 값이면 DB 의 status 를 그대로 둔다
        try:
            result = db.upsert_program(meta)
            # AI 가 쓴 해설을 규칙 초안으로 덮어쓰지 않는다. 원문이 바뀌었으면 AI 대기열(changed)에 다시 오른다.
            applied = "kept_ai" if is_ai(state) else db.apply_refined(refined)
        except Exception as error:  # noqa: BLE001 - 호출부에서 요약해 보고한다
            # 어느 공고가 왜 실패했는지 남긴다 — 건수만 남기면 다음 수집·배포 로그에서 원인을 찾을 수 없다
            print(f"  ! 반영 실패 {row.get('id')} — {type(error).__name__}: {error}", file=sys.stderr)
            counts["errors"] += 1
            continue
        counts["uploaded"] += 1
        if result == "inserted":
            counts["inserted"] += 1
            if remaining is not None:
                remaining = max(0, remaining - 1)
        if applied == "kept_ai":
            counts["kept_ai"] += 1
        elif applied == "applied":
            counts["refined"] += 1
            # 해설의 웹 후기를 후기 게시판에도 후기별로 올린다(003 전 DB 면 건너뜀) — 해설 저장은 이미 끝났다
            synced = reviews.sync_community_summary(
                str(row.get("id") or ""),
                row.get("guide"),
                row.get("name"),
                str(row.get("id") or ""),
                db=db,
            )
            counts["posts_created"] += int(synced.get("created") or 0)
            counts["posts_updated"] += int(synced.get("updated") or 0)
            counts["posts_hidden"] += int(synced.get("hidden") or 0)
            if synced.get("skipped"):
                counts["posts_skipped"] += 1
        elif applied == "stale":
            counts["stale"] += 1
        else:
            counts["missing"] += 1
        # 새 글·해설이 실제로 바뀐 글만 검색엔진에 알린다(그대로인 글은 다시 보내지 않는다).
        # 아직 공개 전(pending)인 글 주소는 알리지 않는다 — AI 가 쓴 뒤 ai_refine.apply 가 알린다.
        if changed is not None and not is_hidden(state) and (result == "inserted" or applied == "applied"):
            changed.append(str(row.get("id")))
    return counts
