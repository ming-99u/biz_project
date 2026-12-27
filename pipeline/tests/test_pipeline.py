"""2차 가공 파이프라인 — 대기열 선별·가공 행·반영 payload."""

from __future__ import annotations

import datetime as dt
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import pipeline  # noqa: E402


def row(source_id: str, **overrides):
    base = {
        "id": f"bizinfo:{source_id}",
        "source": "bizinfo",
        "source_id": source_id,
        "name": f"공고 {source_id}",
        "url": f"https://www.bizinfo.go.kr/x?pblancId={source_id}",
        "category": "금융",
        "region": "전국",
        "provider": "중소벤처기업부",
        "target": "소상공인",
        "summary": "지원합니다.",
        "apply_start": "2026-12-01",
        "apply_end": "2099-12-31",  # 시험이 오늘 날짜에 따라 마감으로 바뀌지 않게 먼 날짜
        "status": "open",
        "views": 10,
        "hashtags": ["금융"],
        "attachments": [{"name": "공고문.hwp", "url": "https://example.test/a.hwp"}],
        "updated_at": None,
        "extra": {},
        "content_hash": "hash-" + source_id,
        "attachment_text": (
            "[공고문.hwp]\n2026년 소상공인 시설개선 자금 지원 공고\n\n"
            "지원내용\n○ 업체당 최대 5,000만원 (자부담 30%)\n○ 금리: 연 2.5% 고정\n\n"
            "신청자격\n○ 창업 3년 이상 소상공인\n○ 연매출 5억원 이하 사업자\n\n"
            "제출서류\n□ 사업자등록증명원\n□ 시설개선 견적서\n\n"
            "유의사항\n※ 예산 소진 시 조기 마감될 수 있습니다.\n※ 허위 서류 제출 시 지원금 환수 및 참여 제한됩니다.\n\n"
            "문의처\n○ 소상공인지원센터 02-000-0000 (평일 09:00~18:00)\n"
        ),
        "attachment_meta": [{"name": "공고문.hwp", "chars": 20}],
        "attachment_hash": "att-" + source_id,
    }
    base.update(overrides)
    return base


class QueueTest(unittest.TestCase):
    def test_skips_closed_and_refined(self):
        # 2026-12-27: quality 가 있는 해설만 bucket 0(반영 후보)이다 — quality 없는 스냅샷 트림 행은 빠진다
        refined_guide = {"headline": "요약", "attachment_hash": "att-A", "quality": {"ok": True}}
        rows = [
            row("A", views=30, guide=refined_guide),
            row("B", views=20),
            row("C", views=10, status="closed"),
            row("D", views=5, guide={"headline": "요약", "attachment_hash": "old", "quality": {"ok": True}}),
        ]
        picked = pipeline.export_pending(rows, limit=10)
        self.assertEqual([item["source_id"] for item in picked], ["B", "D"])

    def test_attachment_change_requeues(self):
        # quality 가 있는(검증 통과) 해설이라도 첨부 해시가 바뀌면 다시 가공한다
        rows = [row("A", guide={"headline": "요약", "attachment_hash": "att-OLD", "quality": {"ok": True}})]
        self.assertEqual(len(pipeline.export_pending(rows)), 1)

    def test_limit_and_order(self):
        rows = [row("A", views=1), row("B", views=99), row("C", views=50)]
        picked = pipeline.export_pending(rows, limit=2)
        self.assertEqual([item["source_id"] for item in picked], ["B", "C"])

    def test_include_refined(self):
        # 2026-12-27: already-refined 행은 quality 가 있어야(publishable) 후보에 남는다 —
        # quality 가 없는 스냅샷 트림 행(bucket 1)은 export_pending 에서 빠진다.
        rows = [row("A", guide={"headline": "요약", "attachment_hash": "att-A", "quality": {"ok": True}})]
        self.assertEqual(pipeline.export_pending(rows, only_missing=False), rows and pipeline.export_pending(rows, only_missing=False))
        self.assertEqual(len(pipeline.export_pending(rows, only_missing=False)), 1)
        self.assertEqual(pipeline.export_pending(rows, only_missing=True), [], "이미 가공된 행은 only_missing 에서 빠진다")


