"""요약문 재정제 — 스냅샷 행을 다듬고 바뀐 칸만 DB 로 보낸다."""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import tidy  # noqa: E402

ROW = {
    "id": "bizinfo:A",
    "name": "2026년 소상공인 정책자금 융자사업 공고",
    "summary": "2026년 소상공인 정책자금을 다음과 같이 공고합니다.\n☞ 「소상공인기본법」제2조의 소상공인\n※ 사업별 지원대상 상이 공고문 참조",
    "target": "소상공인",
    "apply_method": "온라인 접수\n※ 자세한 신청방법 공고문 참조\n- 접수 : ols.semas.or.kr",
    "guide": {"headline": "그대로 두는 해설"},
}


class TidyRowsTest(unittest.TestCase):
    def test_cleans_summary_and_method_but_keeps_name_and_guide(self):
        rows, changed = tidy.tidy_rows([ROW])
        self.assertEqual(len(changed), 1)
        program_id, diffs = changed[0]
        self.assertEqual(program_id, "bizinfo:A")
        self.assertIn("summary", diffs)
        self.assertIn("apply_method", diffs)
        self.assertNotIn("target", diffs)  # 이미 깨끗한 칸은 바꾸지 않는다

        row = rows[0]
        self.assertEqual(row["name"], ROW["name"])  # 제목은 공고 이름 그대로(규칙 1항)
        self.assertEqual(row["guide"], ROW["guide"])  # 해설은 2차 가공 몫
        self.assertNotIn("☞", row["summary"])
        self.assertNotIn("※", row["summary"])
        self.assertIn("소상공인", row["summary"])
        self.assertIn("ols.semas.or.kr", row["apply_method"])

    def test_order_is_kept_and_untouched_rows_are_not_reported(self):
        clean = {"id": "bizinfo:B", "summary": "이미 깨끗한 요약입니다.", "target": "소상공인"}
        rows, changed = tidy.tidy_rows([clean, ROW, clean])
        self.assertEqual([row["id"] for row in rows], ["bizinfo:B", "bizinfo:A", "bizinfo:B"])
        self.assertEqual([item[0] for item in changed], ["bizinfo:A"])

    def test_db_fields_only_sends_changed_allowed_columns(self):
        _rows, changed = tidy.tidy_rows([ROW])
        fields = tidy.db_fields(changed[0][1])
        self.assertEqual(set(fields), {"summary", "apply_method"})
        self.assertTrue(all(isinstance(value, str) for value in fields.values()))

    def test_empty_rows(self):
        rows, changed = tidy.tidy_rows([])
        self.assertEqual((rows, changed), ([], []))


if __name__ == "__main__":
    unittest.main()
