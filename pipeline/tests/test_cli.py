"""CLI 왕복 — 대기열 뽑기 → 가공 → 합치기 → (드라이런) 반영. 키·네트워크 없이."""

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

from biz_data import cli, enrich, pipeline  # noqa: E402
from biz_data.models import NormalizedProgram  # noqa: E402

NOTICE = """사업개요
○ 신청기간: 2027. 12. 1. ~ 12. 20.

지원내용
○ 업체당 최대 5,000만원
○ 금리: 연 2.5% 고정

제출서류
□ 사업자등록증명원
□ 시설개선 견적서

유의사항
※ 예산 소진 시 조기 마감될 수 있습니다.
※ 동일 시설에 중복 지원은 불가합니다.
※ 허위 서류 제출 시 지원금 환수 및 참여 제한됩니다.

문의처
○ 소상공인지원센터 02-000-0000 (평일 09:00~18:00)
○ 접수는 온라인 신청서 제출 후 담당자 확인 순서로 진행됩니다.
○ 지원 대상 확인을 위해 현장 확인이 있을 수 있습니다.
"""


def NormalizedProvider() -> NormalizedProgram:  # noqa: N802 - 테스트 도우미
    program = NormalizedProgram(
        source="bizinfo",
        source_id="PBLN_TEST",
        name="2026년 시설개선 자금 지원",
        url="https://example.test",
        provider="중소벤처기업부",
        attachments=[{"name": "공고문.hwp", "url": "https://example.test/a.hwp"}],
    )
    program.attachment_text = "[공고문.hwp]\n" + NOTICE
    program.attachment_meta = [{"name": "공고문.hwp", "method": "hwp5", "chars": len(NOTICE)}]
    return program


def row(source_id: str, views: int = 5) -> dict:
    return {
        "id": f"bizinfo:{source_id}",
        "source": "bizinfo",
        "source_id": source_id,
        "name": f"공고 {source_id}",
        "url": "https://example.test",
        "category": "금융",
        "region": "전국",
        "provider": "중소벤처기업부",
        "summary": "지원합니다.",
        "apply_start": "2026-12-01",
        "apply_end": "2099-12-31",  # 시험이 오늘 날짜에 따라 마감으로 바뀌지 않게 먼 날짜
        "status": "open",
        "views": views,
        "hashtags": [],
        "attachments": [{"name": "공고문.hwp", "url": "https://example.test/a.hwp"}],
        "attachment_text": "[공고문.hwp]\n지원내용\n○ 업체당 최대 5,000만원\n○ 금리: 연 2.5% 고정\n\n제출서류\n□ 사업자등록증명원\n",
        "attachment_meta": [{"name": "공고문.hwp", "chars": 60}],
        "attachment_hash": "att-" + source_id,
        "content_hash": "hash-" + source_id,
        "extra": {},
        "updated_at": None,
    }