class RefineRowTest(unittest.TestCase):
    def test_adds_guide_and_columns(self):
        refined = pipeline.refine_items([row("A")])
        self.assertEqual(len(refined), 1)
        item = refined[0]
        self.assertEqual(item["limit_text"], "5,000만원")
        self.assertEqual(item["guide"]["attachment_hash"], "att-A")
        self.assertIn("attachment_summary", item)

    def test_payloads(self):
        item = pipeline.refine_items([row("A")])[0]
        upsert = pipeline.upsert_payload(item)
        self.assertEqual(upsert["attachment_hash"], "att-A")
        self.assertEqual(upsert["content_hash"], "hash-A")
        self.assertEqual(upsert["apply_start"], "2026-12-01")
        self.assertIsInstance(upsert["hashtags"], list)

        refined = pipeline.refined_payload(item)
        self.assertEqual(refined["id"], "bizinfo:A")
        self.assertEqual(refined["guide"]["attachment_hash"], "att-A")
        self.assertEqual(refined["content_hash"], "hash-A")

    def test_dry_run_counts(self):
        rows = pipeline.refine_items([row("A"), row("B")])
        counts = pipeline.apply_refined(rows, None, dry_run=True)
        self.assertEqual(counts["uploaded"], 2)
        self.assertEqual(counts["errors"], 0)


class ExpiryTest(unittest.TestCase):
    """마감일이 지난 공고는 다시 공개하지 않고, 대기열에서도 뺐다."""

    def test_apply_end_is_expired_only_after_the_day(self):
        self.assertFalse(pipeline.is_expired(row("A", apply_end="2026-12-02"), dt.date(2026, 12, 2)), "마감일 당일은 접수 중")
        self.assertTrue(pipeline.is_expired(row("A", apply_end="2026-12-01"), dt.date(2026, 12, 2)))
        self.assertFalse(pipeline.is_expired(row("A", apply_end=None), dt.date(2026, 12, 2)), "기간 없는 공고는 그냥 둔다")

    def test_expired_row_not_published_even_if_public_yesterday(self):
        rows = pipeline.refine_items([row("A", apply_end="2026-12-01")])
        public, pending = pipeline.split_for_publish(
            rows, previously_public=["bizinfo:A"], today=dt.date(2026, 12, 2)
        )
        self.assertEqual(public, [])
        self.assertEqual(len(pending), 1)

    def test_live_row_still_published(self):
        rows = pipeline.refine_items([row("A", apply_end="2026-12-20")])
        public, pending = pipeline.split_for_publish(rows, previously_public=["bizinfo:A"], today=dt.date(2026, 12, 2))
        self.assertEqual([item["source_id"] for item in public], ["A"])
        self.assertEqual(pending, [])

    def test_export_pending_skips_expired_even_if_status_open(self):
        rows = [row("A", apply_end="2026-12-01", status="open"), row("B", apply_end="2026-12-20")]
        picked = pipeline.export_pending(rows, limit=10, today=dt.date(2026, 12, 2))
        self.assertEqual([item["source_id"] for item in picked], ["B"])

    def test_expire_programs_uses_kst_today(self):
        class FakeDb:
            def __init__(self):
                self.today = None

            def expire_programs(self, today, *, dry_run=False):
                self.today = today
                return 3

        db = FakeDb()
        count = pipeline.expire_programs(db, now=dt.datetime(2026, 12, 2, 15, 30, tzinfo=dt.timezone.utc))
        self.assertEqual(count, 3)
        self.assertEqual(db.today, "2026-12-03", "UTC 15:30 은 KST 다음 날 00:30")


