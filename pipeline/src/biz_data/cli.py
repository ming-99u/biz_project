"""수집·첨부 추출·2차 가공 CLI.

  python -m biz_data collect --source bizinfo --pages 10 --limit 300 --attachments 120 --out ../web/data/programs.json
  python -m biz_data collect --include-closed                     # 마감된 공고까지(기본은 신청 끝난 공고 제외)

**같은 날 두 번 수집하지 않는다** — 오늘(KST) 이미 정상 수집한 출처는 건너뛴다. 수집 이력은 첨부 캐시 폴더의
`.collect-state.json` 에 남기고(워크플로가 actions/cache 로 폴더를 보존한다) 날짜는 KST 로 비교한다.
수동 실행 뒤 예약 크론이 또 돌아 기업마당 하루 한도를 두 번 쓰던 일을 막는다(2026-12-06).
정말 한 번 더 받으려면 `--force`. 워크플로 파일은 고칠 필요가 없다 — 가드는 코드(collect) 안에 있다.
  python -m biz_data enrich --in ../web/data/programs.json --out ../web/data/programs.json --limit 40
  python -m biz_data extract downloads/공고문.hwp            # 첨부 텍스트 확인
  python -m biz_data fetch-attachment <url> --name 공고문.hwp  # 받아서 텍스트까지

  2차 가공(대기열 → 가공 → 반영):
  python -m biz_data export-pending --in ../web/data/programs.json --limit 20 --out pending_refine.json
  python -m biz_data refine --in pending_refine.json --out refined.json
  python -m biz_data apply-refined --in refined.json            # SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY 필요
  python -m biz_data apply-refined --in refined.json --dry-run   # 키 없이 payload 확인
  python -m biz_data apply-refined --in refined.json --max-new 30  # 하루 신규 공개 상한(기본 30, 0=없음)
  python -m biz_data apply-refined --in refined.json --no-indexnow # 새·갱신 URL 을 IndexNow 로 보내지 않는다
  python -m biz_data expire                                     # 마감일 지난 공고를 status=closed 로 내림
  python -m biz_data expire --today 2026-12-02 --dry-run         # 몇 건 내릴지 미리보기

  공고 요약문 재정제(원문 기호 ☞ ※ ㅇ 와 상투 문구 정리) — 이미 모인 스냅샷·DB 글:
  python -m biz_data tidy-notices --dry-run                    # 바뀔 문장만 본다
  python -m biz_data tidy-notices                              # web/data/programs.json 저장
  python -m biz_data tidy-notices --push                        # DB(biz_programs)까지 반영

  계산기·금리표 기준값(기준금리·상품별 금리·상환구조·소상공인 기준 → biz_calc_rules):
  python -m biz_data rules --dry-run            # 무엇이 들어갈지만 본다
  python -m biz_data rules                      # DB 에 반영(멱등) — SUPABASE 키 필요
  python -m biz_data rules --merge --slug funds # DB 에 있는 값 위에 바뀐 칸만

  AI 2차 가공(새 글은 AI 가 쓴 뒤에만 공개 — docs/ai-refine.md). MCP 도구와 같은 함수(ai_refine)를 탄다:
  python -m biz_data ai-export --limit 20 --budget-chars 300000 --out pending_refine.json   # 가공할 글·규칙·초안·원문 조각 (= MCP refine_next)
  python -m biz_data ai-apply --in refined_ready.json --dry-run       # 검사만 (= MCP refine_save)
  python -m biz_data ai-snapshot                                      # 공개 스냅샷을 DB 의 공개 상태에 맞춘다
  python -m biz_data mcp                                              # MCP 서버(stdio)

  공고문 전문(자르지 않은 첨부 본문 — DB 의 biz_program_sources, 스냅샷에는 발췌만 둔다):
  python -m biz_data collect … --sources-out /tmp/sources.json        # 이번에 읽은 전문을 커밋하지 않는 파일로
  python -m biz_data sources-apply --in /tmp/sources.json             # 그 파일을 DB 에 넣는다
  python -m biz_data source-refill --limit 10 --budget 240            # 전문이 안 채워진 글을 조금씩 다시 받는다(--dry-run)
  python -m biz_data repair-collapsed --before 2026-12-10 --api-pages 14  # 2026-12-10 이전에 잘려 들어간 값(금액·이메일)을 원문에서 되살린다(--apply 로 쓰기)

  스냅샷에 바로 해설까지 넣기(웹이 읽는 파일):
  python -m biz_data refine --in ../web/data/programs.json --out ../web/data/programs.json --flat

  웹 후기(규칙 7항) — 후기 1건 = 게시판 글 1건:
  python -m biz_data reviews-sync --dry-run            # 해설의 후기와 게시판 글을 맞춘다(미리보기)
  python -m biz_data reviews-sync --limit 20
  python -m biz_data review-patch --in patch.json       # 공개 글의 후기 문장만 바꾼다(expect 일치할 때만)

환경변수: BIZINFO_API_KEY(기업마당), GOV_API_KEY(K-Startup), SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
키는 출력·예외 메시지에 남기지 않는다.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from pathlib import Path

from . import (
    ai_refine,
    attachments,
    calc_rules,
    collect_guard,
    enrich,
    indexnow,
    pipeline,
    quality,
    refine,
    repair,
    reviews,
    selection,
    tidy,
)
from .models import MAX_ATTACHMENT_CHARS
from .sources import adapter
from .supabase import Supabase, SupabaseError

DEFAULT_STORE_CHARS = 1_500


def _write(path: Path, payload: object, *, compact: bool = False) -> None:
    """JSON 파일 쓰기 — `compact` 면 들여쓰기 없이(번들에 들어가는 데이터 파일용).

    2026-12-19: 공개 스냅샷은 웹 번들에 들어간다. `indent=2` 로 저장해 실제 파일이 상한보다 13% 컸고,
    그 파일이 그대로 번들에 들어갔다. 데이터 파일은 압축해 쓰고, 크기를 잴 때도 같은 형식을 쓴다
    (`biz_data.ai_refine.snapshot_bytes`).
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    body = (
        json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        if compact
        else json.dumps(payload, ensure_ascii=False, indent=2)
    )
    path.write_text(body + "\n", encoding="utf-8")


def _previous_rows(path: str | None) -> list[dict]:
    """지난 실행이 남긴 파일(공개 스냅샷·대기열)을 읽는다 — 없거나 깨졌으면 조용히 빈 목록."""
    if not path or not Path(path).exists():
        return []
    try:
        return pipeline.load_rows(path)
    except (OSError, ValueError):
        return []


def _log_run(
    db: object | None,
    source: str,
    *,
    started: dt.datetime | None = None,
    fetched: int = 0,
    inserted: int = 0,
    updated: int = 0,
    skipped: int = 0,
    ok: bool = True,
    message: str = "",
) -> None:
    """실행 한 번을 `biz_collect_runs` 에 남긴다 — /admin '최근 수집'이 이 표를 읽는다(2026-12-19).

    예전에는 `supabase.log_run()` 이 정의만 있고 **아무도 부르지 않아**, 운영자 화면의 '최근 수집'이
    늘 "수집 기록이 아직 없어요" 였다. 수집(collect)과 적재(apply-refined)가 끝날 때 한 줄씩 남긴다.
    기록 실패는 수집·적재를 막지 않는다(log_run 이 SupabaseError 를 삼킨다).
    """
    log = getattr(db, "log_run", None)
    if not callable(log):
        return
    now = dt.datetime.now(dt.UTC)
    try:
        log(
            {
                "source": source,
                "started_at": (started or now).isoformat(),
                "finished_at": now.isoformat(),
                "fetched": int(fetched),
                "inserted": int(inserted),
                "updated": int(updated),
                "skipped": int(skipped),
                "ok": bool(ok),
                "message": (message or "")[:500],
            }
        )
    except Exception:  # noqa: BLE001, S110 - 실행 기록은 없어도 수집을 막지 않는다
        pass