class CollectTest(unittest.TestCase):
    """수집 단계가 첨부 텍스트를 줄여 저장하고 해설까지 넣는지(네트워크 없이)."""

    class FakeSource:
        def collect(self, **kwargs):
            program = NormalizedProvider()
            return [program]

    def test_collect_writes_guide_and_short_text(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = pathlib.Path(tmp) / "programs.json"
            queue = pathlib.Path(tmp) / "queue.json"
            with mock.patch("biz_data.cli.adapter", return_value=self.FakeSource()):
                with contextlib.redirect_stdout(io.StringIO()):
                    code = cli.main(
                        [
                            "collect",
                            "--force",
                            "--source",
                            "bizinfo",
                            "--out",
                            str(out),
                            "--store-chars",
                            "60",
                            "--queue-out",
                            str(queue),
                        ]
                    )
            self.assertEqual(code, 0)
            # 새 글은 규칙 해설만으로 공개 스냅샷에 들어가지 않는다 — AI 가 쓴 뒤에만 공개(대기열로 간다)
            self.assertEqual(json.loads(out.read_text(encoding="utf-8")), [])
            rows = json.loads(queue.read_text(encoding="utf-8"))
            self.assertEqual(len(rows), 1)
            row = rows[0]
            self.assertEqual(row["limit_text"], "5,000만원")
            self.assertEqual(row["rate_text"], "연 2.5% 고정")
            self.assertEqual(len(row["documents"]), 2)
            self.assertIn("조기 마감", " ".join(row["pitfalls"]))
            self.assertLessEqual(len(row["attachment_text"]), 61, "저장 길이는 --store-chars 로 줄인다")
            self.assertTrue(row["guide"]["headline"])


class CollectFullSourceTest(unittest.TestCase):
    """전문은 커밋하지 않는 파일(--sources-out)로 나가고, 스냅샷에는 지금처럼 발췌만 남는다."""

    BODY = NOTICE + "".join(f"{n}. 세부 안내 {n}번째 줄입니다.\n" for n in range(1, 2500))

    class FakeSource:
        def collect(self, **kwargs):
            return [
                NormalizedProgram(
                    source="bizinfo",
                    source_id="PBLN_FULL",
                    name="2026년 시설개선 자금 지원",
                    url="https://example.test",
                    attachments=[{"name": "공고문.hwp", "url": "https://example.test/a.hwp"}],
                )
            ]

    def _collect(self, base: pathlib.Path) -> tuple[dict, list[dict], mock.Mock]:
        from biz_data import attachments

        queue, sources = base / "queue.json", base / "sources.json"
        downloaded = attachments.Downloaded(name="공고문.hwp", data=b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1", content_type="", url="")
        with (
            mock.patch("biz_data.cli.adapter", return_value=self.FakeSource()),
            mock.patch("biz_data.attachments.fetch_attachment", return_value=downloaded) as fetch,
            mock.patch("biz_data.attachments.extract_text", return_value=attachments.Extraction(text=self.BODY, method="hwp5")),
            contextlib.redirect_stdout(io.StringIO()),
        ):
            code = cli.main(
                ["collect", "--force", "--source", "bizinfo", "--out", str(base / "programs.json"), "--queue-out", str(queue),
                 "--attachments", "5", "--cache-dir", "", "--state", str(base / "state.json"), "--sources-out", str(sources)]
            )
        self.assertEqual(code, 0)
        return json.loads(queue.read_text(encoding="utf-8"))[0], json.loads(sources.read_text(encoding="utf-8")), fetch

    def test_full_text_goes_to_sources_file_and_snapshot_keeps_excerpt(self):
        full = "[공고문.hwp]\n" + self.BODY
        full_hash = NormalizedProgram(source="bizinfo", source_id="x", name="", attachment_text=full).attachment_hash()
        with tempfile.TemporaryDirectory() as tmp:
            base = pathlib.Path(tmp)
            first, sources, fetch = self._collect(base)
            self.assertGreater(len(full), 40_000)
            self.assertEqual(len(sources), 1)
            self.assertEqual(sources[0]["program_id"], "bizinfo:PBLN_FULL")
            self.assertEqual(sources[0]["text"], full.rstrip("\n"), "전문은 자르지 않는다")
            self.assertTrue(sources[0]["meta"][0]["full"])
            # 스냅샷 행은 발췌(--store-chars 기본 1,500자)지만 해시는 전문 기준 — DB 의 changed 판단이 전문을 따른다
            self.assertEqual(first["attachment_text"], full[:1500].rstrip() + "…")
            self.assertEqual(first["attachment_hash"], full_hash)
            self.assertEqual(sources[0]["attachment_hash"], full_hash)
            self.assertEqual(first["guide"]["attachment_hash"], full_hash)
            self.assertLessEqual(first["guide"]["attachment_chars"], 8_001, "규칙 초안은 예전처럼 앞 8,000자만 본다")

            # 이튿날 — 본문(발췌)을 이어 받는다. 해시를 발췌로 다시 계산하지 않고, 전문 파일에 발췌를 싣지 않는다.
            second, sources, fetch = self._collect(base)
            self.assertEqual(fetch.call_count, 0)
            self.assertEqual(sources, [])
            self.assertEqual(second["attachment_text"], first["attachment_text"])
            self.assertEqual(second["attachment_hash"], full_hash)
            self.assertEqual(second["guide"]["attachment_hash"], full_hash)

    def test_rule_draft_of_a_long_notice_is_the_same_as_before(self):
        """긴 원문 — 규칙 초안(refine.build_guide)은 예전 한도(8,000자)로 자른 본문으로 만든 것과 같다."""
        from biz_data import refine

        now = dt.datetime(2026, 12, 8, tzinfo=dt.timezone.utc)
        program = self.FakeSource().collect()[0]
        program.attachment_meta = [{"name": "공고문.hwp", "chars": len(self.BODY)}]
        # 예전: 파일에서 8,000자만 뽑고(extract_text), 머리표를 붙여 다시 8,000자로 자른 본문
        old = ("[공고문.hwp]\n" + self.BODY[:8000].rstrip() + "…")[:8000].rstrip() + "…"
        program.attachment_text = old
        before = refine.build_guide(program.to_dict(), generated_at=now)
        program.attachment_text = "[공고문.hwp]\n" + self.BODY
        after = refine.build_guide(program.to_dict(), generated_at=now)
        self.assertEqual(after, before)
        self.assertEqual(before["limit_text"], "5,000만원")

    def test_sources_apply_upserts_each_row(self):
        class Db:
            saved: list[dict] = []

            def upsert_source(self, row):
                self.saved.append(row)

        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "sources.json"
            rows = [{"program_id": "bizinfo:A", "text": "본문", "meta": [{"full": True}], "attachment_hash": "h"}]
            path.write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
            with mock.patch("biz_data.cli.Supabase.from_env", return_value=Db()), contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(cli.main(["sources-apply", "--in", str(path)]), 0)
                # 수집을 건너뛴 날은 파일이 없다 — 할 일 없이 끝난다
                self.assertEqual(cli.main(["sources-apply", "--in", str(path) + ".none"]), 0)
        self.assertEqual(Db.saved, rows)


class CollectOrderTest(unittest.TestCase):
    """첨부는 '저장할 공고'에 받는다.

    예전에는 수집 직후 앞쪽 30건에서 첨부를 받은 뒤 정렬·절단해서, 버려질 공고에 첨부 비용을 쓰고
    실제로 저장되는 공고는 본문 없이 남았다(2026-12-01 실측 5/120건).
    """

    class FakeSource:
        def collect(self, **kwargs):
            self.collect_kwargs = kwargs
            out = []
            for source_id, end in (("A", "2027-06-30"), ("B", "2026-12-05"), ("C", "2026-12-10")):
                program = NormalizedProvider()
                program.source_id = source_id
                program.apply_end = end
                out.append(program)
            return out

    def test_attachments_go_to_rows_that_are_kept(self):
        captured: list[str] = []

        def fake_enrich(programs, **_kwargs):
            captured.extend(program.source_id for program in programs)
            for program in programs:
                program.attachment_text = "[공고문.hwp]\n" + NOTICE
            return enrich.EnrichStats(tried=len(captured), ok=len(captured))

        with tempfile.TemporaryDirectory() as tmp:
            out = pathlib.Path(tmp) / "programs.json"
            queue = pathlib.Path(tmp) / "queue.json"
            with mock.patch("biz_data.cli.adapter", return_value=self.FakeSource()):
                with mock.patch("biz_data.cli.enrich.enrich", side_effect=fake_enrich):
                    with contextlib.redirect_stdout(io.StringIO()):
                        code = cli.main(
                            [
                                "collect",
                                "--force",
                                "--source",
                                "bizinfo",
                                "--out",
                                str(out),
                                "--limit",
                                "2",
                                "--attachments",
                                "5",
                                "--queue-out",
                                str(queue),
                                "--today",
                                "2026-12-04",
                            ]
                        )
            self.assertEqual(code, 0)
            self.assertEqual(captured, ["B", "C"], "마감이 이른 순으로 남는 2건에만 첨부를 받는다")
            rows = json.loads(queue.read_text(encoding="utf-8"))
            self.assertEqual([row["source_id"] for row in rows], ["B", "C"])
            self.assertTrue(all(row["attachment_text"] for row in rows), "저장된 공고는 본문이 있어야 한다")
            self.assertEqual([row["limit_text"] for row in rows], ["5,000만원", "5,000만원"])


class CollectNewFirstTest(unittest.TestCase):
    """새로 올라온 공고가 기존 공개분에 밀리지 않는다(2026-12-04 개편).

    예전에는 조회수만 보고 잘라서, 방금 등록된 공고(조회수 0)가 늘 뒤로 밀려
    하루 300건 후보에도 못 들었다. 이제는 신규·미공개 → 마감임박 → 조회수 순으로
    세우고, 마감이 지난 공고는 맨 뒤로 보낸다.
    """

    class FakeSource:
        def __init__(self, specs):
            self.specs = specs

        def collect(self, **kwargs):
            out = []
            for source_id, end, views in self.specs:
                program = NormalizedProvider()
                program.source_id = source_id
                program.apply_end = end
                program.views = views
                out.append(program)
            return out

    def _collect(self, specs, previous_rows, limit):
        captured: list[str] = []

        def fake_enrich(programs, **_kwargs):
            captured.extend(program.source_id for program in programs)
            for program in programs:
                program.attachment_text = "[공고문.hwp]\n" + NOTICE
            return enrich.EnrichStats(tried=len(captured), ok=len(captured))

        with tempfile.TemporaryDirectory() as tmp:
            out = pathlib.Path(tmp) / "programs.json"
            if previous_rows:
                out.write_text(json.dumps(previous_rows, ensure_ascii=False), encoding="utf-8")
            source = self.FakeSource(specs)
            with (
                mock.patch("biz_data.cli.adapter", return_value=source),
                mock.patch("biz_data.cli.enrich.enrich", side_effect=fake_enrich),
                contextlib.redirect_stdout(io.StringIO()),
            ):
                code = cli.main(
                    [
                        "collect",
                        "--force",
                        "--source",
                        "bizinfo",
                        "--out",
                        str(out),
                        "--limit",
                        str(limit),
                        "--attachments",
                        "5",
                        "--queue-out",
                        "",
                    ]
                )
        self.assertEqual(code, 0)
        return captured

    def test_new_notice_beats_popular_old_one(self):
        today = pipeline.today_kst()
        soon = (today + dt.timedelta(days=2)).isoformat()
        late = (today + dt.timedelta(days=200)).isoformat()
        captured = self._collect(
            [("OLD", soon, 900), ("NEW", late, 0)],
            previous_rows=[row("OLD")],
            limit=1,
        )
        self.assertEqual(captured, ["NEW"], "마감이 늦어도 처음 본 공고를 먼저 남긴다")

    def test_expired_notice_goes_last(self):
        today = pipeline.today_kst()
        expired = (today - dt.timedelta(days=1)).isoformat()
        late = (today + dt.timedelta(days=200)).isoformat()
        captured = self._collect(
            [("EXP", expired, 5000), ("NEW", late, 0)],
            previous_rows=[],
            limit=1,
        )
        self.assertEqual(captured, ["NEW"], "마감 지난 공고는 조회수가 많아도 뒤로")

    def test_defaults_cover_about_a_thousand_candidates(self):
        self.assertEqual(cli.DEFAULT_PAGES, 10, "한 페이지 100건 × 10쪽 ≈ 1,000건")
        self.assertEqual(cli.DEFAULT_LIMIT, 300)


class CollectCarryOverTest(unittest.TestCase):
    """오늘 수집에 없는 어제 공개분(상한 초과로 이월된 글)은 대기열 파일에 이어 남는다(2026-12-05)."""

    class FakeSource:
        def __init__(self, specs):
            self.specs = specs

        def collect(self, **kwargs):
            out = []
            for source_id, end in self.specs:
                program = NormalizedProvider()
                program.source_id = source_id
                program.apply_end = end
                out.append(program)
            return out

    def _run(self, specs, previous_public, previous_queue):
        with tempfile.TemporaryDirectory() as tmp:
            base = pathlib.Path(tmp)
            out = base / "programs.json"
            queue = base / "queue.json"
            if previous_public:
                out.write_text(json.dumps(previous_public, ensure_ascii=False), encoding="utf-8")
            if previous_queue:
                queue.write_text(json.dumps({"version": 1, "items": previous_queue}, ensure_ascii=False), encoding="utf-8")

            def fake_enrich(programs, **_kwargs):
                for program in programs:
                    program.attachment_text = "[공고문.hwp]\n" + NOTICE
                return enrich.EnrichStats(tried=len(programs), ok=len(programs))

            buffer = io.StringIO()
            with (
                mock.patch("biz_data.cli.adapter", return_value=self.FakeSource(specs)),
                mock.patch("biz_data.cli.enrich.enrich", side_effect=fake_enrich),
                contextlib.redirect_stdout(buffer),
            ):
                code = cli.main(
                    [
                        "collect",
                        "--force",
                        "--source",
                        "bizinfo",
                        "--out",
                        str(out),
                        "--queue-out",
                        str(queue),
                    ]
                )
            written = json.loads(queue.read_text(encoding="utf-8")) if queue.exists() else []
            if isinstance(written, dict):
                written = written.get("items") or []
            return code, buffer.getvalue(), [item["source_id"] for item in written]

    def test_deferred_item_is_written_back_to_the_queue(self):
        source = row("YESTERDAY")
        source.update(
            {
                "apply_start": None,
                "apply_end": None,
                "updated_at": "2026-11-20",
                "attachment_text": "[공고문.hwp]\n" + NOTICE,
            }
        )
        deferred = pipeline.refine_items([source])[0]
        code, printed, queued = self._run([("TODAY", "2099-12-31")], [deferred], [deferred])
        self.assertEqual(code, 0)
        self.assertIn("이어 받은 이월 1", printed)
        self.assertEqual(sorted(queued), ["TODAY", "YESTERDAY"], "오늘 수집분 + 어제 이월분")

    def test_item_collected_again_is_not_duplicated(self):
        source = row("SAME")
        source.update({"attachment_text": "[공고문.hwp]\n" + NOTICE})
        same = pipeline.refine_items([source])[0]
        code, _printed, queued = self._run([("SAME", "2099-12-31")], [same], [same])
        self.assertEqual(code, 0)
        self.assertEqual(queued, ["SAME"])


class CollectClosedTest(unittest.TestCase):
    """이미 마감된 공고는 collect 단계에서 뺀다 — 첨부·limit 자리·대기열을 쓰지 않게(2026-12-04)."""

    class FakeSource:
        def collect(self, **kwargs):
            out = []
            for source_id, end in (("P", "2026-12-01"), ("T", "2026-12-04"), ("N", "2026-12-20"), ("X", None)):
                program = NormalizedProvider()
                program.source_id = source_id
                program.apply_end = end
                out.append(program)
            return out

    def _run(self, extra: list[str], out: pathlib.Path):
        enriched: list[str] = []

        def fake_enrich(programs, **_kwargs):
            enriched.extend(program.source_id for program in programs)
            return enrich.EnrichStats(tried=len(enriched), ok=len(enriched))

        buffer = io.StringIO()
        with (
            mock.patch("biz_data.cli.adapter", return_value=self.FakeSource()),
            mock.patch("biz_data.cli.enrich.enrich", side_effect=fake_enrich),
            contextlib.redirect_stdout(buffer),
        ):
            # 이전 공개 스냅샷에 있던 글만 공개로 남는다(새 글은 AI 가 쓴 뒤에만 공개) — 전부 어제 공개됐던 글로 둔다
            out.write_text(
                json.dumps([{"id": f"bizinfo:{source_id}"} for source_id in "PTNX"]), encoding="utf-8"
            )
            code = cli.main(
                ["collect", "--force", "--source", "bizinfo", "--out", str(out), "--attachments", "5", "--queue-out", "", "--today", "2026-12-04", *extra]
            )
        return code, enriched, buffer.getvalue(), json.loads(out.read_text(encoding="utf-8"))

    def test_closed_notice_is_dropped_before_attachments(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = pathlib.Path(tmp) / "programs.json"
            code, enriched, printed, rows = self._run([], out)
        self.assertEqual(code, 0)
        self.assertIn("이미 마감된 공고 1건 제외", printed)
        self.assertNotIn("P", enriched, "마감된 공고에는 첨부를 받지 않는다")
        # 순서는 오늘 날짜 기준 우선순위(신규 → 마감임박 → 조회수)라 날짜에 따라 달라진다 — 내용만 본다
        self.assertEqual(sorted(row["source_id"] for row in rows), ["N", "T", "X"])

    def test_include_closed_keeps_everything(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = pathlib.Path(tmp) / "programs.json"
            code, enriched, printed, rows = self._run(["--include-closed"], out)
        self.assertEqual(code, 0)
        self.assertNotIn("제외", printed)
        self.assertIn("P", enriched, "--include-closed 면 마감 공고도 수집·첨부 대상에 남는다")
        # 그래도 공개 스냅샷에는 마감 공고가 들어가지 않는다(split_for_publish 의 기존 기준 그대로)
        # 순서는 오늘 날짜 기준 우선순위(신규 → 마감임박 → 조회수)라 날짜에 따라 달라진다 — 내용만 본다
        self.assertEqual(sorted(row["source_id"] for row in rows), ["N", "T", "X"])


class CliRoundTripTest(unittest.TestCase):
    def test_export_refine_merge_apply(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = pathlib.Path(tmp)
            snapshot = base / "programs.json"
            snapshot.write_text(json.dumps([row("A"), row("B", views=1)], ensure_ascii=False), encoding="utf-8")

            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                self.assertEqual(cli.main(["export-pending", "--in", str(snapshot), "--out", str(base / "pending.json"), "--limit", "1"]), 0)
                self.assertEqual(cli.main(["refine", "--in", str(base / "pending.json"), "--out", str(base / "refined.json")]), 0)
                self.assertEqual(cli.main(["merge-refined", "--snapshot", str(snapshot), "--refined", str(base / "refined.json")]), 0)
                self.assertEqual(cli.main(["apply-refined", "--in", str(base / "refined.json"), "--dry-run"]), 0)

            pending = json.loads((base / "pending.json").read_text(encoding="utf-8"))
            self.assertEqual(pending["count"], 1)
            self.assertEqual(pending["items"][0]["source_id"], "A", "조회수가 큰 공고부터")

            refined = json.loads((base / "refined.json").read_text(encoding="utf-8"))
            self.assertEqual(refined["items"][0]["limit_text"], "5,000만원")
            self.assertEqual(refined["items"][0]["guide"]["attachment_hash"], "att-A")

            rows = json.loads(snapshot.read_text(encoding="utf-8"))
            self.assertEqual(rows[0]["limit_text"], "5,000만원")
            self.assertIn("guide", rows[0])
            self.assertNotIn("guide", rows[1], "대기열에 없던 공고는 그대로")

    def test_export_pending_reads_queue_alongside_snapshot(self):
        """공개 스냅샷 옆의 queue.json(이월분)도 함께 읽는다 — 하루 상한 초과분이 사라지지 않게(2026-12-05)."""
        with tempfile.TemporaryDirectory() as tmp:
            base = pathlib.Path(tmp)
            snapshot = base / "programs.json"
            snapshot.write_text(json.dumps([row("A")], ensure_ascii=False), encoding="utf-8")
            queue = base / "queue.json"
            queue.write_text(
                json.dumps({"version": 1, "count": 2, "items": [row("A"), row("B")]}, ensure_ascii=False),
                encoding="utf-8",
            )
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                self.assertEqual(cli.main(["export-pending", "--in", str(snapshot), "--out", str(base / "pending.json")]), 0)
            pending = json.loads((base / "pending.json").read_text(encoding="utf-8"))
            self.assertEqual(sorted(item["source_id"] for item in pending["items"]), ["A", "B"])
            self.assertIn("queue.json", out.getvalue())

    def test_refine_keep_guide_keeps_existing(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = pathlib.Path(tmp)
            existing = row("A")
            existing["guide"] = {"headline": "이미 만든 해설", "attachment_hash": "att-A"}
            queue = base / "queue.json"
            queue.write_text(json.dumps({"items": [existing, row("B")]}, ensure_ascii=False), encoding="utf-8")
            out = base / "out.json"
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(cli.main(["refine", "--keep-guide", "--in", str(queue), "--out", str(out)]), 0)
            rows = json.loads(out.read_text(encoding="utf-8"))["items"]
            by_id = {item["id"]: item for item in rows}
            self.assertEqual(by_id["bizinfo:A"]["guide"]["headline"], "이미 만든 해설")
            self.assertTrue(by_id["bizinfo:B"]["guide"]["headline"])

    def test_apply_without_secrets_fails_clearly(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "refined.json"
            path.write_text(json.dumps({"items": [row("A")]}, ensure_ascii=False), encoding="utf-8")
            err = io.StringIO()
            with contextlib.redirect_stderr(err):
                code = cli.main(["apply-refined", "--in", str(path)])
            self.assertEqual(code, 2)
            self.assertIn("SUPABASE", err.getvalue())

    def test_export_pending_without_db_or_file(self):
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            code = cli.main(["export-pending", "--out", "/tmp/none.json"])
        self.assertEqual(code, 2)
        self.assertIn("--in", err.getvalue())

    def test_apply_dry_run_prints_daily_cap(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "refined.json"
            items = []
            for source_id in ("A", "B", "C"):
                base = row(source_id)
                base["name"] = f"2026년 시설개선 자금 지원 공고 {source_id}"
                base["attachment_text"] = "[공고문.hwp]\n" + NOTICE
                base["attachment_meta"] = [{"name": "공고문.hwp", "chars": len(NOTICE)}]
                items.append(base)
            items = pipeline.refine_items(items)
            path.write_text(json.dumps({"items": items}, ensure_ascii=False), encoding="utf-8")
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                code = cli.main(["apply-refined", "--in", str(path), "--dry-run", "--max-new", "1"])
            self.assertEqual(code, 0)
            self.assertIn("다음 날로 미룬 2건", out.getvalue())

    def test_expire_without_secrets_fails_clearly(self):
        err = io.StringIO()
        with mock.patch("biz_data.cli.Supabase.from_env", return_value=None):
            with contextlib.redirect_stderr(err):
                code = cli.main(["expire", "--dry-run"])
            self.assertEqual(code, 2)
            self.assertIn("SUPABASE", err.getvalue())


if __name__ == "__main__":
    unittest.main()

class CollectRunLogTest(unittest.TestCase):
    """수집·적재가 끝나면 biz_collect_runs 에 한 줄 남긴다 — /admin '최근 수집' (2026-12-19).

    예전에는 supabase.log_run() 이 정의만 있고 아무도 부르지 않아, 운영자 화면의 그 칸이 늘
    "수집 기록이 아직 없어요" 였다.
    """

    class FakeDb:
        def __init__(self):
            self.rows: list[dict] = []

        def log_run(self, row):
            self.rows.append(row)

    def test_collect_records_a_run_row(self):
        db = self.FakeDb()

        class Source:
            def collect(self, **kwargs):
                program = NormalizedProvider()
                program.source_id = "RUN1"
                program.apply_end = (pipeline.today_kst() + dt.timedelta(days=30)).isoformat()
                return [program]

        with tempfile.TemporaryDirectory() as tmp:
            base = pathlib.Path(tmp)
            with mock.patch("biz_data.cli.adapter", return_value=Source()), \
                 mock.patch("biz_data.cli.Supabase.from_env", return_value=db), \
                 contextlib.redirect_stdout(io.StringIO()):
                code = cli.main([
                    "collect", "--force", "--source", "bizinfo",
                    "--out", str(base / "programs.json"), "--queue-out", str(base / "queue.json"),
                    "--state", str(base / "state.json"),
                ])
        self.assertEqual(code, 0)
        self.assertEqual(len(db.rows), 1, "수집 한 번에 기록 한 줄")
        row = db.rows[0]
        self.assertEqual(row["source"], "bizinfo")
        self.assertEqual(row["fetched"], 1)
        self.assertTrue(row["ok"])
        self.assertIn("공개", row["message"])
        self.assertIn("T", row["started_at"], "ISO 시각으로 남긴다")

    def test_run_log_failure_does_not_break_the_run(self):
        class Broken:
            def log_run(self, row):
                raise RuntimeError("DB 없음")

        cli._log_run(Broken(), "bizinfo", fetched=1)  # 예외가 새지 않는다
        cli._log_run(None, "bizinfo", fetched=1)  # DB 가 없어도 조용히 넘어간다