class FilterClosedTest(unittest.TestCase):
    """수집 직후 — 이미 마감된 공고는 첨부·limit 자리를 쓰지 않게 뺸다(2026-12-04)."""

    def _program(self, source_id: str, apply_end):
        from biz_data.models import NormalizedProgram

        return NormalizedProgram(
            source="bizinfo", source_id=source_id, name=f"공고 {source_id}", apply_end=apply_end
        )

    def test_only_open_notices_survive(self):
        today = dt.date(2026, 12, 4)
        programs = [
            self._program("closed", "2026-12-03"),
            self._program("today", "2026-12-04"),  # 마감일 당일은 접수 중
            self._program("open", "2026-12-20"),
            self._program("always", None),  # 기간 없는 공고는 그냥 둔다
            self._program("text", "2026년 하반기"),
        ]
        alive, closed = pipeline.filter_closed(programs, today=today)
        self.assertEqual(closed, 1)
        self.assertEqual([p.source_id for p in alive], ["today", "open", "always", "text"])

    def test_is_expired_end_ignores_bad_values(self):
        for value in (None, "", "  ", "상시모집"):
            self.assertFalse(pipeline.is_expired_end(value, today=dt.date(2026, 12, 4)), str(value))


class CarryOverTest(unittest.TestCase):
    """어제 상한을 넘어 미뤄진 공고가 오늘 수집의 대기열 갈아 끼우기에 사라지지 않게(2026-12-05)."""

    def refined(self, source_id: str, **overrides):
        return pipeline.refine_items([row(source_id, **overrides)])[0]

    def test_deferred_row_survives_tomorrow(self):
        deferred = self.refined("D", apply_start=None, apply_end=None, updated_at="2026-11-20")
        today_rows = [self.refined("N")]
        carried = pipeline.carry_over_pending(
            today_rows, [deferred], previously_public=["bizinfo:D"], today=dt.date(2026, 12, 5)
        )
        self.assertEqual([item["source_id"] for item in carried], ["D"])

    def test_skips_today_collected(self):
        collected = self.refined("A")
        carried = pipeline.carry_over_pending(
            [collected], [collected], previously_public=["bizinfo:A"], today=dt.date(2026, 12, 5)
        )
        self.assertEqual(carried, [])

    def test_skips_expired_and_unpublished(self):
        expired = self.refined("E", apply_end="2026-12-01")
        never_public = self.refined("U")
        carried = pipeline.carry_over_pending(
            [], [expired, never_public], previously_public=["bizinfo:E"], today=dt.date(2026, 12, 5)
        )
        self.assertEqual(carried, [])

    def test_skips_unpublishable_guide(self):
        thin = row("T", attachment_text="")
        carried = pipeline.carry_over_pending(
            [], [thin], previously_public=["bizinfo:T"], today=dt.date(2026, 12, 5)
        )
        self.assertEqual(carried, [])

    def test_skips_notice_past_sixty_days_without_period(self):
        old = self.refined("O", apply_start=None, apply_end=None, updated_at="2026-10-01")
        fresh = self.refined("F", apply_start=None, apply_end=None, updated_at="2026-12-01")
        carried = pipeline.carry_over_pending(
            [], [old, fresh], previously_public=["bizinfo:O", "bizinfo:F"], today=dt.date(2026, 12, 5)
        )
        self.assertEqual([item["source_id"] for item in carried], ["F"])

    def test_limit_keeps_earliest_deadline_first(self):
        rows = [
            self.refined("late", apply_end="2026-12-30"),
            self.refined("early", apply_end="2026-12-10"),
        ]
        carried = pipeline.carry_over_pending(
            [],
            rows,
            previously_public=["bizinfo:late", "bizinfo:early"],
            today=dt.date(2026, 12, 5),
            limit=1,
        )
        self.assertEqual([item["source_id"] for item in carried], ["early"])

    def test_stale_notice_is_held_from_new_publication(self):
        old = self.refined("O", apply_start=None, apply_end=None, updated_at="2026-09-15")
        public, pending = pipeline.split_for_publish([old], today=dt.date(2026, 12, 5))
        self.assertEqual(public, [])
        self.assertEqual(len(pending), 1)

    def test_stale_notice_already_public_stays(self):
        """이미 공개한 글은 갑자기 내리지 않는다 — 새 공개만 보류한다."""
        old = self.refined("O", apply_start=None, apply_end=None, updated_at="2026-09-15")
        public, pending = pipeline.split_for_publish(
            [old], previously_public=["bizinfo:O"], today=dt.date(2026, 12, 5)
        )
        self.assertEqual([item["source_id"] for item in public], ["O"])
        self.assertEqual(pending, [])

    def test_notice_date_reads_updated_at_and_registered_at(self):
        self.assertEqual(pipeline.notice_date({"updated_at": "2026-11-20 10:00:00"}), dt.date(2026, 11, 20))
        self.assertEqual(
            pipeline.notice_date({"updated_at": "", "extra": {"registered_at": "2026.10.02"}}), dt.date(2026, 10, 2)
        )
        self.assertIsNone(pipeline.notice_date({}))