def _progress(program, meta) -> None:
    if meta.get("chars"):
        print(f"  · {program.source_id} {str(meta.get('name', ''))[:40]} → {meta.get('method')} {meta['chars']:,}자", flush=True)
    else:
        print(f"  ! {program.source_id} {str(meta.get('name', ''))[:40]} → {str(meta.get('warning', '실패'))[:80]}", flush=True)


# 수집 기본값 — 갓 올라온 공고까지 후보에 넣는다(한 페이지 100건).
# 예전 3페이지(300건)·120건으로는 등록 직후 공고가 조회수 정렬에 밀려 후보에 들지 못했다.
DEFAULT_PAGES = 10
DEFAULT_LIMIT = 300


def _collection_priority(program, known_ids: set[str], today: dt.date) -> tuple:
    """저장 우선순위 — ① 마감 지난 공고는 맨 뒤 ② 아직 공개 안 된 신규 ③ 마감 임박 ④ 조회수.

    예전에는 조회수만 보고 잘라서, 방금 올라온 공고(조회수 0)가 늘 뒤로 밀렸다.
    신규·미공개 공고를 앞에 세워야 첨부 예산도 그쪽에 먼저 쓰인다(enrich 는 앞에서부터 받는다).
    """
    expired = 1 if pipeline.is_expired({"apply_end": program.apply_end}, today) else 0
    fresh = 0 if program.id not in known_ids else 1
    return (expired, fresh, program.apply_end or "9999-12-31", -program.views, program.source_id)


def _attach_config(args: argparse.Namespace) -> enrich.AttachConfig:
    return enrich.AttachConfig(
        max_files=args.attachment_files,
        max_file_bytes=args.attachment_bytes,
        max_chars=args.attachment_chars,
        budget_seconds=args.budget,
        cache_dir=Path(args.cache_dir) if getattr(args, "cache_dir", None) else None,
    )


# ── 수집 ────────────────────────────────────────────────────
def cmd_collect(args: argparse.Namespace) -> int:
    started_at = dt.datetime.now(dt.UTC)
    today = dt.date.fromisoformat(args.today) if getattr(args, "today", None) else pipeline.today_kst()
    # 하루 한 번만 수집한다 — 오늘(KST) 이미 정상 수집한 출처는 API 를 다시 두드리지 않는다.
    # (수동 실행 뒤 예약 크론이 또 돌아 기업마당 하루 한도를 두 번 쓰던 일, 2026-12-06)
    state_file = collect_guard.state_path(getattr(args, "cache_dir", None), getattr(args, "state", None))
    state = collect_guard.load(state_file)
    if not args.force and collect_guard.already_collected_today(state, args.source, today):
        done = (state.get("sources") or {}).get(args.source, {}).get("last_success")
        print(
            f"= {args.source} 는 오늘({today}) 이미 수집을 마쳤습니다({str(done)[:16]}) — 건너뜁니다. "
            "정말로 한 번 더 받으려면 --force 로 실행하세요.",
            flush=True,
        )
        return 0

    source = adapter(args.source)
    attach_config = _attach_config(args)
    try:
        if args.source == "bizinfo":
            programs = source.collect(pages=args.pages, category=args.category)
        else:
            programs = source.collect(pages=args.pages)
    except Exception as error:  # 실패는 기록해 두고 그대로 올린다 — 다음 실행이 다시 받는다
        collect_guard.save(
            state_file, collect_guard.mark(state, args.source, ok=False, error=f"{type(error).__name__}: {error}")
        )
        raise

    # 이미 마감된 공고는 여기서 뺀다 — 어차피 공개되지 않는 글이 첨부 다운로드·limit 자리·대기열을 쓰지 않게.
    # (기업마당 응답에 마감 공고가 섞여 들어온다, 2026-12-04)
    if not args.include_closed:
        programs, closed = pipeline.filter_closed(programs, today=today)
        if closed:
            print(f"이미 마감된 공고 {closed}건 제외 — 첨부·목록 자리를 쓰지 않습니다", flush=True)

    # 소상공인과 무관한 공고(농림·어업, 유기질비료·청년어촌, 데이터센터 등)도 뺀다 —
    # 목록에 섞이면 사장님이 받을 수 없는 공고를 보게 된다 (2026-12-04, pipeline/src/biz_data/selection.py).
    # `--include-out-of-scope` 로 끄고 전부 볼 수 있다.
    if not getattr(args, "include_out_of_scope", False):
        kept, dropped = selection.split_by_scope(programs)
        if dropped:
            print(f"소상공인 무관 공고 {len(dropped)}건 제외", flush=True)
            for program, reason in dropped[:5]:
                print(f"  - [{reason}] {str(getattr(program, 'name', ''))[:50]}", flush=True)
        programs = kept

    # 남길 공고를 먼저 정하고 첨부를 받는다.
    # (예전에는 수집 직후 앞쪽 30건에서 첨부를 받은 뒤 정렬·절단해서, 버려질 공고에 첨부를 쓰고
    #  실제로 저장되는 공고는 본문 없이 남았다 — 2026-12-01 실측 5/120건)
    # 지난번에 이미 추출한 첨부 본문은 다시 받지 않는다 — 하루 한도(30건)가 늘 같은 공고에만 쓰이지 않게
    previous_public = _previous_rows(args.out)
    previous = previous_public + _previous_rows(args.queue_out)
    known_ids = pipeline.public_ids(previous_public)
    # 정렬도 같은 기준일을 쓴다 — `--today` 로 날짜를 고정했는데 여기서 실제 오늘을 쓰면
    # 그 날짜에 아직 접수 중인 공고가 '마감'으로 뒤로 밀려 첨부·목록 자리에서 빠진다(2026-12-06 테스트).
    programs.sort(key=lambda p: _collection_priority(p, known_ids, today))  # --today 를 주면 그 날짜 기준
    fresh = sum(1 for program in programs if program.id not in known_ids)
    print(f"수집 후보 {len(programs)}건 (신규·미공개 {fresh}건) — 신규 우선 → 마감임박 → 조회수", flush=True)
    if args.limit:
        programs = programs[: args.limit]
    kept_hash: dict[str, str] = {}  # 본문을 이어 받은 공고 → 지난 attachment_hash
    if previous:
        restored = pipeline.carry_over_attachments(programs, previous, kept_hash)
        if restored:
            print(f"지난 스냅샷·대기열의 첨부 본문 되살림: {restored}건", flush=True)
    if args.attachments:
        stats = enrich.enrich(programs, config=attach_config, limit=args.attachments, progress=_progress)
        print(
            f"첨부: 시도 {stats.tried} · 성공 {stats.ok} · 실패 {stats.failed} · 건너뜀 {stats.skipped}"
            f" · {stats.chars:,}자",
            flush=True,
        )
        for warning in stats.warnings[:3]:
            print(f"  ! {warning}", flush=True)

    # 이번 실행에서 첨부를 읽은(읽으려 한) 공고의 전문을 커밋하지 않는 파일로 내보낸다 — `sources-apply` 가 DB 에 넣는다.
    # 본문을 이어 받은 공고(발췌뿐)는 싣지 않는다. 그 전문은 이미 DB 에 있거나 `source-refill` 이 채운다.
    if args.sources_out:
        sources = [pipeline.source_row(p) for p in programs if p.attachment_meta and p.id not in kept_hash]
        _write(Path(args.sources_out), sources)
        print(f"전문 {len(sources)}건({sum(len(row['text']) for row in sources):,}자) → {args.sources_out}", flush=True)

    # AI 가 쓴 해설은 규칙 해설로 덮어쓰지 않는다(공개 스냅샷에서도) — 원문이 바뀌면 AI 대기열(changed)이 다시 쓴다
    ai_guides = {str(row.get("id")): row["guide"] for row in previous_public if pipeline.is_ai(row.get("guide"))}
    rows: list[dict] = []
    for program in programs:
        guide = ai_guides.get(program.id)
        # 첨부 해시는 전문 기준이다. 이어 받은 본문은 발췌라서 다시 계산하지 않고 지난 값을 그대로 쓴다
        # (다시 계산하면 수집 이튿날 해시가 바뀌어 AI 대기열에 changed 로 한 번 더 오른다).
        attachment_hash = kept_hash.get(program.id) or program.attachment_hash()
        if guide is None and not args.no_refine:
            guide = refine.build_guide(program.to_dict())
            guide["attachment_hash"] = attachment_hash
        row = pipeline.program_to_row(program, guide=guide)
        row["attachment_hash"] = attachment_hash
        # 저장 길이를 줄인다 — 규칙 해설은 앞 8천자(RULE_CHARS)로 계산하고 파일에는 발췌만 둔다(전문은 --sources-out)
        text = row.get("attachment_text") or ""
        if args.store_chars and len(text) > args.store_chars:
            row["attachment_text"] = text[: args.store_chars].rstrip() + "…"
        rows.append(row)

    # 공개 스냅샷에는 어제 공개된 공고만 남긴다. 새 글은 대기열 파일로 넘겨 DB 에 비공개(pending)로 들어가고,
    # AI 가 쓴 해설이 검사를 통과한 뒤 `ai-snapshot` 이 스냅샷에 넣는다(docs/ai-refine.md).
    public, pending = pipeline.split_for_publish(rows, previously_public=pipeline.public_ids(previous_public), today=today)
    # 어제 공개 목록에 있었는데 오늘 다시 수집되지 않은 공고(하루 상한을 넘어 이월된 분)를 대기열에 이어 둔다.
    # 이게 없으면 오늘 대기열이 어제 이월분을 덮어써 미공개 공고가 증발한다(2026-12-05).
    carried = pipeline.carry_over_pending(
        rows, previous, previously_public=pipeline.public_ids(previous_public), today=today
    )
    if args.out:
        # 웹 번들에 들어가는 공개 스냅샷 — 압축해 쓴다(크기는 ai_refine.snapshot_bytes 와 같은 형식)
        _write(Path(args.out), public, compact=True)
        print(f"{len(public)}건 공개 → {args.out}", flush=True)
    else:
        print(json.dumps(public, ensure_ascii=False, indent=2))
    queue_count = 0
    if args.queue_out:
        queue_rows = rows + carried
        queue_count = len(queue_rows)
        _write(Path(args.queue_out), queue_rows, compact=True)
        print(
            f"대기열 {len(queue_rows)}건(오늘 {len(rows)} · 이어 받은 이월 {len(carried)}) → {args.queue_out}",
            flush=True,
        )
        for row in pending[:5]:
            print(f"  · 보류 {str(row.get('name') or row.get('id'))[:40]} — {quality.pending_reason(row.get('guide'))}", flush=True)
    counts: dict[str, int] = {}
    for row in public:
        counts[row["status"]] = counts.get(row["status"], 0) + 1
    print("공개 상태:", ", ".join(f"{k} {v}" for k, v in sorted(counts.items())))
    with_text = sum(1 for row in public if row.get("attachment_text"))
    print(f"공개분 첨부 본문: {with_text}/{len(public)}건 · 보류 {len(pending)}건")
    # 오늘 수집을 마쳤다고 남긴다 — 같은 날 두 번째 실행은 --force 없이 건너뛴다
    collect_guard.save(state_file, collect_guard.mark(state, args.source, ok=True, count=len(rows)))
    # 운영자 화면(/admin)의 '최근 수집' — 이 한 줄이 없어 그 칸이 늘 비어 있었다(2026-12-19)
    _log_run(
        _optional_db(),
        args.source,
        started=started_at,
        fetched=len(rows),
        skipped=len(pending),
        ok=True,
        message=f"공개 {len(public)}건 · 대기열 {queue_count}건 · 보류 {len(pending)}건",
    )
    return 0


