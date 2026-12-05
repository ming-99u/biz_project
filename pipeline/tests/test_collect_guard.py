"""하루 한 번만 수집한다 — 오늘(KST) 이미 정상 수집한 출처는 건너뛴다 (2026-12-06).

지키려는 것
  1) 수동 실행 뒤 예약 크론이 또 돌아도 기업마당 API 하루 한도를 두 번 쓰지 않는다
  2) 저장 시각은 UTC 로 적히므로 **KST 날짜**로 비교한다 (07:40 KST = 22:40 UTC 전날)
  3) 실패만 하고 끝난 출처(`last_error`)는 막지 않는다 — 다시 받아야 한다
  4) 정말 한 번 더 받아야 할 때는 `--force` 로 지나간다
  5) 상태 파일이 없거나 깨졌으면 그냥 수집한다 (막는 쪽으로 실패하지 않는다)
"""

from __future__ import annotations

import contextlib
import datetime as dt
import io
import json
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import cli, collect_guard  # noqa: E402
from biz_data.models import NormalizedProgram  # noqa: E402

TODAY = dt.date(2026, 12, 6)
# 2026-12-05 22:40 UTC = 2026-12-06 07:40 KST — 예약 크론이 도는 시각
TODAY_UTC = "2026-12-05T22:40:00+00:00"
YESTERDAY_UTC = "2026-12-05T03:00:00+00:00"


def program() -> NormalizedProgram:
    return NormalizedProgram(
        source="bizinfo",
        source_id="PBLN_GUARD",
        name="2026년 소상공인 정책자금 안내",
        url="https://example.test/guard",
        provider="중소벤처기업부",
        apply_end="2027-06-30",
    )


class StateTest(unittest.TestCase):
    def test_kst_date_converts_utc_timestamp(self):
        self.assertEqual(collect_guard.kst_date(TODAY_UTC), TODAY)
        self.assertEqual(collect_guard.kst_date(YESTERDAY_UTC), dt.date(2026, 12, 5))
        # 날짜만 적힌 예전 값도 읽는다
        self.assertEqual(collect_guard.kst_date("2026-12-06"), TODAY)
        self.assertIsNone(collect_guard.kst_date(None))
        self.assertIsNone(collect_guard.kst_date("어제"))

    def test_already_collected_today_reads_last_success(self):
        state = {"sources": {"bizinfo": {"last_success": TODAY_UTC}}}
        self.assertTrue(collect_guard.already_collected_today(state, "bizinfo", TODAY))
        self.assertFalse(collect_guard.already_collected_today(state, "kstartup", TODAY))
        # 하루 전에 성공한 출처는 다시 받는다
        self.assertFalse(
            collect_guard.already_collected_today({"sources": {"bizinfo": {"last_success": YESTERDAY_UTC}}}, "bizinfo", TODAY)
        )
        # 실패만 한 출처·기록이 없는 출처는 막지 않는다
        self.assertFalse(
            collect_guard.already_collected_today({"sources": {"bizinfo": {"last_error": "HTTP 500"}}}, "bizinfo", TODAY)
        )
        self.assertFalse(collect_guard.already_collected_today({}, "bizinfo", TODAY))

    def test_load_tolerates_missing_and_broken_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            missing = pathlib.Path(tmp) / "none.json"
            self.assertEqual(collect_guard.load(missing), {"version": 1, "sources": {}})
            broken = pathlib.Path(tmp) / "broken.json"
            broken.write_text("{not json", encoding="utf-8")
            self.assertEqual(collect_guard.load(broken), {"version": 1, "sources": {}})
            odd = pathlib.Path(tmp) / "odd.json"
            odd.write_text(json.dumps({"sources": ["bizinfo"]}), encoding="utf-8")
            self.assertEqual(collect_guard.load(odd), {"version": 1, "sources": {}})

    def test_mark_writes_utc_and_keeps_history(self):
        state = collect_guard.mark(
            {"version": 1, "sources": {}}, "bizinfo", ok=True, at=dt.datetime(2026, 12, 6, 7, 40, tzinfo=collect_guard.KST), count=3
        )
        entry = state["sources"]["bizinfo"]
        self.assertEqual(entry["last_success"], "2026-12-05T22:40:00+00:00")  # UTC 로 적는다
        self.assertEqual(entry["last_count"], 3)
        state = collect_guard.mark(state, "bizinfo", ok=False, error="HTTP 500")
        self.assertEqual(state["sources"]["bizinfo"]["last_error"], "HTTP 500")
        self.assertEqual(state["sources"]["bizinfo"]["last_success"], "2026-12-05T22:40:00+00:00")  # 지난 성공은 남긴다