class FakeDb:
    """하루 신규 상한을 세는 데 필요한 만큼만 흔내 낸 Supabase."""

    def __init__(self, existing: tuple[str, ...] = (), created_today: int = 0):
        self.existing = set(existing)
        self.created_today = created_today
        self.upserts: list[str] = []
        self.since: str | None = None

    def program_states(self, ids=None):
        return [{"id": item, "status": "open"} for item in ids or [] if item in self.existing]

    def count_created_since(self, since):
        self.since = since
        return self.created_today

    def upsert_program(self, payload):
        self.upserts.append(payload["id"])
        if payload["id"] in self.existing:
            return "updated"
        self.existing.add(payload["id"])
        self.created_today += 1
        return "inserted"

    def apply_refined(self, payload):
        return "applied"


class DailyCapTest(unittest.TestCase):
    """하루 새로 공개하는 공고 수 상한(기본 30) — 기존 글 갱신은 상한과 무관하다."""

    def setUp(self):
        patcher = mock.patch("biz_data.pipeline.reviews.sync_community_summary", return_value={})
        patcher.start()
        self.addCleanup(patcher.stop)

    def rows(self, count: int):
        return pipeline.refine_items([row(f"P{i}") for i in range(count)])

    def test_inserts_only_up_to_limit(self):
        db = FakeDb()
        counts = pipeline.apply_refined(self.rows(5), db, max_new=2)
        self.assertEqual(counts["inserted"], 2)
        self.assertEqual(counts["deferred"], 3)
        self.assertEqual(counts["uploaded"], 2)
        self.assertEqual(len(db.upserts), 2)

    def test_counts_what_was_already_published_today(self):
        db = FakeDb(created_today=29)
        counts = pipeline.apply_refined(self.rows(5), db, max_new=30)
        self.assertEqual(counts["inserted"], 1)
        self.assertEqual(counts["deferred"], 4)
        self.assertTrue(str(db.since).endswith("T15:00:00+00:00"), "KST 자정은 UTC 15:00")

    def test_existing_rows_still_updated_when_cap_is_spent(self):
        rows = pipeline.refine_items([row("OLD1"), row("OLD2"), row("NEW")])
        db = FakeDb(existing=("bizinfo:OLD1", "bizinfo:OLD2"), created_today=30)
        counts = pipeline.apply_refined(rows, db, max_new=30)
        self.assertEqual(counts["inserted"], 0)
        self.assertEqual(counts["deferred"], 1)
        self.assertEqual(counts["uploaded"], 2)
        self.assertEqual(db.upserts, ["bizinfo:OLD1", "bizinfo:OLD2"])

    def test_zero_disables_cap(self):
        db = FakeDb()
        counts = pipeline.apply_refined(self.rows(4), db, max_new=0)
        self.assertEqual(counts["inserted"], 4)
        self.assertEqual(counts["deferred"], 0)

    def test_dry_run_without_db_previews_cap(self):
        counts = pipeline.apply_refined(self.rows(5), None, dry_run=True, max_new=3)
        self.assertEqual(counts["inserted"], 3)
        self.assertEqual(counts["deferred"], 2)

    def test_day_start_is_kst_midnight_in_utc(self):
        start = pipeline.kst_day_start_utc(dt.datetime(2026, 12, 2, 1, 0, tzinfo=dt.timezone.utc))
        self.assertEqual(start, "2026-12-01T15:00:00+00:00")