def cmd_enrich(args: argparse.Namespace) -> int:
    rows = pipeline.load_rows(args.input)
    programs = [pipeline.row_to_program(row) for row in rows]
    originals = {program.id: row for program, row in zip(programs, rows)}
    stats = enrich.enrich(
        programs,
        config=_attach_config(args),
        limit=args.limit,
        only_missing=not args.all,
        progress=_progress,
    )
    out_rows = []
    for program in programs:
        row = program.to_dict()
        original = originals.get(program.id, {})
        for key in ("guide", "attachment_summary", "limit_text", "rate_text", "exclusions", "documents", "pitfalls"):
            if key in original:
                row[key] = original[key]
        out_rows.append(row)
    _write(Path(args.out), out_rows)
    print(f"첨부 시도 {stats.tried}건 · 성공 {stats.ok} · 실패 {stats.failed} · 글자 {stats.chars:,} → {args.out}")
    for warning in stats.warnings[:3]:
        print("주의:", warning)
    return 0


# ── 2차 가공 ────────────────────────────────────────────────
def cmd_export_pending(args: argparse.Namespace) -> int:
    if args.input:
        rows = pipeline.load_rows(args.input)
        source = args.input
        # 같은 폴더에 대기열 파일(queue.json)이 있으면 함께 읽는다 — 하루 30건 상한을 넘어
        # 다음 날로 미룬 공고는 여기에만 남아 있고, 공개 스냅샷(programs.json)에는 없다(2026-12-05).
        # (워크플로는 지금도 programs.json 을 넘기므로 여기서 합치지 않으면 이월분이 영영 공개되지 않는다)
        queue_path = Path(args.input).with_name("queue.json")
        if queue_path.exists() and queue_path.resolve() != Path(args.input).resolve():
            seen = {str(row.get("id")) for row in rows if row.get("id")}
            extra = [row for row in pipeline.load_rows(queue_path) if str(row.get("id")) not in seen]
            if extra:
                rows = rows + extra
                source = f"{args.input} + queue.json(이월 {len(extra)}건)"
    else:
        db = Supabase.from_env()
        if db is None:
            print("SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY 가 없습니다. --in 파일을 주거나 시크릿을 넣으세요.", file=sys.stderr)
            return 2
        rows = db.pending(args.limit)
        source = "biz_refine_queue"
    items = pipeline.export_pending(
        rows,
        limit=args.limit,
        skip_closed=not args.include_closed,
        only_missing=not args.include_refined,
    )
    pipeline.write_rows(args.out, items, queue=True)
    print(f"대기열 {len(items)}건 ({source}) → {args.out}")
    if args.limit and len(items) >= args.limit and len(rows) > args.limit:
        print(f"  --limit {args.limit} 에 걸려 남은 {len(rows) - len(items)}건은 다음 실행으로 미룹니다")
    return 0


