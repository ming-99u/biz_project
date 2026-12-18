"""Supabase REST 클라이언트 — service_role 키로만 쓴다(공개 anon 키로는 쓰기 불가).

  * POST /rest/v1/rpc/biz_upsert_program   — 수집 결과 멱등 적재
  * POST /rest/v1/rpc/biz_apply_refined    — 2차 가공 결과 반영(refined_at 갱신)
  * GET  /rest/v1/biz_refine_queue         — 가공 대기열
  * GET·PATCH /rest/v1/biz_programs        — AI 2차 가공(ai_refine)이 상태를 읽고 조건부로 공개한다
  * GET·POST /rest/v1/biz_program_sources  — 공고문 전문(자르지 않은 첨부 본문). AI 가 조각으로 읽는다

키는 환경변수(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)로만 받고, 오류 메시지에도 넣지 않는다.
"""

from __future__ import annotations

import datetime as dt
import json
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from . import config

USER_AGENT = "biz-data/0.2 (+https://mmooaa.com)"
# 화면에 안 나가는 상태 — pipeline.HIDDEN_STATUS 와 같은 값이다(pipeline 이 이 모듈을 쓰므로 여기서는 문자열로 둔다)
HIDDEN_STATUS_SQL = "not.in.(pending,skipped)"

# 공개 스냅샷(web/data/programs.json)에 실을 칸 — 웹이 읽는 모양(lib/programs.ts)과 같은 목록이다.
# select=* 로 읽으면 refined_at·deleted_at 같은 운영 칸까지 파일에 들어간다.
SNAPSHOT_COLUMNS = ",".join(
    (
        "id", "source", "source_id", "name", "url", "category", "subcategory", "region", "provider",
        "agency", "contact", "target", "summary", "apply_method", "apply_start", "apply_end", "status",
        "views", "hashtags", "attachments", "updated_at", "attachment_text", "attachment_meta",
        "attachment_hash", "attachment_summary", "limit_text", "rate_text", "exclusions", "documents",
        "pitfalls", "guide", "content_hash", "extra",
    )
)


class SupabaseError(RuntimeError):
    pass


