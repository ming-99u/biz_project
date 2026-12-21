"""바뀐 게 없으면 biz_upsert_program 이 행을 다시 쓰지 않는가 (2026-12-21).

왜 이 시험이 필요한가
  * Supabase 가 2026-12-20 'gov-project 디스크 IO 예산 부족'을 알렸다(복지·교원·공공임대모아와 같은 DB).
  * biz_programs 는 372행에 갱신이 1만 4천 번 넘게 쌓였다 — 수집이 매번 모든 글을 보내고, 같은 지문이어도
    함수가 언제나 UPDATE 하며 첨부 본문 같은 긴 칸을 같은 값으로 다시 써서다.

지키려는 것 (010_biz_upsert_skip_noop.sql)
  1) 바꿀 칸이 하나도 없으면 UPDATE 전에 'unchanged' 로 돌아간다
  2) 긴 칸(attachment_text·attachments·extra·attachment_meta)은 값이 다를 때만 새 값을 넣는다
  3) 008 이 지키던 것 — 빈 값으로 지우지 않고 status 는 건드리지 않는다 — 은 그대로다
"""

from __future__ import annotations

import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
MIGRATION = ROOT / "sql" / "010_biz_upsert_skip_noop.sql"


def _unchanged_branch(sql: str) -> str:
    start = sql.index("if v_existing_hash = v_hash then")
    end = sql.index("return 'unchanged';\n  end if;", start)
    return sql[start:end]


class UpsertSkipNoopTest(unittest.TestCase):
    def setUp(self) -> None:
        self.sql = MIGRATION.read_text(encoding="utf-8")
        self.branch = _unchanged_branch(self.sql)

    def test_returns_before_update_when_nothing_changes(self) -> None:
        skip = self.branch.index("if not coalesce(v_changed, false) then")
        update = self.branch.index("update public.biz_programs")
        self.assertLess(skip, update, "바뀔 게 없으면 UPDATE 하기 전에 돌아가야 한다")
        self.assertIn("return 'unchanged';  -- 바꿀 게 없다", self.branch[skip:update])

    def test_change_check_covers_every_column_the_branch_writes(self) -> None:
        check = self.branch[self.branch.index("select v_reparsed") : self.branch.index("into v_changed")]
        for column in ("views", "attachment_text", "attachment_meta", "attachment_hash"):
            self.assertIn(column, check, f"{column} 이 바뀌어도 건너뛰면 그 값이 DB 에 닿지 않는다")

    def test_long_columns_are_rewritten_only_when_different(self) -> None:
        for column in ("attachment_text", "attachments", "extra", "attachment_meta"):
            m = re.search(rf"\b{column}\s*=\s*case(.*?)end", self.branch, re.S)
            self.assertIsNotNone(m, f"{column} 갱신식을 찾지 못했다")
            self.assertIn("is distinct from", m.group(1), f"{column} 은 값이 다를 때만 새로 넣어야 한다(같으면 긴 칸을 다시 쓴다)")

    def test_keeps_008_rules(self) -> None:
        update = self.branch[self.branch.index("update public.biz_programs") :]
        self.assertNotRegex(update, r"\bstatus\s*=", "unchanged 분기는 status(AI 게이트·마감)를 건드리지 않는다")
        self.assertIn("coalesce(payload->>'attachment_text','') <> ''", update, "빈 첨부 본문으로 지우지 않는다")
        self.assertIn("when v_reparsed then null", update, "파싱이 값을 고치면 해설을 다시 만들게 한다")

    def test_other_branches_still_return_their_labels(self) -> None:
        for label in ("'inserted'", "'unchanged'", "'updated'"):
            self.assertIn(f"return {label}", self.sql)


if __name__ == "__main__":
    unittest.main()