def cmd_refine(args: argparse.Namespace) -> int:
    rows = pipeline.load_rows(args.input)
    if args.keep_guide:
        # 이미 계산된 해설(전문으로 만든 것)은 그대로 두고 빈 것만 채운다
        pending = [row for row in rows if not (row.get("guide") or {}).get("headline")]
        refined = {row.get("id"): row for row in pipeline.refine_items(pending)}
        rows = [refined.get(row.get("id"), row) for row in rows]
    else:
        rows = pipeline.refine_items(rows)
    pipeline.write_rows(args.out, rows, queue=not args.flat)
    with_guide = sum(1 for row in rows if (row.get("guide") or {}).get("headline"))
    print(f"가공 {len(rows)}건(해설 {with_guide}건) → {args.out}")
    return 0


def cmd_expire(args: argparse.Namespace) -> int:
    db = Supabase.from_env()
    if db is None:
        print("SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY 가 필요합니다(DB 의 마감 공고를 내려야 합니다).", file=sys.stderr)
        return 2
    try:
        today = dt.date.fromisoformat(args.today) if args.today else None
        count = pipeline.expire_programs(db, today=today, dry_run=args.dry_run)
    except SupabaseError as error:
        print(f"오류: {error}", file=sys.stderr)
        return 3
    mode = "드라이런 — " if args.dry_run else ""
    verb = "내릴 예정" if args.dry_run else "내림(status=closed)"
    print(f"{mode}마감일이 지난 공고 {count}건 {verb}")
    return 0


def cmd_apply_refined(args: argparse.Namespace) -> int:
    started_at = dt.datetime.now(dt.UTC)
    rows = [row for row in pipeline.load_rows(args.input) if row.get("id")]
    db = Supabase.from_env()
    if db is None and not args.dry_run:
        print("SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY 가 없습니다. --dry-run 으로 payload 를 확인하거나 시크릿을 넣으세요.", file=sys.stderr)
        return 2
    expired = 0
    if db is not None and not args.dry_run:
        # 반영 전에 마감일이 지난 공고를 먼저 내린다 — 지우지 않고 status='closed'
        # (따로 워크플로 단계를 둘 필요 없이 apply-refined 가 매일 이 일을 같이 한다)
        try:
            expired = pipeline.expire_programs(db)
        except SupabaseError as error:
            print(f"주의: 마감 공고 내리기 실패 — {error}", file=sys.stderr)
    try:
        changed: list[str] = []
        counts = pipeline.apply_refined(rows, db, dry_run=args.dry_run, max_new=args.max_new, changed=changed)
    except SupabaseError as error:
        print(f"오류: {error}", file=sys.stderr)
        return 3
    mode = "드라이런" if args.dry_run else "반영"
    if not args.dry_run:
        # 운영자 화면 '최근 수집' — 실제로 DB 에 들어간 결과를 남긴다(2026-12-19)
        _log_run(
            db,
            "apply-refined",
            started=started_at,
            fetched=len(rows),
            inserted=counts["inserted"],
            updated=max(0, counts["uploaded"] - counts["inserted"]),
            skipped=counts["rejected"] + counts.get("deferred", 0) + counts.get("skipped_trimmed", 0),
            ok=counts["errors"] == 0,
            message=(
                f"적재 {counts['uploaded']} · 해설 {counts['refined']} · 오류 {counts['errors']}"
                f" · 검증 미달 {counts['rejected']} · 스냅샷 검증 기록 없음 {counts.get('skipped_trimmed', 0)} · 마감 내림 {expired}"
            ),
        )
    if expired:
        print(f"마감 지난 공고 {expired}건 내림(status=closed)")
    print(
        f"{mode} {len(rows)}건 — 적재 {counts['uploaded']}(신규 {counts['inserted']}) · 해설 {counts['refined']} · "
        f"오래된 요청 {counts['stale']} · 없음 {counts['missing']} · 오류 {counts['errors']}"
        f" · 검증 미달로 제외 {counts['rejected']}"
        + (f" · 스냅샷 검증 기록 없어 건너뜀 {counts['skipped_trimmed']}" if counts.get("skipped_trimmed") else "")
    )
    if counts.get("skipped_trimmed"):
        print(
            f"  공개 스냅샷에서 quality 칸이 잘린 공개 글 {counts['skipped_trimmed']}건 — 반영할 해설이 없어 건너뜁니다"
            " (대기열은 검증 통과분이 먼저 오도록 바뀌었습니다)"
        )
    if counts.get("deferred"):
        print(f"  하루 신규 상한({args.max_new}건)을 넘어 다음 날로 미룬 {counts['deferred']}건 — 대기열에 그대로 남습니다")
    if counts.get("inserted") and not args.dry_run:
        print(f"  새 글 {counts['inserted']}건은 비공개(pending)로 들어갔습니다 — AI 가 쓴 해설이 검사를 통과하면 공개됩니다")
    if counts.get("kept_ai"):
        print(f"  AI 가 쓴 해설 {counts['kept_ai']}건은 규칙 해설로 덮어쓰지 않았습니다")
    if counts.get("posts_created") or counts.get("posts_updated") or counts.get("posts_hidden"):
        print(
            f"  후기 게시판 — 새 글 {counts['posts_created']} · 고침 {counts['posts_updated']} · "
            f"숨김 {counts['posts_hidden']}"
        )
    if counts.get("posts_skipped"):
        print(f"  후기 게시판 적재를 건너뛴 글 {counts['posts_skipped']}건 — {reviews.MIGRATION_HINT}")
    if not args.dry_run and not args.no_rules:
        # 계산기·금리표 기준값도 함께 맞춘다 — 웹은 이 표를 읽으므로, 파일(web/data/calc-rules.json)만 고쳐도
        # 다음 수집에서 DB 에 들어가 배포 없이 화면에 반영된다. 표가 없으면(004 전) 그 줄만 건너뛴다.
        try:
            synced = calc_rules.sync_rules(db, calc_rules.load_rules())
            print(f"  계산기 기준값 {len(synced)}건 반영(biz_calc_rules) — {', '.join(item['slug'] for item in synced)}")
        except (calc_rules.CalcRulesError, SupabaseError) as error:
            print(f"  계산기 기준값은 건너뜀 — {error}", file=sys.stderr)
    if not args.dry_run and not args.no_indexnow:
        # 새·갱신 공고 주소를 IndexNow 로 알린다 — ChatGPT Search(Bing 인덱스)가 당일 후보에 올린다.
        # 실패해도 반영은 이미 끝났으므로 종료 코드를 바꾸지 않는다(다음 실행이 다시 보낸다).
        result = indexnow.submit(changed)
        if result["skipped"]:
            print(f"  IndexNow 건너뜀 — {result['skipped']}")
        elif result["error"]:
            print(f"  IndexNow 실패 — {result['error']}", file=sys.stderr)
        else:
            print(f"  IndexNow 전송 — URL {result['urls']}건 (HTTP {result['status']})")
    return 0 if counts["errors"] == 0 else 1