class MergeTest(unittest.TestCase):
    def test_merges_by_id_and_keeps_snapshot_order(self):
        snapshot = [row("A"), row("B")]
        refined = pipeline.refine_items([row("B")])
        merged, changed = pipeline.merge_rows(snapshot, refined)
        self.assertEqual([item["source_id"] for item in merged], ["A", "B"])
        self.assertEqual(changed, 1)
        self.assertNotIn("guide", merged[0])
        self.assertEqual(merged[1]["guide"]["attachment_hash"], "att-B")
        self.assertEqual(merged[1]["limit_text"], "5,000만원")

    def test_unknown_ids_ignored(self):
        merged, changed = pipeline.merge_rows([row("A")], pipeline.refine_items([row("Z")]))
        self.assertEqual(changed, 0)
        self.assertEqual([item["source_id"] for item in merged], ["A"])

    def test_sync_state_makes_snapshot_follow_db(self):
        """2026-12-17 — DB 기준으로 짜는 스냅샷은 상태·신청 기간도 DB 값으로 맞춘다.

        DB 에서 마감된 글 5건(127583·128027·128172·128298·128346)이 스냅샷에서는 '접수중'으로 남아
        목록·API·RSS 가 서로 다른 상태를 보였다. 기본값(False)은 예전과 같이 해설만 합친다 —
        옛 대기열 행이 마감 글을 되살리지 않게.
        """
        snapshot = [row("A", status="open", apply_end="2026-12-31")]
        refined = [{"id": "bizinfo:A", "status": "closed", "apply_start": "2026-11-01", "apply_end": "2026-12-10"}]
        kept, changed = pipeline.merge_rows(snapshot, refined)
        self.assertEqual(changed, 0)
        self.assertEqual(kept[0]["status"], "open", "기본값은 상태를 건드리지 않는다")

        synced, changed = pipeline.merge_rows(snapshot, refined, sync_state=True)
        self.assertEqual(changed, 1)
        self.assertEqual(synced[0]["status"], "closed")
        self.assertEqual(synced[0]["apply_end"], "2026-12-10")
        self.assertEqual(synced[0]["apply_start"], "2026-11-01")

        # 빈 값으로는 지우지 않는다 — 스냅샷의 기간이 사라지면 화면에서 기간이 없어진다
        kept2, _ = pipeline.merge_rows(snapshot, [{"id": "bizinfo:A", "status": ""}], sync_state=True)
        self.assertEqual(kept2[0]["apply_end"], "2026-12-31")

    def test_sync_state_restores_hashtags_from_db(self):
        """2026-12-20 — 스냅샷 트림에서 마감 글의 hashtags 가 빠진 뒤 재생성해도 복원되지 않아
        목록·통계(331/135)가 운영자 화면(328/132)과 3건 어긋났다. DB(hashtags)를 기준으로 맞춘다.
        """
        bare = {key: value for key, value in row("A", status="closed").items() if key != "hashtags"}
        refined = [{"id": "bizinfo:A", "status": "closed", "hashtags": ["유기농업자재", "농가"]}]

        kept, changed = pipeline.merge_rows([bare], refined)
        self.assertEqual(changed, 0)
        self.assertNotIn("hashtags", kept[0], "기본값은 해시태그를 건드리지 않는다")

        synced, changed = pipeline.merge_rows([bare], refined, sync_state=True)
        self.assertEqual(changed, 1)
        self.assertEqual(synced[0]["hashtags"], ["유기농업자재", "농가"])
        self.assertNotIn("hashtags", bare, "입력 행을 바꾸지 않는다")

        # 빈 해시태그로는 지우지 않는다 — DB 값이 비어 있으면 스냅샷의 해시태그를 그대로 둔다
        emptied, _ = pipeline.merge_rows(
            [row("A", hashtags=["기존"])], [{"id": "bizinfo:A", "hashtags": []}], sync_state=True
        )
        self.assertEqual(emptied[0]["hashtags"], ["기존"])
        missing, _ = pipeline.merge_rows(
            [row("A", hashtags=["기존"])], [{"id": "bizinfo:A", "hashtags": None}], sync_state=True
        )
        self.assertEqual(missing[0]["hashtags"], ["기존"])

    def test_idempotent_merge(self):
        snapshot = [row("A")]
        refined = pipeline.refine_items(snapshot)
        once, _ = pipeline.merge_rows(snapshot, refined)
        twice, changed = pipeline.merge_rows(once, refined)
        self.assertEqual(changed, 0)
        self.assertEqual(once, twice)


