"""2026-12-26 점검 — 비율 표 행이 억원으로 읽히던 문제 · apply-refined 200건 창이 공개 글로 차던 문제.

* 128529 `(비율) 48.6 37.4 5.2 1.8 3.0` — 머리글이 `(단위 : 억원, %, 건)` 이라 `table_figures` 가 48.6억원으로 읽었고,
  정답인 `48.6%` 는 figures 가 몰라 반려됐다. 이제 비율 행은 `48.6%` 로 기록한다.
* apply-refined 대기열: `--include-refined` 가 공개 스냅샷 행(quality 가 트림돼 publishable=False)으로 200칸을 채워
  검증 통과 미공개 대기열이 창 밖으로 밀렸다 — 반영 가능한 행을 먼저 뽑는다.
"""

from __future__ import annotations

import datetime as dt
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import ai_refine, pipeline  # noqa: E402

RATIO_128529 = "\n".join(
    [
        "< 분야별 창업지원 공고 건수 및 공고예산 현황(단위 : 억원, %, 건)>",
        "구분 융자·보증 사업화 기술개발(R&D) 시설·공간·보육 글로벌 진출",
        "공고예산 18,252 14,059 1,945 689 1,112",
        "(비율) 48.6 37.4 5.2 1.8 3.0",
        "공고수 16 210 11 119 29",
        "구분 행사·네트워크 멘토링·컨설팅‧교육 인력 합계",
        "공고예산 745 724 18 37,544",
        "(비율) 2.0 1.9 0.0 100.0",
    ]
)


class RatioTableTest(unittest.TestCase):
    def test_ratio_row_is_percent_not_money(self):
        found = ai_refine.table_figures(RATIO_128529)
        self.assertEqual(found.get("48.6%"), "48.6")
        self.assertEqual(found.get("37.4%"), "37.4")
        self.assertEqual(found.get("100%"), "100.0")
        # 금액으로 읽던 값이 없어야 한다
        for money in ("4860000000원", "3740000000원", "520000000원", "10000000000원"):
            self.assertNotIn(money, found)
        # 같은 표의 금액 행은 그대로 억원으로 읽는다
        self.assertEqual(found.get("1825200000000원"), "18,252")

    def test_pipe_ratio_row_too(self):
        found = ai_refine.table_figures("(단위: 억원, %)\n구분 | 지원금액 | 비고\n(비율) | 48.6 | 37.4\nA | 5,000 | 10,000")
        self.assertEqual(found.get("48.6%"), "48.6")
        self.assertNotIn("4860000000원", found)
        self.assertIn("500000000000원", found)  # A | 5,000 은 그대로 금액

    def test_written_percent_figures_verify(self):
        # AI 가 정답(48.6%)을 쓰면 figures 키가 표의 비율 키와 같아야 통과한다
        self.assertIn("48.6%", ai_refine.figures("가장 큰 비중은 48.6% 입니다"))
        self.assertIn("48.6%", ai_refine.table_figures(RATIO_128529))


def _row(source_id: str, *, views: int, guide: dict | None) -> dict:
    row = {
        "id": f"bizinfo:PBLN_{source_id}",
        "source_id": source_id,
        "name": f"공고 {source_id}",
        "status": "open",
        "apply_end": "2099-12-31",
        "views": views,
        "attachment_hash": "att-" + source_id,
        "content_hash": "hash-" + source_id,
    }
    if guide is not None:
        row["guide"] = guide
    return row


class ExportWindowTest(unittest.TestCase):
    TRIMMED = {"headline": "스냅샷 해설", "attachment_hash": "att-old"}  # 공개 스냅샷 — quality 가 트림돼 있다
    OK = {"headline": "검증 통과", "attachment_hash": "att-x", "quality": {"ok": True}}

    def test_publishable_rows_beat_trimmed_snapshot_rows(self):
        # 2026-12-27: 트림 스냅샷 행(bucket 1)은 이제 순서만 뒤가 아니라 후보에서 빠진다 —
        # 12-26에는 순서만 뒤로 보냈으나, 그것이 --limit 200 창을 채워 skipped_trimmed 141건을 만들었다.
        rows = [
            _row("S1", views=90_000, guide=self.TRIMMED),
            _row("S2", views=80_000, guide=self.TRIMMED),
            _row("Q1", views=10, guide=self.OK),
            _row("Q2", views=5, guide=self.OK),
            _row("N1", views=1, guide=None),
        ]
        picked = pipeline.export_pending(rows, limit=3, only_missing=False, today=dt.date(2026, 12, 26))
        self.assertEqual([item["source_id"] for item in picked], ["Q1", "Q2", "N1"])
        # 같은 bucket 안에서는 조회수 내림차순 그대로 · 트림 스냅샷 행(quality 없음)은 빠진다
        picked_all = pipeline.export_pending(rows, limit=10, only_missing=False, today=dt.date(2026, 12, 26))
        self.assertEqual([item["source_id"] for item in picked_all], ["Q1", "Q2", "N1"])
        # `--include-refined` 와 무관하게 트림 행은 빠진다 (only_missing=True 에서도)
        # — 이 테스트의 OK 행은 attachment_hash 가 달라(att-x vs att-Q1/Q2) needs_refine 도 True 다
        picked_missing = pipeline.export_pending(rows, limit=10, today=dt.date(2026, 12, 26))
        self.assertEqual([item["source_id"] for item in picked_missing], ["Q1", "Q2", "N1"])
        self.assertNotIn("S1", [item["source_id"] for item in picked_missing])

    def test_only_missing_keeps_view_order(self):
        rows = [_row("A", views=1, guide=None), _row("B", views=99, guide=None), _row("C", views=50, guide=None)]
        picked = pipeline.export_pending(rows, limit=2, today=dt.date(2026, 12, 26))
        self.assertEqual([item["source_id"] for item in picked], ["B", "C"])


if __name__ == "__main__":
    unittest.main()