def cmd_ai_export(args: argparse.Namespace) -> int:
    """피클 쪽 AI 2차 가공 대기열 — MCP refine_next 와 같은 함수(ai_refine.queue)."""
    payload = ai_refine.queue(_require_db(), limit=args.limit, budget_chars=args.budget_chars)
    _write(Path(args.out), payload)
    chars = sum(item["source"]["chars"] for item in payload["items"])
    print(f"AI 가공 대기 {payload['counts']} · 원문 {chars:,}자 → {args.out}")
    return 0


def cmd_sources_apply(args: argparse.Namespace) -> int:
    """수집이 내보낸 전문(collect --sources-out)을 biz_program_sources 에 넣는다 — 스냅샷에는 발췌만 있다."""
    rows = [row for row in _previous_rows(args.input) if row.get("program_id")]
    chars = sum(len(row.get("text") or "") for row in rows)
    if args.dry_run or not rows:
        print(f"{'드라이런 — ' if args.dry_run else ''}넣을 전문 {len(rows)}건({chars:,}자)")
        return 0
    db = _require_db()
    failed = 0
    for row in rows:
        try:
            db.upsert_source({key: row.get(key) for key in ("program_id", "text", "meta", "attachment_hash")})
        except SupabaseError as error:
            failed += 1
            if failed <= 3:
                print(f"  ! {row['program_id']} — {error}", file=sys.stderr)
    print(f"전문 {len(rows) - failed}/{len(rows)}건({chars:,}자) 저장(biz_program_sources)")
    if failed:
        print("  표가 없다면 pipeline/sql/007_biz_program_sources.sql 을 먼저 실행하세요 — 못 넣은 글은 source-refill 이 다시 채웁니다", file=sys.stderr)
    return 0 if not failed else 1


def cmd_source_refill(args: argparse.Namespace) -> int:
    """전문이 안 채워진 글을 조금씩 다시 받는다 — 무엇을 고를지는 ai_refine.refill 이 정한다."""
    report = ai_refine.refill(_require_db(), limit=args.limit, budget=args.budget, dry_run=args.dry_run, cache_dir=args.cache_dir)
    if args.dry_run:
        print(f"드라이런 — 다시 받을 글 {len(report['targets'])}건 · remaining={report['remaining']}")
        for program_id in report["targets"]:
            print(f"  · {program_id}")
        return 0
    print(f"filled={len(report['filled'])} failed={len(report['failed'])} remaining={report['remaining']}")
    for program_id in report["failed"]:
        print(f"  ! 못 읽음 {program_id} — {ai_refine.REFILL_TRIES}번까지 다시 시도하고, 그 뒤에는 고르지 않습니다")
    return 0


def cmd_ai_apply(args: argparse.Namespace) -> int:
    """피클이 쓴 결과 반영 — MCP refine_save 와 같은 함수(ai_refine.apply)."""
    payload = json.loads(Path(args.input).read_text(encoding="utf-8"))
    report = ai_refine.apply(_require_db(), payload if isinstance(payload, dict) else {}, dry_run=args.dry_run)
    if args.report:
        _write(Path(args.report), report)
    print(" ".join(f"{key}={value}" for key, value in report["counts"].items()))
    for item in report["rejected"]:
        print(f"  · 반려 {item['id']} — {' · '.join(item['problems'][:3])}")
    for item in report["errors"]:
        print(f"  ! 실패 {item['id']} — {item['error']}", file=sys.stderr)
    return 0 if not report["errors"] else 1


def cmd_ai_snapshot(args: argparse.Namespace) -> int:
    """공개 스냅샷을 DB 의 공개 상태·AI 해설에 맞춘다 — 무엇을 넣고 뺄지는 ai_refine.snapshot 이 정한다."""
    public = _previous_rows(args.snapshot)
    rows, counts = ai_refine.snapshot(_require_db(), public, _previous_rows(args.queue))
    # 파일은 웹 번들에 들어간다 — 넘치면 본문·해설을 덜어 상한 안으로 줄인다(2026-12-09)
    rows, trimmed = ai_refine.trim_snapshot(rows)
    # 크기는 **저장하는 그 형식**으로 잰다 — 재는 값과 쓰는 값이 다르면 상한을 넘긴 파일이 나간다(2026-12-19)
    size = ai_refine.snapshot_bytes(rows)
    if rows != public and not args.dry_run:
        _write(Path(args.snapshot), rows, compact=True)
    mode = "드라이런 — " if args.dry_run else ""
    print(
        f"{mode}공개 스냅샷 {len(rows)}건 — DB 공개분에서 채움 · 새 글 {counts['added']}건 · "
        f"해설 {counts['updated']}건 맞춤 · 비공개·삭제 글 {counts['removed']}건 뺌"
        f"(DB에 없는 글 {counts.get('pruned', 0)}건 포함) · {size:,}바이트({trimmed}) → {args.snapshot}"
    )
    return 0


def cmd_mcp(args: argparse.Namespace) -> int:
    from . import mcp_server  # mcp 패키지는 이 명령에서만 필요하다

    mcp_server.main()
    return 0


def _optional_db() -> Supabase | None:
    """DB 가 없어도 되는 자리(수집 기록)용 — 환경이 없으면 None(그냥 건너뛴다)."""
    try:
        return Supabase.from_env()
    except Exception:  # noqa: BLE001 - 기록은 부가 기능이다
        return None


def _require_db() -> Supabase:
    db = Supabase.from_env()
    if db is None:
        raise SupabaseError("SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY 가 없습니다.")
    return db


def cmd_repair_collapsed(args: argparse.Namespace) -> int:
    """2026-12-10 이전에 잘려 들어간 값(금액·이메일·날짜)을 원문에서 되살린다 — 증거가 있을 때만 덮어쓴다."""
    db = Supabase.from_env()
    if db is None:
        print("SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY 가 필요합니다(글·전문을 읽고 고쳐야 합니다).", file=sys.stderr)
        return 2
    ids = [value.strip() for value in (args.ids or "").split(",") if value.strip()]
    # `PBLN_000000000128033` 만 적어도 되게 — DB 의 id 는 `bizinfo:PBLN_…` 형식이다
    ids = [value if ":" in value else f"bizinfo:{value}" for value in ids]
    if not ids and not args.before:
        ids = repair.known_damage_ids()

    daily: list[dict] = []
    if args.api_pages:
        try:
            from .sources.bizinfo import Bizinfo

            source = Bizinfo()
            for page in range(1, args.api_pages + 1):
                items, total = source.fetch(page)
                daily.extend(source.to_normalized(raw).to_dict() for raw in items)
                if len(items) < source.page_size or page * source.page_size >= total:
                    break
            print(f"출처 목록 {len(daily)}건을 받아 요약·지원대상 대조에 씁니다")
        except RuntimeError as error:
            print(f"출처 목록을 받지 못했습니다({error}) — 요약·지원대상은 건너뜁니다", file=sys.stderr)

    report = repair.repair(
        db,
        ids=ids,
        before=args.before if not ids else None,
        limit=args.limit,
        dry_run=not args.apply,
        api_pages=args.api_pages,
        budget=args.budget,
        cache_dir=args.cache_dir,
        daily=daily or None,
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))
    print(
        f"복구 {'대상' if not args.apply else '완료'} {len(report['restored'])}건 · 칸 {report['fields']}개 · "
        f"그대로 {len(report['unchanged'])}건 · 실패 {len(report['failed'])}건"
    )
    if not args.apply and report["restored"]:
        print("미리보기입니다 — 실제로 쓰려면 --apply 를 붙이세요")
    # 한 건이 실패해도(첨부 링크 만료·스캔본) 다음 단계(--apply)를 막지 않는다 — 모두 실패했을 때만 빨간불
    if report["failed"] and not report["restored"] and not report["unchanged"]:
        return 1
    return 0