class CollectOnceTest(unittest.TestCase):
    """수집 명령이 같은 날 두 번 API 를 부르지 않는지 (네트워크 없이)."""

    class CountingSource:
        def __init__(self) -> None:
            self.calls = 0

        def collect(self, **_kwargs):
            self.calls += 1
            return [program()]

    def _run(self, args: list[str]) -> int:
        with contextlib.redirect_stdout(io.StringIO()):
            return cli.main(args)

    def test_skips_when_collected_today(self):
        with tempfile.TemporaryDirectory() as tmp:
            state = pathlib.Path(tmp) / "state.json"
            collect_guard.save(state, {"version": 1, "sources": {"bizinfo": {"last_success": TODAY_UTC}}})
            out = pathlib.Path(tmp) / "programs.json"
            source = self.CountingSource()
            with mock.patch("biz_data.cli.adapter", return_value=source):
                code = self._run(
                    ["collect", "--source", "bizinfo", "--out", str(out), "--state", str(state), "--today", TODAY.isoformat()]
                )
            self.assertEqual(code, 0)
            self.assertEqual(source.calls, 0, "오늘 이미 수집했으면 원본 API 를 부르지 않는다")
            self.assertFalse(out.exists(), "건너뛴 실행은 스냅샷을 덮어쓰지 않는다")

    def test_force_collects_again(self):
        with tempfile.TemporaryDirectory() as tmp:
            state = pathlib.Path(tmp) / "state.json"
            collect_guard.save(state, {"version": 1, "sources": {"bizinfo": {"last_success": TODAY_UTC}}})
            out = pathlib.Path(tmp) / "programs.json"
            source = self.CountingSource()
            with mock.patch("biz_data.cli.adapter", return_value=source):
                code = self._run(
                    [
                        "collect",
                        "--source",
                        "bizinfo",
                        "--out",
                        str(out),
                        "--state",
                        str(state),
                        "--today",
                        TODAY.isoformat(),
                        "--force",
                    ]
                )
            self.assertEqual(code, 0)
            self.assertEqual(source.calls, 1)
            self.assertTrue(out.exists())

    def test_collects_when_yesterday_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            state = pathlib.Path(tmp) / "state.json"
            collect_guard.save(state, {"version": 1, "sources": {"bizinfo": {"last_success": YESTERDAY_UTC}}})
            source = self.CountingSource()
            with mock.patch("biz_data.cli.adapter", return_value=source):
                code = self._run(
                    [
                        "collect",
                        "--source",
                        "bizinfo",
                        "--out",
                        str(pathlib.Path(tmp) / "programs.json"),
                        "--state",
                        str(state),
                        "--today",
                        TODAY.isoformat(),
                    ]
                )
            self.assertEqual(code, 0)
            self.assertEqual(source.calls, 1)

    def test_success_is_recorded_after_collect(self):
        with tempfile.TemporaryDirectory() as tmp:
            state = pathlib.Path(tmp) / "state.json"
            with mock.patch("biz_data.cli.adapter", return_value=self.CountingSource()):
                code = self._run(
                    [
                        "collect",
                        "--source",
                        "bizinfo",
                        "--out",
                        str(pathlib.Path(tmp) / "programs.json"),
                        "--state",
                        str(state),
                        "--today",
                        TODAY.isoformat(),
                    ]
                )
            self.assertEqual(code, 0)
            self.assertTrue(collect_guard.already_collected_today(collect_guard.load(state), "bizinfo"))

    def test_failed_collect_is_recorded_and_next_run_retries(self):
        class BoomSource:
            def collect(self, **_kwargs):
                raise RuntimeError("기업마당 응답 없음")

        with tempfile.TemporaryDirectory() as tmp:
            state = pathlib.Path(tmp) / "state.json"
            with mock.patch("biz_data.cli.adapter", return_value=BoomSource()):
                code = self._run(
                    [
                        "collect",
                        "--source",
                        "bizinfo",
                        "--out",
                        str(pathlib.Path(tmp) / "programs.json"),
                        "--state",
                        str(state),
                        "--today",
                        TODAY.isoformat(),
                    ]
                )
            self.assertEqual(code, 2, "수집 실패는 오류 코드로 끝난다")
            saved = collect_guard.load(state)
            self.assertIn("기업마당", str(saved["sources"]["bizinfo"].get("last_error")))
            self.assertFalse(collect_guard.already_collected_today(saved, "bizinfo", TODAY), "실패한 출처는 막지 않는다")