class Supabase:
    def __init__(self, url: str, service_key: str, *, timeout: float = 30):
        self.url = url.rstrip("/")
        self._key = service_key
        self.timeout = timeout

    @classmethod
    def from_env(cls) -> "Supabase | None":
        url = config.get("SUPABASE_URL") or config.get("NEXT_PUBLIC_SUPABASE_URL")
        key = config.get("SUPABASE_SERVICE_ROLE_KEY")
        if not url or not key:
            return None
        return cls(url, key)

    # ── 저수준 ────────────────────────────────────────────
    def _request(self, method: str, path: str, payload: Any | None = None, *, prefer: str | None = None) -> Any:
        url = f"{self.url}/rest/v1/{path.lstrip('/')}"
        headers = {
            "apikey": self._key,
            "Authorization": f"Bearer {self._key}",
            "Content-Type": "application/json",
            "User-Agent": USER_AGENT,
        }
        if prefer:
            headers["Prefer"] = prefer
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8") if payload is not None else None
        request = urllib.request.Request(url, data=body, headers=headers, method=method)
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                raw = response.read().decode("utf-8", errors="replace")
        except urllib.error.HTTPError as error:
            detail = ""
            try:
                detail = error.read().decode("utf-8", errors="replace")[:300]
            except Exception:  # noqa: BLE001
                pass
            raise SupabaseError(f"{method} {self._path(path)} 실패(HTTP {error.code}) {detail}".strip()) from error
        except (urllib.error.URLError, TimeoutError, OSError) as error:
            raise SupabaseError(f"{method} {self._path(path)} 실패({type(error).__name__})") from error
        if not raw:
            return None
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return raw

    @staticmethod
    def _path(path: str) -> str:
        return urllib.parse.urlsplit(path).path

    # ── 쓰기 ──────────────────────────────────────────────
    def upsert_program(self, payload: dict[str, Any]) -> str:
        """멱등 적재 — 'inserted' | 'updated' | 'unchanged'."""
        result = self._request("POST", "rpc/biz_upsert_program", {"payload": payload})
        return result if isinstance(result, str) else json.dumps(result, ensure_ascii=False)

    def apply_refined(self, payload: dict[str, Any]) -> str:
        """2차 가공 반영 — 'applied' | 'stale' | 'missing'."""
        result = self._request("POST", "rpc/biz_apply_refined", {"payload": payload})
        return result if isinstance(result, str) else json.dumps(result, ensure_ascii=False)

    def log_run(self, row: dict[str, Any]) -> None:
        try:
            self._request("POST", "biz_collect_runs", row, prefer="return=minimal")
        except SupabaseError:
            pass  # 실행 기록은 없어도 수집을 막지 않는다

    # ── 계산기·금리표 기준값 (biz_calc_rules) ──────────────
    def calc_rule(self, slug: str) -> dict[str, Any] | None:
        """기준값 한 줄 — --merge 로 칸만 덮어쓸 때 지금 값을 먼저 읽는다. 없거나 표가 아직 없으면 None."""
        query = urllib.parse.urlencode({"select": "*", "slug": f"eq.{slug}", "limit": "1"})
        try:
            rows = self._request("GET", f"biz_calc_rules?{query}")
        except SupabaseError:
            return None
        return rows[0] if isinstance(rows, list) and rows else None

    def upsert_calc_rule(
        self,
        slug: str,
        payload: dict[str, Any],
        *,
        effective_from: str | None = None,
        verified_at: str | None = None,
        source_url: str | None = None,
        note: str | None = None,
    ) -> None:
        """기준값을 넣거나 덮어쓴다(멱등 — slug 충돌 시 갱신). 004_biz_calc_rules.sql 필요."""
        row: dict[str, Any] = {"slug": slug, "payload": payload}
        if effective_from:
            row["effective_from"] = str(effective_from)
        if verified_at:
            row["verified_at"] = str(verified_at)
        if source_url:
            row["source_url"] = str(source_url)
        if note:
            row["note"] = note
        self._request(
            "POST",
            "biz_calc_rules",
            row,
            prefer="resolution=merge-duplicates,return=minimal",
        )

    # ── 읽기 ──────────────────────────────────────────────
    def _ids_where(self, filters: dict[str, str], *, cap: int = 5000) -> list[str]:
        """조건에 맞는 공고 id 만 모은다 — PostgREST 1000행 상한을 나눠 받는다."""
        out: list[str] = []
        while len(out) < cap:
            page = min(1000, cap - len(out))
            query = dict(filters)
            query.update({"select": "id", "order": "id", "limit": str(page), "offset": str(len(out))})
            rows = self._request("GET", f"biz_programs?{urllib.parse.urlencode(query)}")
            if not isinstance(rows, list):
                break
            out.extend(str(row["id"]) for row in rows if isinstance(row, dict) and row.get("id"))
            if len(rows) < page:
                break
        return out

    def count_created_since(self, since_iso: str) -> int:
        """그 시각 이후에 새로 들어온 공고 수 — 하루 신규 공개 상한의 남은 몫을 계산한다."""
        return len(self._ids_where({"created_at": f"gte.{since_iso}"}, cap=2000))

    def expire_programs(self, today: str, *, dry_run: bool = False) -> int:
        """마감일이 지난 공고를 status='closed' 로 내린다(deleted_at 은 건드리지 않는다 — 상세는 참고용으로 남긴다).

        돌려주는 값: 내린(내릴) 공고 수. 지우지 않으므로 살아 있는 공고는 그대로 쌓인다.
        AI 를 기다리는 글(pending·skipped)은 건드리지 않는다 — 'closed' 가 되면 마감 글로 화면에 나온다.
        내린 뒤에는 마감·삭제된 공고의 전문(biz_program_sources)을 지운다 — 다시 쓸 일이 없는 큰 본문이 쌓이지 않게.
        """
        filters = {"apply_end": f"lt.{today}", "status": "not.in.(closed,pending,skipped)", "deleted_at": "is.null"}
        ids = self._ids_where(filters)
        if dry_run:
            return len(ids)
        if ids:
            self._request("PATCH", f"biz_programs?{urllib.parse.urlencode(filters)}", {"status": "closed"}, prefer="return=minimal")
        try:
            self._request("POST", "rpc/biz_prune_program_sources", {})
        except SupabaseError:
            pass  # 007 을 실행하지 않은 DB — 전문 정리는 없어도 마감 처리를 막지 않는다
        return len(ids)

    def pending(self, limit: int = 50) -> list[dict[str, Any]]:
        query = urllib.parse.urlencode({"select": "*", "limit": str(max(1, limit))})
        rows = self._request("GET", f"biz_refine_queue?{query}")
        # AI 가 쓴 해설은 규칙 가공이 다시 만들지 않는다 — 원문이 바뀐 글은 AI 대기열(ai_refine.queue)이 맡는다
        return [row for row in rows if (row.get("guide") or {}).get("refined_by") != "ai"] if isinstance(rows, list) else []

    # ── AI 2차 가공(ai_refine) ────────────────────────────
    STATE_SELECT = (
        "id,status,views,apply_end,content_hash,attachment_hash,deleted_at,"
        "refined_by:guide->>refined_by,ai_content_hash:guide->>content_hash,ai_attachment_hash:guide->>attachment_hash,"
        # AI 가 읽은 전문의 지문 · 첨부가 있는 글인지(첫 첨부의 이름 — 큰 칸을 읽지 않고 안다)
        "ai_source_hash:guide->>source_hash,attachment:attachments->0->>name"
    )

    @staticmethod
    def _id_list(ids: list[str], column: str = "id") -> str:
        # id 는 "출처:공고번호" — 괄호는 인코딩하지 않는다
        return f"{column}=in.(" + ",".join(urllib.parse.quote(value, safe="") for value in ids) + ")"

    def program_states(self, ids: list[str] | None = None, *, cap: int = 5000) -> list[dict[str, Any]]:
        """글의 상태만(큰 칸 없이) — 누가 가공했는지(refined_by)와 그때의 원문 지문.

        ids 를 주면 그 글들만, 안 주면 마감(closed)·건너뜀(skipped)을 뺀 전부(AI 대기 pending + 보이는 글).
        """
        out: list[dict[str, Any]] = []
        select = urllib.parse.quote(self.STATE_SELECT, safe=",:")  # `->>` 의 꺾쇠는 주소에 그대로 싣지 않는다
        if ids is not None:
            clean = [str(value) for value in dict.fromkeys(ids) if value]
            for start in range(0, len(clean), 100):
                query = f"select={select}&{self._id_list(clean[start : start + 100])}"
                rows = self._request("GET", f"biz_programs?{query}")
                out.extend(row for row in rows or [] if isinstance(row, dict))
            return out
        while len(out) < cap:
            page = min(1000, cap - len(out))
            query = (
                f"select={select}&status=not.in.(closed,skipped)&deleted_at=is.null"
                f"&order=id&limit={page}&offset={len(out)}"
            )
            rows = self._request("GET", f"biz_programs?{query}")
            if not isinstance(rows, list):
                break
            out.extend(row for row in rows if isinstance(row, dict))
            if len(rows) < page:
                break
        return out

    def programs_by_ids(self, ids: list[str]) -> list[dict[str, Any]]:
        """글 전체 행 — AI 가 읽을 원문·초안을 실어 보내고, 반영 직전에 다시 확인하는 데 쓴다."""
        out: list[dict[str, Any]] = []
        clean = [str(value) for value in dict.fromkeys(ids) if value]
        for start in range(0, len(clean), 50):
            rows = self._request("GET", f"biz_programs?select=*&{self._id_list(clean[start : start + 50])}")
            out.extend(row for row in rows or [] if isinstance(row, dict))
        return out

    def public_programs(self, *, cap: int = 5000) -> list[dict[str, Any]]:
        """화면에 나가는 글 전부 — 공개 스냅샷(web/data/programs.json)을 비우지 않고 채우는 데 쓴다.

        2026-12-09: 스냅샷이 지난 파일 + 대기열에서 나온 글만 담아 32건이었고, DB 조회가 잠깐 실패하면
        사이트가 그 32건만 보여 줬다(실제 공개 198건). 공개 상태·마감 글까지 모두 읽어 스냅샷을 맞춘다.
        """
        out: list[dict[str, Any]] = []
        while len(out) < cap:
            page = min(500, cap - len(out))
            query = (
                f"select={urllib.parse.quote(SNAPSHOT_COLUMNS, safe=',')}&deleted_at=is.null"
                f"&status={HIDDEN_STATUS_SQL}"
                f"&order=id&limit={page}&offset={len(out)}"
            )
            rows = self._request("GET", f"biz_programs?{query}")
            if not isinstance(rows, list):
                break
            out.extend(row for row in rows if isinstance(row, dict))
            if len(rows) < page:
                break
        return out

    def patch_program(self, program_id: str, fields: dict[str, Any], *, content_hash: str) -> bool:
        """원문 지문이 그대로일 때만 칸을 고친다(조건부 쓰기) — 그사이 원문이 바뀌었으면 아무것도 안 쓴다."""
        query = urllib.parse.urlencode({"id": f"eq.{program_id}", "content_hash": f"eq.{content_hash}"})
        result = self._request("PATCH", f"biz_programs?{query}", fields, prefer="return=representation")
        return bool(isinstance(result, list) and result)

    def programs_before(self, day: str, *, cap: int = 200) -> list[dict[str, Any]]:
        """그 날(YYYY-MM-DD) 전에 처음 들어온 글의 표시만 — 2026-12-18 값 복구(repair)의 대상 목록.

        `created_at` 은 행이 처음 들어온 시각이다. 화면 함수가 값을 깎던 시기(2026-12-10 이전)에
        수집된 글을 고르는 데 쓴다. 건너뜀(skipped)·지운 글은 뺀다 — 화면에 안 나가는 값은 고칠 이유가 없다.
        """
        query = urllib.parse.urlencode(
            {
                "select": "id,source_id,content_hash,updated_at,status,attachment_hash",
                "created_at": f"lt.{day}",
                "status": "not.in.(skipped)",
                "deleted_at": "is.null",
                "order": "created_at.asc,id.asc",
                "limit": str(max(1, cap)),
            }
        )
        rows = self._request("GET", f"biz_programs?{query}")
        return [row for row in rows or [] if isinstance(row, dict)]

    # ── 공고문 전문 (biz_program_sources — 007_biz_program_sources.sql) ──
    def _sources(self, query: str) -> list[dict[str, Any]]:
        try:
            rows = self._request("GET", f"biz_program_sources?{query}")
        except SupabaseError as error:
            # 007 을 아직 실행하지 않은 DB(표 없음 = 404)는 전문이 없는 것으로 본다 — AI 는 발췌(attachment_text)로 내려간다.
            # 그 밖의 실패는 그대로 올린다(전문이 있는데 발췌로 쓰게 두지 않는다).
            if "(HTTP 404)" in str(error):
                return []
            raise
        return [row for row in rows or [] if isinstance(row, dict)]

    def source_states(self, *, cap: int = 5000) -> list[dict[str, Any]]:
        """전문의 표시만(본문 없이) — 어느 글의 전문이 채워졌는지(meta)와 그 지문(attachment_hash)."""
        out: list[dict[str, Any]] = []
        while len(out) < cap:
            page = min(1000, cap - len(out))
            rows = self._sources(f"select=program_id,attachment_hash,meta&order=program_id&limit={page}&offset={len(out)}")
            out.extend(rows)
            if len(rows) < page:
                break
        return out

    def sources_by_ids(self, ids: list[str]) -> list[dict[str, Any]]:
        """전문 본문 — 한 건이 수십만 자일 수 있어 5건씩 읽는다."""
        out: list[dict[str, Any]] = []
        clean = [str(value) for value in dict.fromkeys(ids) if value]
        for start in range(0, len(clean), 5):
            out.extend(self._sources(f"select=program_id,text,meta,attachment_hash&{self._id_list(clean[start : start + 5], 'program_id')}"))
        return out

    def upsert_source(self, row: dict[str, Any]) -> None:
        """전문 한 건을 넣거나 덮어쓴다(멱등 — program_id 충돌 시 갱신). 한 요청에 한 건 — 본문이 크다."""
        self._request(
            "POST",
            "biz_program_sources",
            {**row, "updated_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")},
            prefer="resolution=merge-duplicates,return=minimal",
        )

    def refine_rules(self) -> dict[str, Any]:
        """운영자가 켜 둔 2차 가공 규칙(biz_refine_rules 의 active 행) — AI 가 읽는 지침.

        규칙이 없거나 표를 못 읽으면 빈 값 — 그때는 출력 모양(ai_refine.SPEC)에 적힌 기본 규칙만 따른다.
        """
        query = urllib.parse.urlencode(
            {"select": "version,body,created_at", "active": "is.true", "order": "version.desc", "limit": "1"}
        )
        try:
            rows = self._request("GET", f"biz_refine_rules?{query}")
        except SupabaseError:
            return {}
        if isinstance(rows, list) and rows and isinstance(rows[0], dict):
            return rows[0]
        return {}

    def programs_with_guide(self, limit: int = 200) -> list[dict[str, Any]]:
        """해설(guide)이 있는 공개 글 — 웹 후기 글을 맞출 때(백필) 쓴다. 조회수 순."""
        query = urllib.parse.urlencode(
            {
                "select": "id,name,guide",
                "deleted_at": "is.null",
                "status": "not.in.(pending,skipped)",
                "guide": "not.is.null",
                "order": "views.desc.nullslast,created_at.desc",
                "limit": str(max(1, min(limit, 2000))),
            }
        )
        rows = self._request("GET", f"biz_programs?{query}")
        return rows if isinstance(rows, list) else []

    def program(self, program_id: str) -> dict[str, Any] | None:
        """글 하나 — 후기 문장만 고칠 때 지금 guide·content_hash 를 읽는다."""
        query = urllib.parse.urlencode(
            {"select": "id,name,guide,content_hash", "id": f"eq.{program_id}", "limit": "1"}
        )
        rows = self._request("GET", f"biz_programs?{query}")
        return rows[0] if isinstance(rows, list) and rows else None

    def patch_guide(
        self,
        program_id: str,
        guide: dict[str, Any],
        columns: dict[str, Any] | None = None,
        *,
        expect_content_hash: str = "",
    ) -> bool:
        """해설만 갱신 — 원문이 그사이 바뀌었으면(expect_content_hash 불일치) 쓰지 않고 False.

        실수로 덮어쓰지 않게 조건을 함께 건다(PostgREST 조건부 PATCH). 반환: 실제로 바뀌었나
        """
        params = {"id": f"eq.{program_id}"}
        if expect_content_hash:
            params["content_hash"] = f"eq.{expect_content_hash}"
        payload: dict[str, Any] = {"guide": guide, **(columns or {})}
        result = self._request(
            "PATCH",
            f"biz_programs?{urllib.parse.urlencode(params)}",
            payload,
            prefer="return=representation",
        )
        return isinstance(result, list) and len(result) > 0

    def patch_notice(self, program_id: str, fields: dict[str, str]) -> bool:
        """요약·대상·신청방법 칸만 갱신(요약문 재정제) — 해설(guide)은 건드리지 않는다.

        반환: 실제로 바뀌었나.
        """
        params = {"id": f"eq.{program_id}"}
        result = self._request(
            "PATCH",
            f"biz_programs?{urllib.parse.urlencode(params)}",
            fields,
            prefer="return=representation",
        )
        return isinstance(result, list) and len(result) > 0

    # ── 웹 후기 글 (후기 1건 = 글 1건) ──────────────────────
    SUMMARY_COLUMNS = "id,program_id,title,content,is_hidden,author_label,source_key"

    def community_summary_rows(self, program_id: str) -> list[dict[str, Any]]:
        """그 사업의 웹 후기 글 전부 — 먼저 올린 글이 앞에 온다."""
        query = urllib.parse.urlencode(
            {
                "select": self.SUMMARY_COLUMNS,
                "program_id": f"eq.{program_id}",
                "source_type": "eq.web_summary",
                "order": "created_at,id",
            }
        )
        rows = self._request("GET", f"biz_community_posts?{query}")
        return rows if isinstance(rows, list) else []

    def community_summary_keys_elsewhere(self, keys: list[str], program_id: str) -> set[str]:
        """이 원문(source_key)들 가운데 **다른 사업**의 보이는 글이 이미 쓰고 있는 것."""
        clean = [key for key in dict.fromkeys(keys) if key]
        if not clean:
            return set()
        query = urllib.parse.urlencode(
            {
                "select": "source_key",
                "source_type": "eq.web_summary",
                "source_key": f"in.({','.join(clean)})",
                "program_id": f"neq.{program_id}",
                "is_hidden": "eq.false",
            }
        )
        rows = self._request("GET", f"biz_community_posts?{query}")
        return {row["source_key"] for row in rows if isinstance(row, dict) and row.get("source_key")} if isinstance(rows, list) else set()

    def community_summary_all(self, limit: int = 5000) -> list[dict[str, Any]]:
        """웹 후기 글 전체 — 백필이 지금 글과 새로 지을 글을 맞춰 본다. PostgREST 1000행 상한을 나눠 받는다."""
        out: list[dict[str, Any]] = []
        cap = min(max(limit, 1), 5000)
        while len(out) < cap:
            page = min(1000, cap - len(out))
            query = urllib.parse.urlencode(
                {
                    "select": self.SUMMARY_COLUMNS,
                    "source_type": "eq.web_summary",
                    "program_id": "not.is.null",
                    "order": "created_at,id",
                    "limit": str(page),
                    "offset": str(len(out)),
                }
            )
            rows = self._request("GET", f"biz_community_posts?{query}")
            if not isinstance(rows, list):
                break
            out.extend(rows)
            if len(rows) < page:
                break
        return out

    def community_summary_insert(
        self,
        program_id: str,
        post: dict[str, Any],
        *,
        program_name: str | None = None,
        program_slug: str | None = None,
    ) -> None:
        """웹 후기 글 한 건을 새로 올린다. post: {source_key, title, content}"""
        self._request(
            "POST",
            "biz_community_posts",
            {
                "program_id": program_id,
                "program_name": program_name,
                "program_slug": program_slug,
                "member_id": None,
                "author_label": "웹 후기",
                "category": "review",
                "source_type": "web_summary",
                "source_key": post["source_key"],
                "title": post["title"],
                "content": post["content"],
            },
            prefer="return=minimal",
        )

    def community_summary_update(self, post_id: str, post: dict[str, Any]) -> None:
        """있는 글을 지금 후기에 맞춘다 — 숨겨 둔 글이면 다시 보이게 하고 라벨·원문 키도 함께 맞춘다."""
        self._request(
            "PATCH",
            f"biz_community_posts?{urllib.parse.urlencode({'id': f'eq.{post_id}'})}",
            {
                "title": post["title"],
                "content": post["content"],
                "source_key": post["source_key"],
                "is_hidden": False,
                "author_label": "웹 후기",
            },
            prefer="return=minimal",
        )

    def community_summary_hide(self, post_id: str) -> None:
        """해설에서 빠진 후기의 글 — 지우지 않고 숨긴다(회원이 달아 둔 댓글이 있을 수 있다)."""
        self._request(
            "PATCH",
            f"biz_community_posts?{urllib.parse.urlencode({'id': f'eq.{post_id}'})}",
            {"is_hidden": True},
            prefer="return=minimal",
        )