def cmd_tidy_notices(args: argparse.Namespace) -> int:
    rows = pipeline.load_rows(args.input)
    tidied, changed = tidy.tidy_rows(rows)
    print(f"다듬을 글 {len(changed)}/{len(rows)}건 (칸: summary·target·apply_method)")
    for program_id, diffs in changed[: args.show]:
        print(f"  · {program_id}")
        for key, (before, after) in diffs.items():
            print(f"    - {key}: {before[:80]!r}")
            print(f"      → {after[:80]!r}")
    if not changed:
        return 0
    if args.dry_run:
        print("드라이런 — 파일·DB 에 쓰지 않았습니다")
        return 0
    pipeline.write_rows(args.input, tidied)
    print(f"스냅샷 저장 → {args.input}")
    if args.push:
        db = Supabase.from_env()
        if db is None:
            print("SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY 가 없어 DB 반영은 건너뜁니다", file=sys.stderr)
            return 2
        done = 0
        for program_id, diffs in changed:
            try:
                if db.patch_notice(program_id, tidy.db_fields(diffs)):
                    done += 1
            except SupabaseError as error:
                print(f"  ! {program_id} — {error}", file=sys.stderr)
        print(f"DB 반영 {done}/{len(changed)}건(biz_programs.summary·target·apply_method)")
    return 0


def cmd_reviews_sync(args: argparse.Namespace) -> int:
    db = Supabase.from_env()
    if db is None:
        print("SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY 가 필요합니다(해설·글을 읽어 와야 합니다).", file=sys.stderr)
        return 2
    try:
        result = reviews.seed_community_posts(db, limit=args.limit, dry_run=args.dry_run)
    except SupabaseError as error:
        print(f"오류: {error}", file=sys.stderr)
        return 3
    if result.get("error"):
        print(f"오류: {result['error']}", file=sys.stderr)
        return 3
    mode = "드라이런" if args.dry_run else "반영"
    print(
        f"{mode} — 손댈 사업 {result['count']}건(확인 {result['checked']} · 그대로 {result['already_ok']}) · "
        f"새 글 {result['created']} · 고침 {result['updated']} · 숨김 {result['hidden']} · 중복 {result['duplicate']}"
    )
    for item in result["items"][:20]:
        print(f"  · {str(item.get('name') or item['program_id'])[:50]} — {item.get('action') or item.get('skipped') or item['mode']}")
    return 0


def cmd_review_patch(args: argparse.Namespace) -> int:
    payload = json.loads(Path(args.input).read_text(encoding="utf-8"))
    items = payload.get("items") if isinstance(payload, dict) else payload
    if not isinstance(items, list):
        print("입력은 [{program_id, review_patch, expect_content_hash?}] 목록이어야 합니다.", file=sys.stderr)
        return 2
    db = Supabase.from_env()
    if db is None:
        print("SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY 가 필요합니다(지금 해설을 읽어 와야 합니다 — --dry-run 도 같습니다).", file=sys.stderr)
        return 2
    ok = failed = changed_total = 0
    for item in items:
        program_id = str(item.get("program_id") or "")
        patch = item.get("review_patch")
        try:
            row = db.program(program_id)
            if not row:
                raise reviews.ReviewPatchError("그 id 의 글이 없다")
            guide = (row or {}).get("guide") or {}
            updated, changed = reviews.apply_review_patch(guide, patch)
            if changed and not args.dry_run:
                if not db.patch_guide(
                    program_id,
                    updated,
                    expect_content_hash=str(item.get("expect_content_hash") or ""),
                ):
                    raise reviews.ReviewPatchError("그사이 원문이 바뀌었다 (덮어쓰지 않는다)")
                reviews.sync_community_summary(
                    program_id, updated, (row or {}).get("name"), program_id, db=db
                )
            ok += 1
            changed_total += changed
            print(f"  · {program_id} — 후기 {changed}건 {'(드라이런)' if args.dry_run else '바꿈'}")
        except reviews.ReviewPatchError as error:
            failed += 1
            print(f"  ! {program_id} — {error}", file=sys.stderr)
    print(f"후기 문장 교체 {ok}건 처리 · {changed_total}개 문장 {'미리보기' if args.dry_run else '적용'} · 실패 {failed}")
    return 0 if failed == 0 else 1


def cmd_rules(args: argparse.Namespace) -> int:
    try:
        rules = calc_rules.load_rules(args.input)
    except calc_rules.CalcRulesError as error:
        print(f"기준값 오류: {error}", file=sys.stderr)
        return 2
    if args.slug:
        if args.slug not in rules:
            print(f"'{args.slug}' 규칙이 없습니다 — {', '.join(rules)}", file=sys.stderr)
            return 2
        rules = {args.slug: rules[args.slug]}
    db = None if args.dry_run else Supabase.from_env()
    if db is None and not args.dry_run:
        print("SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY 가 없습니다 — --dry-run 으로 확인만 하세요", file=sys.stderr)
        return 2
    try:
        done = calc_rules.sync_rules(db, rules, merge=args.merge, dry_run=args.dry_run)
    except SupabaseError as error:
        print(f"기준값 반영 실패: {error}", file=sys.stderr)
        print("  biz_calc_rules 표가 없다면 pipeline/sql/004_biz_calc_rules.sql 을 먼저 실행하세요", file=sys.stderr)
        return 1
    mode = "드라이런" if args.dry_run else "반영"
    for entry in done:
        merged = " (기존 값에 합침)" if entry["merged"] else ""
        print(f"  · {entry['slug']} — {entry['year']}년 · 칸 {len(entry['keys'])}개{merged}")
    print(f"{mode} — 규칙 {len(done)}건 {'확인' if args.dry_run else '저장(biz_calc_rules)'}")
    return 0


def cmd_merge_refined(args: argparse.Namespace) -> int:
    snapshot = pipeline.load_rows(args.snapshot)
    refined = pipeline.load_rows(args.refined)
    merged, changed = pipeline.merge_rows(snapshot, refined)
    if args.dry_run:
        print(f"드라이런 — {changed}건 바뀔 예정(저장 안 함)")
        return 0
    pipeline.write_rows(args.snapshot, merged)
    print(f"스냅샷 {len(merged)}건 중 {changed}건에 해설 반영 → {args.snapshot}")
    return 0


# ── 첨부 확인 ───────────────────────────────────────────────
def cmd_extract(args: argparse.Namespace) -> int:
    path = Path(args.path)
    result = attachments.extract_text(path.name, path.read_bytes(), max_chars=args.chars)
    print(f"[{result.method or '실패'}] {len(result.text)}자 · 표 {result.tables}개")
    for warning in result.warnings:
        print("주의:", warning)
    print("-----")
    print(result.text[: args.chars])
    return 0 if result.ok else 1


