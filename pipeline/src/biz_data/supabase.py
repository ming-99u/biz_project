"""Supabase REST 클라이언트 — service_role 키로만 쓴다(공개 anon 키로는 쓰기 불가).

  * POST /rest/v1/rpc/biz_upsert_program   — 수집 결과 멱등 적재
  * POST /rest/v1/rpc/biz_apply_refined    — 2차 가공 결과 반영(refined_at 갱신)
  * GET  /rest/v1/biz_refine_queue         — 가공 대기열

키는 환경변수(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)로만 받고, 오류 메시지에도 넣지 않는다.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from . import config

USER_AGENT = "biz-data/0.2 (+https://mmooaa.com)"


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

    def existing_ids(self, ids: list[str]) -> set[str]:
        """이미 DB 에 있는 공고 id — 하루 신규 상한을 셀 때 '새 글'과 '갱신'을 가른다."""
        found: set[str] = set()
        clean = [item for item in dict.fromkeys(ids) if item]
        for start in range(0, len(clean), 100):
            chunk = clean[start : start + 100]
            found |= set(self._ids_where({"id": f"in.({','.join(chunk)})"}, cap=len(chunk)))
        return found

    def count_created_since(self, since_iso: str) -> int:
        """그 시각 이후에 새로 들어온 공고 수 — 하루 신규 공개 상한의 남은 몫을 계산한다."""
        return len(self._ids_where({"created_at": f"gte.{since_iso}"}, cap=2000))

    def expire_programs(self, today: str, *, dry_run: bool = False) -> int:
        """마감일이 지난 공고를 status='closed' 로 내린다(deleted_at 은 건드리지 않는다 — 상세는 참고용으로 남긴다).

        돌려주는 값: 내린(내릴) 공고 수. 지우지 않으므로 살아 있는 공고는 그대로 쌓인다.
        """
        filters = {"apply_end": f"lt.{today}", "status": "neq.closed", "deleted_at": "is.null"}
        ids = self._ids_where(filters)
        if not ids or dry_run:
            return len(ids)
        self._request("PATCH", f"biz_programs?{urllib.parse.urlencode(filters)}", {"status": "closed"}, prefer="return=minimal")
        return len(ids)

    def pending(self, limit: int = 50) -> list[dict[str, Any]]:
        query = urllib.parse.urlencode({"select": "*", "limit": str(max(1, limit))})
        rows = self._request("GET", f"biz_refine_queue?{query}")
        return rows if isinstance(rows, list) else []

    def programs_with_guide(self, limit: int = 200) -> list[dict[str, Any]]:
        """해설(guide)이 있는 공개 글 — 웹 후기 글을 맞출 때(백필) 쓴다. 조회수 순."""
        query = urllib.parse.urlencode(
            {
                "select": "id,name,guide",
                "deleted_at": "is.null",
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