class FileTest(unittest.TestCase):
    def test_queue_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "pending.json"
            pipeline.write_rows(path, [row("A")], queue=True)
            loaded = pipeline.load_rows(path)
            self.assertEqual(len(loaded), 1)
            self.assertEqual(loaded[0]["source_id"], "A")

    def test_flat_snapshot_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "programs.json"
            pipeline.write_rows(path, [row("A")])
            self.assertEqual(pipeline.load_rows(path)[0]["id"], "bizinfo:A")

    def test_row_to_program_keeps_attachment_text(self):
        program = pipeline.row_to_program(row("A"))
        self.assertIn("업체당 최대 5,000만원", program.attachment_text)
        self.assertEqual(program.attachment_meta[0]["name"], "공고문.hwp")
        self.assertTrue(program.attachment_hash().startswith(""))


if __name__ == "__main__":
    unittest.main()


class TrimmedPublishTest(unittest.TestCase):
    """목록 상한을 넘긴 해설은 반영 단계에서 잘라서 공개한다(2026-12-06)."""

    def test_over_cap_lists_are_trimmed_not_rejected(self):
        item = pipeline.refine_items([row("TRIM")])[0]
        guide = item["guide"]
        guide["documents"] = [f"제출서류 {i}" for i in range(13)]
        guide["exclusions"] = [f"제외 조건 {i}" for i in range(11)]
        base = {key: value for key, value in guide.items() if key != "quality"}
        guide["quality"] = pipeline.quality.check(base, attachment_chars=guide.get("attachment_chars"))
        self.assertFalse(guide["quality"]["ok"])
        counts = pipeline.apply_refined([item], None, dry_run=True)
        self.assertEqual(counts["rejected"], 0)
        self.assertEqual(counts["uploaded"], 1)
        self.assertEqual(len(item["guide"]["documents"]), 12)
        self.assertEqual(len(item["guide"]["exclusions"]), 8)

    def test_refined_payload_carries_attachment_period(self):
        item = {
            "id": "bizinfo:PBLN_PERIOD",
            "content_hash": "h",
            "attachment_hash": "a",
            "apply_start": "2026-10-21",
            "apply_end": "",
            "status": "always",
            "guide": {},
        }
        payload = pipeline.refined_payload(item)
        self.assertEqual(payload["apply_start"], "2026-10-21")
        self.assertEqual(payload["apply_end"], "")
        self.assertEqual(payload["status"], "always")