def cmd_fetch_attachment(args: argparse.Namespace) -> int:
    try:
        downloaded = attachments.fetch_attachment(args.url, max_bytes=args.max_bytes, timeout=60)
    except attachments.AttachmentError as error:
        print(f"오류: {error}", file=sys.stderr)
        return 2
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    saved = out_dir / (args.name or downloaded.name)
    saved.write_bytes(downloaded.data)
    result = attachments.extract_text(saved.name, downloaded.data, max_chars=args.chars)
    print(f"{saved} ({len(downloaded.data):,} bytes) — [{result.method or '실패'}] {len(result.text)}자")
    for warning in result.warnings:
        print("주의:", warning)
    print("-----")
    print(result.text[: args.chars])
    return 0 if result.ok else 1


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="biz-data", description="비즈모아 수집·가공 도구")
    sub = parser.add_subparsers(dest="command", required=True)

    collect = sub.add_parser("collect", help="공고를 받아 JSON 으로 저장(첨부 본문 포함)")
    collect.add_argument("--source", default="bizinfo", choices=["bizinfo", "kstartup"])
    collect.add_argument(
        "--force",
        action="store_true",
        help="오늘(KST) 이미 수집했어도 한 번 더 받는다 (기본은 하루 한 번만)",
    )
    collect.add_argument(
        "--state",
        default=None,
        help="수집 이력 파일 (기본: 첨부 캐시 폴더의 .collect-state.json)",
    )
    collect.add_argument("--pages", type=int, default=DEFAULT_PAGES, help=f"받을 페이지 수 (한 페이지 100건, 기본 {DEFAULT_PAGES})")
    collect.add_argument("--limit", type=int, default=DEFAULT_LIMIT, help=f"저장할 최대 건수(기본 {DEFAULT_LIMIT}, 0=전부)")
    collect.add_argument("--category", default=None, help="기업마당 분야 코드(01 금융, 06 창업, 07 경영 …)")
    collect.add_argument("--out", default=None, help="공개 스냅샷(검증 통과분만)")
    collect.add_argument(
        "--queue-out",
        default="data/queue.json",
        help="대기열 파일 — 수집한 전부를 담는다(검증 전). 비우면 만들지 않는다",
    )
    collect.add_argument("--attachments", type=int, default=0, help="첨부 본문을 받을 공고 수(0=받지 않음)")
    collect.add_argument("--attachment-files", type=int, default=enrich.MAX_FILES, help="공고당 읽을 첨부 파일 수 상한")
    collect.add_argument("--attachment-bytes", type=int, default=8_000_000, help="파일당 최대 바이트")
    collect.add_argument("--attachment-chars", type=int, default=MAX_ATTACHMENT_CHARS, help="공고당 첨부 본문 상한(폭주 방지 — 자르는 한도가 아니다)")
    collect.add_argument("--budget", type=float, default=240, help="첨부 내려받기 전체 시간 예산(초)")
    collect.add_argument("--cache-dir", default="tmp/attachments", help="첨부 캐시 폴더")
    collect.add_argument("--store-chars", type=int, default=DEFAULT_STORE_CHARS, help="스냅샷(JSON)·biz_programs 에 넣을 첨부 발췌 길이")
    collect.add_argument(
        "--sources-out",
        default=None,
        help="이번에 읽은 첨부 전문을 내보낼 파일(커밋하지 않는다) — sources-apply 가 biz_program_sources 에 넣는다",
    )
    collect.add_argument("--no-refine", action="store_true", help="2차 가공(해설) 생략")
    collect.add_argument(
        "--include-closed",
        action="store_true",
        help="이미 마감된 공고도 받는다 (기본은 신청이 끝난 공고를 수집에서 뺀다)",
    )
    collect.add_argument(
        "--today",
        default=None,
        help="마감 판단 기준일(KST, YYYY-MM-DD) — 기본은 오늘. 점검·테스트할 때 날짜를 고정한다",
    )
    collect.add_argument(
        "--include-out-of-scope",
        action="store_true",
        help="소상공인 무관 공고(농림·어업·대학·데이터센터 등)도 저장한다 — 기본은 제외",
    )
    collect.set_defaults(func=cmd_collect)

    enrich_cmd = sub.add_parser("enrich", help="기존 스냅샷의 공고에 첨부 본문을 채운다")
    enrich_cmd.add_argument("--in", dest="input", required=True)
    enrich_cmd.add_argument("--out", required=True)
    enrich_cmd.add_argument("--limit", type=int, default=0)
    enrich_cmd.add_argument("--all", action="store_true", help="이미 본문이 있는 공고도 다시 받는다")
    enrich_cmd.add_argument("--attachment-files", type=int, default=enrich.MAX_FILES)
    enrich_cmd.add_argument("--attachment-bytes", type=int, default=8_000_000)
    enrich_cmd.add_argument("--attachment-chars", type=int, default=MAX_ATTACHMENT_CHARS)
    enrich_cmd.add_argument("--budget", type=float, default=600)
    enrich_cmd.add_argument("--cache-dir", default="tmp/attachments")
    enrich_cmd.set_defaults(func=cmd_enrich)

    export = sub.add_parser("export-pending", help="2차 가공 대기열 뽑기")
    export.add_argument("--in", dest="input", default=None, help="로컬 스냅샷(없으면 DB 대기열)")
    export.add_argument("--out", default="pending_refine.json")
    export.add_argument("--limit", type=int, default=30)
    export.add_argument("--include-closed", action="store_true")
    export.add_argument("--include-refined", action="store_true")
    export.set_defaults(func=cmd_export_pending)

    refine_cmd = sub.add_parser("refine", help="규칙 기반 2차 가공(해설·한도·금리·서류·함정)")
    refine_cmd.add_argument("--in", dest="input", required=True)
    refine_cmd.add_argument("--out", required=True)
    refine_cmd.add_argument("--flat", action="store_true", help="스냅샷 파일(배열) 형식으로 저장")
    refine_cmd.add_argument("--keep-guide", action="store_true", help="이미 있는 해설은 그대로 두고 빈 것만 계산")
    refine_cmd.set_defaults(func=cmd_refine)

    apply_cmd = sub.add_parser("apply-refined", help="가공 결과를 Supabase 에 반영")
    apply_cmd.add_argument("--in", dest="input", required=True)
    apply_cmd.add_argument("--dry-run", action="store_true", help="전송하지 않고 payload 만 확인")
    apply_cmd.add_argument("--no-rules", action="store_true", help="계산기 기준값(biz_calc_rules) 반영을 건너뛴다")
    apply_cmd.add_argument("--no-indexnow", action="store_true", help="새·갱신 공고 주소를 IndexNow 로 알리지 않는다")
    apply_cmd.add_argument(
        "--max-new",
        type=int,
        default=pipeline.DAILY_NEW_LIMIT,
        help=f"하루(KST) 새로 공개할 공고 수 상한(기본 {pipeline.DAILY_NEW_LIMIT}, 0=상한 없음) — 기존 글 갱신은 상관없음",
    )
    apply_cmd.set_defaults(func=cmd_apply_refined)

    ai_export = sub.add_parser("ai-export", help="AI 2차 가공 대기열 내보내기 (피클용 — MCP refine_next 와 같다)")
    ai_export.add_argument("--out", default="pending_refine.json")
    ai_export.add_argument("--limit", type=int, default=20, help="건수 상한")
    ai_export.add_argument(
        "--budget-chars",
        type=int,
        default=ai_refine.BUDGET_CHARS,
        help=f"한 묶음에 싣는 원문 글자 수 예산(기본 {ai_refine.BUDGET_CHARS:,}) — 넘으면 멈춘다(최소 1건)",
    )
    ai_export.set_defaults(func=cmd_ai_export)

    sources_apply = sub.add_parser("sources-apply", help="수집이 내보낸 첨부 전문을 biz_program_sources 에 넣는다")
    sources_apply.add_argument("--in", dest="input", required=True, help="collect --sources-out 이 쓴 파일(없으면 할 일 없음)")
    sources_apply.add_argument("--dry-run", action="store_true")
    sources_apply.set_defaults(func=cmd_sources_apply)

    refill = sub.add_parser("source-refill", help="전문이 안 채워진 글의 첨부를 다시 받아 채운다(한 번에 조금씩 — 이어서 돈다)")
    refill.add_argument("--limit", type=int, default=10, help="한 번에 다시 받을 글 수")
    refill.add_argument("--budget", type=float, default=240, help="내려받기 시간 예산(초)")
    refill.add_argument("--cache-dir", default="tmp/attachments", help="첨부 캐시 폴더")
    refill.add_argument("--dry-run", action="store_true", help="받지 않고 대상과 남은 건수만 본다")
    refill.set_defaults(func=cmd_source_refill)

    ai_apply = sub.add_parser("ai-apply", help="AI 가 쓴 결과 반영·공개 (피클용 — MCP refine_save 와 같다)")
    ai_apply.add_argument("--in", dest="input", required=True)
    ai_apply.add_argument("--report", default="")
    ai_apply.add_argument("--dry-run", action="store_true")
    ai_apply.set_defaults(func=cmd_ai_apply)

    ai_snapshot = sub.add_parser("ai-snapshot", help="공개 스냅샷(programs.json)을 DB 의 공개 상태·AI 해설에 맞춘다")
    ai_snapshot.add_argument("--snapshot", default="../web/data/programs.json")
    ai_snapshot.add_argument("--queue", default="../web/data/queue.json", help="수집분 — AI 가 써서 공개된 글을 여기서 가져온다")
    ai_snapshot.add_argument("--dry-run", action="store_true")
    ai_snapshot.set_defaults(func=cmd_ai_snapshot)

    sub.add_parser("mcp", help="MCP 서버(stdio) — Claude 가 AI 2차 가공을 할 때").set_defaults(func=cmd_mcp)

    expire_cmd = sub.add_parser("expire", help="마감일이 지난 공고를 내린다(status=closed)")
    expire_cmd.add_argument("--today", default=None, help="이 날짜(KST, YYYY-MM-DD)로 판단 — 기본은 오늘")
    expire_cmd.add_argument("--dry-run", action="store_true", help="내리지 않고 몇 건인지만 본다")
    expire_cmd.set_defaults(func=cmd_expire)

    repair_cmd = sub.add_parser(
        "repair-collapsed",
        help="2026-12-10 이전에 잘려 들어간 값(금액·이메일·날짜)을 원문에서 되살린다 — 기본은 미리보기",
    )
    repair_cmd.add_argument("--ids", default="", help="쉼표로 구분한 공고 번호(PBLN_… 또는 bizinfo:PBLN_…). 비우면 --before 로 고른다")
    repair_cmd.add_argument("--before", default="2026-12-10", help="이 날(YYYY-MM-DD) 전에 처음 들어온 글을 대상으로")
    repair_cmd.add_argument("--limit", type=int, default=50, help="한 번에 볼 글 수")
    repair_cmd.add_argument("--api-pages", type=int, default=0, help="기업마당 목록 페이지 수 — 주면 요약·지원대상도 대조해 되살린다")
    repair_cmd.add_argument("--budget", type=float, default=600, help="첨부 내려받기 시간 예산(초)")
    repair_cmd.add_argument("--cache-dir", default="tmp/attachments", help="첨부 캐시 폴더")
    repair_cmd.add_argument("--apply", action="store_true", help="실제로 DB 에 쓴다(기본은 무엇을 바꿀지 보기만)")
    repair_cmd.set_defaults(func=cmd_repair_collapsed)

    tidy_cmd = sub.add_parser("tidy-notices", help="이미 모인 공고 요약·신청방법의 원문 기호와 상투 문구를 다듬는다")
    tidy_cmd.add_argument("--in", dest="input", default="../web/data/programs.json", help="공개 스냅샷(기본 ../web/data/programs.json)")
    tidy_cmd.add_argument("--dry-run", action="store_true", help="바뀔 문장만 보고 저장은 하지 않는다")
    tidy_cmd.add_argument("--push", action="store_true", help="DB(biz_programs)의 summary·target·apply_method 도 바꾼다 — SUPABASE 키 필요")
    tidy_cmd.add_argument("--show", type=int, default=3, help="앞에서 몇 건의 전·후를 보여 줄지")
    tidy_cmd.set_defaults(func=cmd_tidy_notices)
    rules_cmd = sub.add_parser("rules", help="계산기·금리표 기준값(web/data/calc-rules.json)을 biz_calc_rules 에 반영")
    rules_cmd.add_argument("--in", dest="input", default=None, help="기준값 JSON (기본 web/data/calc-rules.json)")
    rules_cmd.add_argument("--slug", default=None, help="한 규칙만 (funds · repay · refinance · self-check)")
    rules_cmd.add_argument("--merge", action="store_true", help="DB 에 있는 값 위에 칸 단위로 덮어쓴다")
    rules_cmd.add_argument("--dry-run", action="store_true", help="DB 에 쓰지 않고 무엇이 들어갈지만 본다")
    rules_cmd.set_defaults(func=cmd_rules)

    merge_cmd = sub.add_parser("merge-refined", help="가공 결과를 스냅샷(programs.json)에 합친다")
    merge_cmd.add_argument("--snapshot", required=True)
    merge_cmd.add_argument("--refined", required=True)
    merge_cmd.add_argument("--dry-run", action="store_true")
    merge_cmd.set_defaults(func=cmd_merge_refined)

    sync_cmd = sub.add_parser("reviews-sync", help="해설의 웹 후기를 후기 게시판 글과 맞춘다(후기 1건=글 1건)")
    sync_cmd.add_argument("--limit", type=int, default=20, help="손댈 사업 수")
    sync_cmd.add_argument("--dry-run", action="store_true", help="무엇이 바뀔지만 본다")
    sync_cmd.set_defaults(func=cmd_reviews_sync)

    patch_cmd = sub.add_parser("review-patch", help="공개 글의 후기 문장만 바꾼다(지금 문장이 expect 와 같을 때만)")
    patch_cmd.add_argument("--in", dest="input", required=True, help="[{program_id, review_patch:[{url,expect,set,headline?}|{url,drop}]}]")
    patch_cmd.add_argument("--dry-run", action="store_true")
    patch_cmd.set_defaults(func=cmd_review_patch)

    extract = sub.add_parser("extract", help="첨부 파일에서 텍스트 추출")
    extract.add_argument("path")
    extract.add_argument("--chars", type=int, default=2000)
    extract.set_defaults(func=cmd_extract)

    fetch = sub.add_parser("fetch-attachment", help="첨부 URL 을 받아 텍스트 추출")
    fetch.add_argument("url")
    fetch.add_argument("--name", default=None)
    fetch.add_argument("--out-dir", default="downloads")
    fetch.add_argument("--chars", type=int, default=2000)
    fetch.add_argument("--max-bytes", type=int, default=8_000_000)
    fetch.set_defaults(func=cmd_fetch_attachment)

    args = parser.parse_args(argv)
    try:
        return args.func(args)
    except RuntimeError as error:
        print(f"오류: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
