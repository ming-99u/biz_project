"""AI 2차 가공 — 새 글은 AI 가 쓴 뒤에만 공개되고, 피클 경로와 MCP 경로가 같은 함수를 탄다."""

from __future__ import annotations

import contextlib
import datetime as dt
import inspect
import io
import json
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import ai_refine, attachments, cli, pipeline, source  # noqa: E402
from biz_data.models import NormalizedProgram  # noqa: E402

TODAY = dt.date(2026, 12, 7)
SRC = pathlib.Path(__file__).resolve().parents[1] / "src" / "biz_data"

NOTICE = """[공고문.hwp]
2026년 소상공인 시설개선 자금 지원 사업을 아래와 같이 공고합니다.
지원내용은 업체당 최대 5,000만원이며 자부담 비율은 30%입니다.
금리는 연 2.5% 고정이고 대출 기간은 5년 이내입니다.
제출서류는 사업자등록증명원과 시설개선 견적서입니다.
예산이 소진되면 조기에 마감될 수 있으니 서둘러 신청하시기 바랍니다.
신청은 소상공인지원센터 누리집에서 온라인으로 접수하며 문의는 평일 근무 시간에 받습니다.
"""


def _row(program_id: str = "bizinfo:1", *, status: str = "pending", guide: dict | None = None) -> dict:
    return {
        "id": program_id,
        "source": "bizinfo",
        "source_id": program_id.split(":")[-1],
        "status": status,
        "name": "2026년 소상공인 시설개선 자금 지원 공고",
        "summary": "소상공인 시설 교체 비용을 낮은 금리로 지원합니다.",
        "apply_start": None,
        "apply_end": None,
        "content_hash": "h1",
        "attachment_hash": "a1",
        "attachment_text": NOTICE,
        "guide": guide
        if guide is not None
        else {
            "headline": "소상공인 시설개선 자금 지원 공고 규칙 초안",
            "limit_text": "5,000만원",
            "rate_text": "연 2.5% 고정",
            "documents": ["사업자등록증명원", "시설개선 견적서"],
            "forms": [{"name": "신청서.hwp", "url": "https://example.go.kr/a.hwp"}],
            "missing": ["지원대상", "제외조건", "유의사항"],
            "apply_status": "always",
            "quality": {"ok": True, "attachment_chars": 800},
        },
    }


def _item(program_id: str = "bizinfo:1", **guide) -> dict:
    written = {
        "headline": "소상공인 시설개선 자금, 업체당 최대 5천만원까지 빌려줘요",
        "limit_text": "업체당 최대 5천만원",
        "targets": ["시설을 바꾸려는 소상공인"],
    }
    written.update(guide)
    # 원문(NOTICE) 조각을 끝까지 읽었다는 확인표 — 대기열이 준 값을 그대로 돌려준다
    receipts = [part["receipt"] for part in source.parts(program_id, NOTICE)]
    return {"id": program_id, "content_hash": "h1", "receipts": receipts, "guide": written}


def _table_item(limit_text: str, notice: str, program_id: str = "bizinfo:1") -> dict:
    """표 공고문을 읽은 AI 결과 — 표에서 옮긴 금액을 한도로 쓸 수 있는지 본다."""
    return {
        "id": program_id,
        "content_hash": "h1",
        "receipts": [part["receipt"] for part in source.parts(program_id, notice)],
        "guide": {
            "headline": "단체관광객을 데려온 여행사에 1인당 인센티브를 줘요",
            "limit_text": limit_text,
            "targets": ["관광진흥법에 따라 등록한 여행업체"],
            "documents": ["여행계획서", "지급신청서"],
        },
    }


def _full(program_id: str, text: str, **extra) -> dict:
    """biz_program_sources 한 행 — 새 방식으로 읽은 전문."""
    return {
        "program_id": program_id,
        "text": text,
        "meta": [{"name": "공고문.hwp", "chars": len(text), "full": True, "ok": bool(text)}],
        "attachment_hash": f"full-{len(text)}" if text else "",
        **extra,
    }


ATTACHED = [{"name": "공고문.hwp", "url": "https://example.test/a.hwp"}]

# 표 공고문(126818 산청 단체관광) — 셀에 단위가 없고 머리줄 `지원금액(1인당/원)` 이 단위를 밝힌다
TABLE_NOTICE = """[공고문.hwp]
2026년 하반기 단체관광객 유치 인센티브 지원 공고
산청군에서는 단체관광객을 유치한 여행업체에 인센티브를 지급합니다. 여행 3일 전까지 계획서를 내고 여행이 끝난 뒤 30일 안에
지급 신청해야 합니다. 예산을 초과하는 신청은 청구 순서대로 지원합니다.
□ 지원내용
구분 | 지원기준 | 구분 | 지원금액(1인당/원) | 지원조건(모두충족)
당일 | 1박 | 2박 | 당일 | 1박 | 2박
일반 관광 | 내국인 | 15명이상 | 관외 여행사 | 5,000 | 10,000 | 20,000 | 지정관광지 2개소
관내 여행사 | 10,000 | 15,000 | 25,000
관광버스 임차료 지원 | 150,000 | 200,000 | 250,000 | 1일 1회 지원
□ 산청 일정표(보기) | 시간 | 내용 | 비고
07:00 | 10:00 | 180
□ 신청방법: 우편·이메일 접수(사전 여행계획서는 이메일)
"""

# 총사업비와 개인 지원 한도가 같이 적힌 공고문
TOTAL_NOTICE = """[공고문.hwp]
2027년 청년창업농 맞춤형 지원사업 신청 공고
청년농업인들의 농산업분야 창농 아이디어를 지원하는 사업을 아래와 같이 공고합니다. 신청은 주민등록주소지 관할 읍면사무소로
방문해 접수하며, 서류 검토 뒤 지원 여부를 결정합니다. 문의는 산청군 농축산과로 하면 됩니다.
❍ 사업기간: 2027. 1. ~ 2027. 12.
❍ 총사업비: 6억원
❍ 지원한도: 개소당 2억원 이내(50% 지원)
❍ 지원대상: 18세 이상 ~ 50세 미만 청년농업인 및 농업법인
"""

# 한도로 적힌 금액이 다른 줄에서 '총사업비' 곁에도 나오는 공고문 — 128340 유형 (2026-12-15)
SAME_AMOUNT_NOTICE = """[공고문.hwp]
2027년 석탄산업전환지역 창업활성화 지원사업 모집 공고
❍ 사업기간: 2026. 12. 10. ~ 2027. 1. 8.
❍ 총사업비: 5,000만원(부가세 포함)
❍ 지원내용: 주민창업, 지역재생창업, 정태영삼 맛캐다 분야 별 지원
  - (주민창업) 연 50,000천 원 한도 지원
  - (지역재생창업) 신규기업 : 공간조성비 50,000천 원, 사업화자금 50,000천 원
❍ 지원대상: 석탄산업전환지역에 주민등록을 둔 자
"""

# 예시 표에 적힌 금액 — '(예시) 5,500만원(공급가액 5,000만원+부가세)' (2026-12-15)
EXAMPLE_TABLE_NOTICE = """[공고문.hwp]
2027년 소상공인 매장환경개선 지원사업 공고
❍ 사업기간: 2027. 1. 1. ~ 2027. 12. 31.
❍ 지원내용: 매장 환경을 바꾸는 소상공인에게 시설비를 융자로 빌려 줍니다.
  - 융자 조건은 연 2% 고정, 2년 가치(1년 거치)입니다.
구분 | 내용
지원 한도 | 5,500만원
총사업비(예시) | (예시) 5,500만원(공급가액 5,000만원+부가세)
❍ 지원대상: 서울특별시에서 1년 이상 사업장을 운영 중인 소상공인
❍ 신청방법: 시금고(우리은행) 지점에 방문해 신청서와 사업계획서를 제출합니다. 자세한 절차는 공고문을 확인하세요.
❍ 문의처: 서울특별시 소상공인지원과 02-000-0000
"""


class FakeDb:
    def __init__(self, rows: list[dict], sources: list[dict] | None = None):
        self.rows = {row["id"]: row for row in rows}
        self.sources = {row["program_id"]: row for row in sources or []}
        self.applied: list[dict] = []
        self.upserts: list[dict] = []
        self.source_reads: list[list[str]] = []

    def program_states(self, ids=None):
        return [
            {
                "id": row["id"],
                "status": row["status"],
                "views": row.get("views", 0),
                "apply_end": row.get("apply_end"),
                "content_hash": row.get("content_hash"),
                "attachment_hash": row.get("attachment_hash"),
                "deleted_at": row.get("deleted_at"),
                "refined_by": (row.get("guide") or {}).get("refined_by"),
                "ai_content_hash": (row.get("guide") or {}).get("content_hash"),
                "ai_attachment_hash": (row.get("guide") or {}).get("attachment_hash"),
                "ai_source_hash": (row.get("guide") or {}).get("source_hash"),
                "attachment": ((row.get("attachments") or [{}])[0]).get("name"),
            }
            for row in self.rows.values()
            if ids is None or row["id"] in ids
        ]

    def programs_by_ids(self, ids):
        return [dict(self.rows[i]) for i in ids if i in self.rows]

    def source_states(self):
        return [{key: row[key] for key in ("program_id", "attachment_hash", "meta")} for row in self.sources.values()]

    def sources_by_ids(self, ids):
        self.source_reads.append(list(ids))
        return [dict(self.sources[i]) for i in ids if i in self.sources]

    def upsert_source(self, row):
        self.sources[row["program_id"]] = dict(row)

    def public_programs(self):
        """화면에 나가는 글 — pending·skipped·지운 글(deleted_at)은 빼고, 실제 DB 처럼 모든 칸을 실어 준다."""
        return [
            dict(row)
            for row in self.rows.values()
            if row["status"] not in ("pending", "skipped") and not row.get("deleted_at")
        ]

    def refine_rules(self):
        return {"version": 7, "body": "사장님 말로 쓴다"}

    def count_created_since(self, since):
        return 0

    def expire_programs(self, today, *, dry_run=False):
        return 0

    def upsert_program(self, payload):
        self.upserts.append(payload)
        new = payload["id"] not in self.rows
        row = self.rows.setdefault(payload["id"], {"id": payload["id"], "status": payload.get("status") or "unknown"})
        if payload.get("status"):
            row["status"] = payload["status"]
        row["content_hash"] = payload.get("content_hash") or row.get("content_hash")
        return "inserted" if new else "updated"

    def apply_refined(self, payload):
        # biz_apply_refined(005) 그대로 — status 가 비어 있지 않으면 그 값으로 바꾼다
        row = self.rows.get(payload["id"])
        if row is None:
            return "missing"
        if payload.get("content_hash") != row.get("content_hash"):
            return "stale"
        row["guide"] = payload["guide"]
        if payload.get("status"):
            row["status"] = payload["status"]
        self.applied.append(payload)
        return "applied"

    def patch_program(self, program_id, fields, *, content_hash):
        row = self.rows.get(program_id)
        if row is None or row.get("content_hash") != content_hash:
            return False
        row.update(fields)
        return True


class QueueTest(unittest.TestCase):
    def test_order_is_new_then_changed_then_upgrade(self):
        ai = {"refined_by": "ai", "content_hash": "h1", "attachment_hash": "a1"}
        db = FakeDb([
            _row("s:upgrade", status="open"),
            _row("s:done", status="open", guide=ai),
            _row("s:changed", status="always", guide={**ai, "content_hash": "old"}),
            _row("s:new"),
            {**_row("s:expired"), "apply_end": "2026-12-01"},
            _row("s:closed", status="closed"),
            _row("s:skipped", status="skipped"),
        ])
        payload = ai_refine.queue(db, limit=10, today=TODAY)
        self.assertEqual([(i["id"], i["reason"]) for i in payload["items"]],
                         [("s:new", "new"), ("s:changed", "changed"), ("s:upgrade", "upgrade")])
        self.assertEqual(payload["rules"], {"version": "7", "text": "사장님 말로 쓴다"})
        self.assertIn("content_hash", payload["spec"])
        self.assertNotIn("quality", payload["items"][0]["draft"])


class ApplyTest(unittest.TestCase):
    def test_new_row_is_published_only_after_ai_guide_passes(self):
        db = FakeDb([_row()])
        with mock.patch("biz_data.ai_refine.indexnow.submit", return_value={"urls": 1}) as submit:
            report = ai_refine.apply(db, {"items": [_item()]})
        self.assertEqual(report["published"], ["bizinfo:1"])
        submit.assert_called_once_with(["bizinfo:1"])
        row = db.rows["bizinfo:1"]
        # 공개 = pending 이 공고 상태로 바뀌는 것 (공고문이 '자금 소진 시까지'면 always)
        self.assertEqual(row["status"], "always")
        self.assertEqual(db.applied[0]["status"], "", "해설을 쓸 때는 status 를 보내지 않는다 — 조건부 쓰기로만 공개")
        self.assertEqual(row["guide"]["refined_by"], "ai")
        self.assertEqual(row["guide"]["content_hash"], "h1")
        self.assertEqual(row["guide"]["attachment_hash"], "a1")
        # AI 가 안 쓴 칸(금리·서식 링크)은 초안 값이 남고, 빠진 항목은 기계가 다시 센다
        self.assertEqual(row["guide"]["rate_text"], "연 2.5% 고정")
        self.assertEqual(row["guide"]["forms"][0]["name"], "신청서.hwp")
        self.assertEqual(row["guide"]["missing"], ["제외조건", "유의사항"])

    def test_publish_status_follows_the_notice_period(self):
        row = {"apply_start": "2026-12-01", "apply_end": "2026-12-20", "guide": {}}
        self.assertEqual(pipeline.publish_status(row, today=TODAY), "open")
        self.assertEqual(pipeline.publish_status({**row, "apply_end": "2026-12-10"}, today=TODAY), "soon")
        self.assertEqual(pipeline.publish_status({"guide": {}}, today=TODAY), "unknown")

    def test_failed_check_is_rejected_and_stays_hidden(self):
        db = FakeDb([_row()])
        report = ai_refine.apply(db, {"items": [_item(headline="<b>굵게</b> 표시한 한 줄 요약")]})
        self.assertEqual(report["counts"]["rejected"], 1)
        self.assertEqual(db.rows["bizinfo:1"]["status"], "pending")
        self.assertEqual(db.applied, [])

    def test_number_not_in_source_is_rejected(self):
        # 숫자는 근거와 함께 — 받은 글·초안에 없는 금액·금리는 받지 않는다. 표기만 다른 같은 값은 통과.
        db = FakeDb([_row()])
        report = ai_refine.apply(db, {"items": [_item(limit_text="업체당 최대 1억원", rate_text="연 1.9% 고정")]})
        problem = report["rejected"][0]["problems"][0]
        self.assertIn("1억원", problem)
        self.assertIn("1.9%", problem)
        self.assertEqual(db.rows["bizinfo:1"]["status"], "pending")
        self.assertEqual(set(ai_refine.figures("5,000만원 · 5천만원 · 연 2.5 %")), {"50000000원", "2.5%"})

    def test_table_cell_number_is_read_with_the_header_unit(self):
        # 공고문 표는 `관외 여행사 | 5,000 | 10,000` 처럼 단위 없이 숫자만 온다 — 머리줄의 `(1인당/원)` 을 따른다(2026-12-12)
        found = ai_refine.table_figures(TABLE_NOTICE)
        self.assertEqual((found["5000원"], found["20000원"], found["200000원"]), ("5,000", "20,000", "200,000"))
        self.assertNotIn("180원", found, "숫자 없는 새 머리줄 뒤(일정표)의 시간·개수는 금액이 아니다")
        # 단위가 만원이면 만원으로 읽는다
        self.assertEqual(
            ai_refine.table_figures("(단위: 만원)\n구분 | 지원금액 | 비고\nA | 5,000 | 10,000"),
            {"50000000원": "5,000", "100000000원": "10,000"},
        )
        # 단위를 모르는 표는 읽지 않는다 — 지어낸 값을 통과시키지 않게
        self.assertEqual(ai_refine.table_figures("구분 | 값 | 비고\nA | 5,000 | 10,000"), {})
        # 숫자 없는 머리줄(다른 표) 뒤로는 앞 표의 단위를 물려받지 않는다
        self.assertEqual(ai_refine.table_figures(TABLE_NOTICE + "시간 | 내용 | 비고\n07:00 | 10:00 | 180").get("180원"), None)

    def test_table_cell_number_is_accepted_in_the_guide(self):
        db = FakeDb([{**_row(), "attachment_text": TABLE_NOTICE, "guide": {}}])
        item = _table_item("1인당 5,000원", TABLE_NOTICE)
        report = ai_refine.apply(db, {"items": [item]})
        self.assertEqual(report["rejected"], [], "표 셀 숫자를 옮긴 금액은 근거가 있다 — 반려되면 안 된다")
        self.assertEqual(db.rows["bizinfo:1"]["guide"]["limit_text"], "1인당 5,000원")

    def test_table_cell_number_is_still_checked(self):
        # 표에 없는 숫자(7,000)는 지금도 반려한다
        db = FakeDb([{**_row(), "attachment_text": TABLE_NOTICE, "guide": {}}])
        report = ai_refine.apply(db, {"items": [_table_item("1인당 7,000원", TABLE_NOTICE)]})
        self.assertIn("7,000원", report["rejected"][0]["problems"][0])

    def test_total_budget_is_not_accepted_as_the_support_limit(self):
        # 총사업비·전체 사업 규모는 '내가 받는 돈'이 아니다 — 한도 칸에 쓰면 반려(2026-12-12)
        db = FakeDb([{**_row(), "attachment_text": TOTAL_NOTICE, "guide": {}}])
        report = ai_refine.apply(db, {"items": [_table_item("6억원", TOTAL_NOTICE)]})
        problem = report["rejected"][0]["problems"][0]
        self.assertIn("6억원", problem)
        self.assertIn("총사업비", problem)
        # 공고문이 밝힌 지원 한도(개소당 2억원)는 그대로 통과한다
        db = FakeDb([{**_row(), "attachment_text": TOTAL_NOTICE, "guide": {}}])
        report = ai_refine.apply(db, {"items": [_table_item("개소당 2억원 이내", TOTAL_NOTICE)]})
        self.assertEqual(report["rejected"], [])

    def test_limit_labeled_amount_is_accepted_even_if_the_same_number_is_a_budget(self):
        """같은 금액이 '총사업비' 곁에 한 번 나와도, 다른 곳에서 '한도'로 적혔으면 정상 한도다 (2026-12-15).

        라이브 128340: 「(주민창업) 연 50,000천 원 한도 지원」이 총사업비 가드에 걸렸다.
        """
        db = FakeDb([{**_row(), "attachment_text": SAME_AMOUNT_NOTICE, "guide": {}}])
        report = ai_refine.apply(db, {"items": [_table_item("주민창업 연 5,000만원", SAME_AMOUNT_NOTICE)]})
        self.assertEqual(report["rejected"], [], "한도로 적힌 금액은 총사업비와 같은 값이어도 받는다")
        self.assertEqual(db.rows["bizinfo:1"]["guide"]["limit_text"], "주민창업 연 5,000만원")

    def test_example_table_amount_is_not_read_as_a_budget(self):
        """'(예시) 5,500만원(공급가액 5.000만원+부가세)' 는 계산 예시다 — 정상 한도를 막지 않는다 (2026-12-15)."""
        db = FakeDb([{**_row(), "attachment_text": EXAMPLE_TABLE_NOTICE, "guide": {}}])
        report = ai_refine.apply(db, {"items": [_table_item("5,500만원", EXAMPLE_TABLE_NOTICE)]})
        self.assertEqual(report["rejected"], [], "예시 표의 숫자는 전체 규모가 아니다")

    def test_cleared_number_is_marked_missing(self):
        db = FakeDb([_row()])
        ai_refine.apply(db, {"items": [_item(limit_text="", headline="소상공인 시설개선 자금을 낮은 금리로 빌려줘요")]})
        self.assertIn("지원한도", db.rows["bizinfo:1"]["guide"]["missing"])

    def test_unknown_or_misshapen_guide_key_is_rejected(self):
        report = ai_refine.apply(FakeDb([_row()]), {"items": [_item(forms=[])]})
        self.assertIn("forms", report["rejected"][0]["problems"][0])
        report = ai_refine.apply(FakeDb([_row()]), {"items": [_item(targets="소상공인")]})
        self.assertIn("targets", report["rejected"][0]["problems"][0])

    def test_changed_source_is_stale_not_overwritten(self):
        db = FakeDb([{**_row(), "content_hash": "h2"}])
        report = ai_refine.apply(db, {"items": [_item()]})
        self.assertEqual(report["stale"], ["bizinfo:1"])
        self.assertEqual(db.rows["bizinfo:1"]["status"], "pending")

    def test_public_row_keeps_its_status_when_rewritten(self):
        db = FakeDb([_row(status="soon")])
        report = ai_refine.apply(db, {"items": [_item()]})
        self.assertEqual((report["applied"], report["published"]), (["bizinfo:1"], []))
        self.assertEqual(db.rows["bizinfo:1"]["status"], "soon")

    def test_skip_hides_pending_row_but_not_published(self):
        db = FakeDb([_row("s:new"), _row("s:live", status="open")])
        report = ai_refine.apply(db, {"skipped": [
            {"id": "s:new", "content_hash": "h1", "reason": "소상공인 대상 아님"},
            {"id": "s:live", "content_hash": "h1"},
        ]})
        self.assertEqual(db.rows["s:new"]["status"], "skipped")
        self.assertEqual(db.rows["s:live"]["status"], "open")
        self.assertEqual(report["counts"]["rejected"], 1)

    def test_dry_run_writes_nothing(self):
        db = FakeDb([_row()])
        report = ai_refine.apply(db, {"items": [_item()]}, dry_run=True)
        self.assertEqual(report["applied"], ["bizinfo:1"])
        self.assertEqual(db.rows["bizinfo:1"]["status"], "pending")


class RulePathTest(unittest.TestCase):
    """규칙 경로(collect·apply-refined)는 글을 공개로 올리지 못하고, AI 가 쓴 해설을 덮어쓰지 못한다."""

    def setUp(self):
        patcher = mock.patch("biz_data.pipeline.reviews.sync_community_summary", return_value={})
        patcher.start()
        self.addCleanup(patcher.stop)

    def _rule_row(self, program_id: str) -> dict:
        return {**_row(program_id), "status": "open"}

    def test_new_row_goes_in_as_pending(self):
        db = FakeDb([])
        changed: list[str] = []
        pipeline.apply_refined([self._rule_row("s:1")], db, changed=changed)
        self.assertEqual(db.upserts[0]["status"], "pending")
        self.assertEqual(db.rows["s:1"]["status"], "pending", "해설 반영(biz_apply_refined)도 status 를 바꾸지 못한다")
        self.assertEqual(changed, [], "공개 전 주소는 검색 엔진에 알리지 않는다")

    def test_pending_row_is_not_promoted_by_rules(self):
        db = FakeDb([_row("s:1")])
        pipeline.apply_refined([self._rule_row("s:1")], db)
        self.assertNotIn("status", db.upserts[0])
        self.assertEqual(db.applied[0]["status"], "")
        self.assertEqual(db.rows["s:1"]["status"], "pending")

    def test_public_row_is_updated_and_announced_as_before(self):
        db = FakeDb([_row("s:1", status="unknown")])
        changed: list[str] = []
        pipeline.apply_refined([self._rule_row("s:1")], db, changed=changed)
        self.assertEqual(db.rows["s:1"]["status"], "open")
        self.assertEqual(changed, ["s:1"])

    def test_ai_guide_is_not_overwritten(self):
        ai_guide = {"headline": "AI 가 쓴 해설", "refined_by": "ai", "content_hash": "h1", "attachment_hash": "a1"}
        db = FakeDb([_row("s:1", status="open", guide=ai_guide)])
        counts = pipeline.apply_refined([self._rule_row("s:1")], db)
        self.assertEqual(counts["kept_ai"], 1)
        self.assertEqual(db.applied, [])
        self.assertEqual(db.rows["s:1"]["guide"]["headline"], "AI 가 쓴 해설")

    def test_skipped_row_returns_to_pending_when_source_changes(self):
        self.assertIsNone(pipeline.upsert_status({"status": "open", "content_hash": "h1"},
                                                 {"status": "skipped", "content_hash": "h1"}))
        self.assertEqual(pipeline.upsert_status({"status": "open", "content_hash": "h2"},
                                                {"status": "skipped", "content_hash": "h1"}), "pending")

    def test_new_row_never_enters_public_snapshot_by_rules(self):
        public, pending = pipeline.split_for_publish(
            [self._rule_row("s:new"), self._rule_row("s:old")], previously_public=["s:old"], today=TODAY
        )
        self.assertEqual([row["id"] for row in public], ["s:old"])
        self.assertEqual([row["id"] for row in pending], ["s:new"])

    def test_cli_announces_only_rows_that_are_public(self):
        # 새 글은 pending 으로 들어간다 — 공개 전 주소를 IndexNow 로 알리면 안 된다
        for status, expected in (("pending", []), ("open", ["s:1"])):
            db = FakeDb([_row("s:1", status=status)])
            with tempfile.TemporaryDirectory() as tmp:
                path = pathlib.Path(tmp) / "refined.json"
                path.write_text(json.dumps([self._rule_row("s:1")], ensure_ascii=False), encoding="utf-8")
                with (
                    mock.patch("biz_data.cli.Supabase.from_env", return_value=db),
                    mock.patch("biz_data.cli.indexnow.submit", return_value={"urls": 0, "status": None, "skipped": "테스트", "error": None}) as submit,
                    contextlib.redirect_stdout(io.StringIO()),
                ):
                    cli.main(["apply-refined", "--in", str(path), "--no-rules"])
            self.assertEqual(list(submit.call_args.args[0]), expected)


class SnapshotTest(unittest.TestCase):
    """공개 스냅샷(web/data/programs.json)에도 같은 문이 걸린다 — 화면이 DB 대신 이 파일을 읽을 때가 있다."""

    def test_snapshot_follows_db(self):
        ai_guide = {"headline": "AI 가 쓴 해설", "refined_by": "ai", "content_hash": "h1", "attachment_hash": "a1"}
        db = FakeDb([
            _row("s:rule", status="open"),
            _row("s:hidden"),
            {**_row("s:ai", status="open", guide=ai_guide), "limit_text": "AI 한도"},
            _row("s:new-ai", status="always", guide=ai_guide),
            _row("s:new-pending"),
            {**_row("s:ai-expired", status="open", guide=ai_guide), "apply_end": "2026-12-01"},
        ])
        public = [{"id": "s:rule"}, {"id": "s:hidden"}, {"id": "s:ai", "guide": {"headline": "규칙 해설"}}, {"id": "s:not-in-db"}]
        queue = [
            {"id": "s:ai"},
            {"id": "s:new-ai", "name": "새 공고"},
            {"id": "s:new-pending"},
            {"id": "s:ai-expired", "apply_end": "2026-12-01"},
        ]
        rows, counts = ai_refine.snapshot(db, public, queue, today=TODAY)
        # DB 에서 공개 중인 글은 마감(closed)도 스냅샷에 남는다 — 화면이 DB 대신 이 파일을 읽어도
        # 마감 공고 상세가 404 가 되지 않게(2026-12-09)
        # 2026-12-16: DB 에 없는 글(s:not-in-db)은 스냅샷에서 뺀다 — 고아 상세를 만들지 않게
        self.assertEqual([row["id"] for row in rows], ["s:rule", "s:ai", "s:new-ai", "s:ai-expired"])
        self.assertEqual(counts, {"removed": 2, "pruned": 1, "added": 2, "updated": 0})
        by_id = {row["id"]: row for row in rows}
        self.assertEqual(by_id["s:ai"]["guide"]["headline"], "AI 가 쓴 해설")
        self.assertEqual(by_id["s:ai"]["limit_text"], "AI 한도")
        self.assertEqual(by_id["s:new-ai"]["guide"]["refined_by"], "ai")
        # 공개된 글은 DB 행이 기준이다 — 수집분(대기열) 이름이 아니라 DB 에 저장된 이름이 나간다(2026-12-09)
        self.assertEqual(by_id["s:new-ai"]["name"], "2026년 소상공인 시설개선 자금 지원 공고")

    def test_snapshot_holds_every_public_row_in_db(self):
        """2026-12-09: 지난 파일에 없던 공개 글도 스냅샷에 들어와야 한다(공개 198건 vs 파일 32건)."""
        ai_guide = {"headline": "AI 가 쓴 해설", "refined_by": "ai", "content_hash": "h1", "attachment_hash": "a1"}
        db = FakeDb([
            {**_row("s:old-in-file", status="open"), "name": "지난 파일에 있던 글"},
            {**_row("s:only-in-db", status="open"), "name": "DB 에만 있던 글"},
            {**_row("s:ai-only-in-db", status="always", guide=ai_guide), "name": "AI 공개 글"},
            _row("s:pending", status="pending"),
        ])
        rows, counts = ai_refine.snapshot(db, [{"id": "s:old-in-file"}, {"id": "s:gone"}], [], today=TODAY)
        # DB 에 없는 옛 글(s:gone)은 이제 뺀다(2026-12-16) — DB 에만 있던 공개 글은 뒤에 붙인다
        self.assertEqual(
            [row["id"] for row in rows], ["s:old-in-file", "s:only-in-db", "s:ai-only-in-db"]
        )
        by_id = {row["id"]: row for row in rows}
        self.assertEqual(by_id["s:only-in-db"]["name"], "DB 에만 있던 글")
        self.assertEqual(counts["added"], 2)
        self.assertEqual(counts["pruned"], 1)
        self.assertNotIn("s:pending", by_id, "AI 가 쓰지 않은 글은 공개 스냅샷에 들어가지 않는다")

    def test_snapshot_prunes_deleted_rows(self):
        """DB 에서 지운 글(soft delete)은 스냅샷에도 남지 않는다 — 열리지만 어디서도 링크되지 않는 상세를 막는다."""
        db = FakeDb([
            {**_row("s:live", status="open"), "name": "공개 글"},
            {**_row("s:deleted", status="open"), "name": "지운 글", "deleted_at": "2026-12-15T00:00:00+00:00"},
        ])
        rows, _counts = ai_refine.snapshot(db, [{"id": "s:live"}, {"id": "s:deleted"}], [], today=TODAY)
        self.assertEqual([row["id"] for row in rows], ["s:live"])

    def test_snapshot_restores_missing_hashtags_from_db_and_trim_keeps_them(self):
        """2026-12-20 — 이전 트림에서 마감 글 162건의 hashtags 가 빠졌고, 재생성해도 복원되지 않았다.

        DB 에는 마감 162건 모두 hashtags 가 있는데 merge_rows 가 상태·기간만 복사해, 목록의 소상공인
        무관 판정(isOffTopic, 제목+해시태그)이 3건 어긋났다(목록·통계 331/135 vs 운영자 328/132).
        스냅샷 행에 해시태그가 비어 있으면 DB 값으로 복원되고, trim_snapshot 이후에도 유지돼야 한다.
        """
        ai_guide = {"headline": "AI 가 쓴 해설", "refined_by": "ai", "content_hash": "h1", "attachment_hash": "a1",
                    "guide_text": "가" * 2000}
        db = FakeDb([
            {**_row("s:closed", status="closed", guide=ai_guide), "apply_end": "2026-12-01",
             "hashtags": ["유기농업자재", "농가"]},
            {**_row("s:closed-empty-db", status="closed", guide=ai_guide), "apply_end": "2026-12-02",
             "hashtags": []},
            # AI 가 쓰지 않은 규칙 시절 글 — written 에 들어오지 않는다
            {**_row("s:closed-rule", status="closed", guide={"headline": "규칙 해설"}), "apply_end": "2026-12-03",
             "hashtags": ["수산물", "수산가공식품"]},
        ])
        public = [
            {"id": "s:closed", "name": "마감 공고", "status": "closed", "apply_end": "2026-12-01",
             "attachments": [{"name": "공고문.hwp", "url": "https://example.test/a.hwp"}],
             "hashtags": [], "guide": {"headline": "AI 가 쓴 해설", "guide_text": "나" * 2000}},
            {"id": "s:closed-empty-db", "name": "해시태그 보존 공고", "status": "closed", "apply_end": "2026-12-02",
             "hashtags": ["원래값"], "guide": {"headline": "AI 가 쓴 해설", "guide_text": "다" * 2000}},
            {"id": "s:closed-rule", "name": "규칙 시절 마감 공고", "status": "closed", "apply_end": "2026-12-03",
             "guide": {"headline": "규칙 해설", "guide_text": "라" * 2000}},
        ]

        rows, counts = ai_refine.snapshot(db, public, [], today=TODAY)
        by_id = {row["id"]: row for row in rows}
        self.assertEqual(by_id["s:closed"]["hashtags"], ["유기농업자재", "농가"], "비어 있던 해시태그를 DB 값으로 복원")
        self.assertEqual(by_id["s:closed-empty-db"]["hashtags"], ["원래값"], "DB 해시태그가 비면 기존 값을 지우지 않는다")
        self.assertEqual(by_id["s:closed-rule"]["hashtags"], ["수산물", "수산가공식품"], "AI 가 쓰지 않은 글도 DB 해시태그로 복원")
        self.assertEqual(by_id["s:closed-rule"]["guide"]["headline"], "규칙 해설", "규칙 글의 해설은 건드리지 않는다")
        self.assertEqual(counts["updated"], 3)

        full = ai_refine.snapshot_bytes(rows)
        trimmed, note = ai_refine.trim_snapshot(rows, budget=full - 1_000)
        self.assertLessEqual(ai_refine.snapshot_bytes(trimmed), full - 1_000)
        trimmed_by_id = {row["id"]: row for row in trimmed}
        self.assertEqual(trimmed_by_id["s:closed"]["hashtags"], ["유기농업자재", "농가"], f"덜어도 해시태그가 남는다: {note}")
        self.assertEqual(trimmed_by_id["s:closed-empty-db"]["hashtags"], ["원래값"])
        self.assertEqual(trimmed_by_id["s:closed-rule"]["hashtags"], ["수산물", "수산가공식품"])

    def test_snapshot_keeps_rows_when_db_cannot_be_read(self):
        """DB 를 못 읽었을 때(상태 0건)는 아무것도 지우지 않는다 — 스냅샷이 통째로 비면 사이트가 빈 목록이 된다."""
        rows, counts = ai_refine.snapshot(FakeDb([]), [{"id": "s:1"}, {"id": "s:2"}], [], today=TODAY)
        self.assertEqual([row["id"] for row in rows], ["s:1", "s:2"])
        self.assertEqual(counts["pruned"], 0)

    def test_trim_snapshot_keeps_file_small(self):
        """파일은 웹 번들에 들어간다 — 상한을 넘으면 본문부터 던다(목록에 필요한 칸은 지킨다)."""
        heavy = [
            {
                "id": f"s:{index}",
                "name": "공고",
                "apply_end": "2026-12-31",
                "attachment_text": "가" * 2000,
                "attachment_meta": [{"name": "공고문.hwp"}],
                "guide": {"headline": "해설", "guide_text": "나" * 1500, "limit_text": "5,000만원"},
            }
            for index in range(50)
        ]
        rows, trimmed = ai_refine.trim_snapshot(heavy, budget=50_000)
        self.assertEqual(len(rows), 50, "행 수는 줄이지 않는다 — 목록이 비면 안 된다")
        self.assertTrue(all("attachment_text" not in row for row in rows))
        self.assertEqual(rows[0]["guide"]["limit_text"], "5,000만원", "한도·기간 같은 사실은 남긴다")
        self.assertIn("뺌", trimmed)
        small, note = ai_refine.trim_snapshot([{"id": "s:1", "name": "공고"}], budget=50_000)
        self.assertEqual(note, "그대로")

    def test_trim_snapshot_drops_closed_guides_before_open_ones(self):
        """2026-12-12 회귀: 상한을 조금 넘었다고 접수 중인 글의 해설까지 한꺼번에 지우지 않는다 — 마감 글부터 던다."""
        def row(index: int, status: str, end: str) -> dict:
            return {"id": f"s:{status}{index}", "name": "공고", "status": status, "apply_end": end,
                    "guide": {"headline": "해설", "guide_text": "나" * 1500, "limit_text": "5,000만원"}}

        rows = [row(i, "closed", "2026-01-01") for i in range(20)] + [row(i, "open", "2099-12-31") for i in range(20)]
        # 2026-12-19: 재는 단위 = 저장하는 단위(압축 JSON + 끝줄바꿈). 테스트도 같은 저울을 쓴다
        full = ai_refine.snapshot_bytes(rows)
        trimmed, note = ai_refine.trim_snapshot(rows, budget=full - 50_000)
        self.assertLessEqual(ai_refine.snapshot_bytes(trimmed), full - 50_000)
        open_rows = [r for r in trimmed if r["status"] == "open"]
        self.assertTrue(all(r["guide"].get("guide_text") for r in open_rows), "접수 중인 글의 해설은 그대로")
        self.assertTrue(any("guide_text" not in r["guide"] for r in trimmed if r["status"] == "closed"))
        self.assertIn("해설 본문", note)
        self.assertEqual(len(trimmed), 40)

    def test_trim_snapshot_treats_upcoming_like_open(self):
        """2026-12-17 — 접수 예정(upcoming) 공고의 해설도 접수 중인 글과 같이 지킨다.

        128332(2027-01-04 시작)는 시작 전이라는 이유로 status=unknown 이 되어, 스냅샷을 줄일 때
        마감 다음 차례로 밀려 해설이 통째로 지워졌다. 이제 상태는 upcoming 이고 무리는 open 과 같다.
        """

        def row(index: int, status: str, end: str) -> dict:
            return {"id": f"s:{status}{index}", "name": "공고", "status": status, "apply_end": end,
                    "guide": {"headline": "해설", "guide_text": "나" * 1500, "limit_text": "5,000만원"}}

        rows = [row(i, "closed", "2026-01-01") for i in range(20)] + [row(i, "upcoming", "2099-12-31") for i in range(20)]
        full = ai_refine.snapshot_bytes(rows)
        trimmed, _note = ai_refine.trim_snapshot(rows, budget=full - 50_000)
        upcoming_rows = [r for r in trimmed if r["status"] == "upcoming"]
        self.assertTrue(all(r["guide"].get("guide_text") for r in upcoming_rows), "접수 예정인 글의 해설은 그대로")
        self.assertTrue(any("guide_text" not in r["guide"] for r in trimmed if r["status"] == "closed"))
        self.assertEqual(len(trimmed), 40)

    def test_snapshot_bytes_matches_the_file_that_gets_written(self):
        """2026-12-19 — 재는 값과 저장하는 값이 같아야 한다(indent 실수로 13% 큰 파일이 번들에 들어갔다)."""
        import pathlib, tempfile
        rows = [{"id": f"s:{i}", "name": "공고", "summary": "가" * 50, "status": "open"} for i in range(20)]
        measured = ai_refine.snapshot_bytes(rows)
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "programs.json"
            cli._write(path, rows, compact=True)
            self.assertEqual(path.stat().st_size, measured, "잰 바이트 수 = 실제 파일 크기")
        # 압축 저장은 같은 내용에서 들여쓰기 저장보다 작다 — 번들 크기가 그만큼 줄어든다
        pretty = len(json.dumps(rows, ensure_ascii=False, indent=2).encode("utf-8")) + 1
        self.assertLess(measured, pretty)

    def test_trim_snapshot_keeps_open_guide_text_when_closed_rows_can_pay(self):
        """마감 글이 상한을 넘기게 하면, 마감 글의 해설·부가 칸을 먼저 덜고 접수 중 글의 해설 본문은 지킨다."""
        def row(index: int, status: str, end: str) -> dict:
            return {
                "id": f"s:{status}{index}",
                "name": "공고",
                "status": status,
                "apply_end": end,
                "summary": "요약",
                "attachments": [{"name": "공고문.hwp", "url": "https://example.test/a.hwp"}],
                "hashtags": ["소상공인", "자금"],
                "guide": {"headline": "해설", "guide_text": "나" * 3000, "limit_text": "5,000만원", "faq": ["질문"] * 5},
            }

        rows = [row(i, "closed", "2026-01-01") for i in range(30)] + [row(i, "open", "2099-12-31") for i in range(10)]
        full = ai_refine.snapshot_bytes(rows)
        trimmed, note = ai_refine.trim_snapshot(rows, budget=full - 40_000)
        self.assertLessEqual(ai_refine.snapshot_bytes(trimmed), full - 40_000)
        open_rows = [r for r in trimmed if r["status"] == "open"]
        self.assertTrue(open_rows)
        self.assertTrue(all(r["guide"].get("guide_text") for r in open_rows), f"접수 중 글의 해설 본문이 지워졌다: {note}")
        self.assertIn("마감", note)

    def test_trim_snapshot_drops_duplicate_extras_before_open_guide_text(self):
        """2026-12-19 후속 — 활성 글에서 guide 와 똑같은 최상위 칸(문서·함정·제외)을 해설 본문보다 먼저 던다.

        guide 를 그대로 두고 최상위에 같은 값을 한 번 더 싣고 있었다(실데이터 365행에서 활성 글만 약 130KB).
        이 중복을 먼저 던지면 상한을 조금 넘겨도 접수 중 글의 guide_text 가 살아남는다.
        """
        docs = ["사업자등록증명", "국세·지방세 완납 증빙", "사업계획서"] * 20
        pitfalls = ["선정 뒤 기한 안에 서류를 내지 않으면 취소돼요."] * 20
        exclusions = ["휴·폐업 중인 기업", "국세 체납 기업"] * 20
        rows = [
            {
                "id": f"s:open{index}",
                "name": "공고",
                "status": "open",
                "apply_end": "2099-12-31",
                "documents": docs,
                "pitfalls": pitfalls,
                "exclusions": exclusions,
                "hashtags": ["소상공인", "자금"],
                "guide": {
                    "headline": "해설",
                    "guide_text": "나" * 800,
                    "documents": docs,
                    "pitfalls": pitfalls,
                    "exclusions": exclusions,
                },
            }
            for index in range(10)
        ]
        full = ai_refine.snapshot_bytes(rows)
        trimmed, note = ai_refine.trim_snapshot(rows, budget=full - 5_000)
        self.assertLessEqual(ai_refine.snapshot_bytes(trimmed), full - 5_000)
        self.assertTrue(all(r["guide"].get("guide_text") for r in trimmed), f"접수 중 글의 해설 본문이 지워졌다: {note}")
        self.assertTrue(any("documents" not in r for r in trimmed), "guide 와 겹치는 최상위 칸을 먼저 덜어낸다")
        self.assertTrue(all(r["guide"].get("documents") for r in trimmed), "guide 안의 문서 목록은 남긴다")
        self.assertTrue(all("hashtags" in r for r in trimmed), "guide 에 없는 해시태그는 남긴다")
        self.assertIn("중복 부가 칸", note)
        self.assertNotIn("해설 본문", note)

    def test_trim_snapshot_drops_guide_heavy_fields_before_guide_text(self):
        """2026-12-20 — `guide.sections`·`quality`·`evidence`·`forms` 를 guide_text 보다 먼저 던다.

        상세는 이 네 칸을 DB(guide)에서 직접 읽는다 — 스냅샷(폴백)에서는 해설 본문(guide_text)이 훨씬 값지다.
        forms 는 hasForms: true 불리언만 남긴다.
        """
        def row(index: int, status: str, end: str) -> dict:
            return {
                "id": f"s:{status}{index}",
                "name": "공고",
                "status": status,
                "apply_end": end,
                "hashtags": ["소상공인", "자금"],
                "guide": {
                    "headline": "해설",
                    "guide_text": "나" * 400,
                    "limit_text": "5,000만원",
                    "sections": [{"title": "사업 개요", "lines": ["가" * 300]} for _ in range(4)],
                    "quality": {"ok": True, "filled": 5, "attachment_chars": 4000},
                    "evidence": ["다" * 200, "라" * 200],
                    "forms": [{"name": "신청서.hwp", "url": "https://example.test/a.hwp"}],
                },
            }
        rows = [row(i, "closed", "2026-01-01") for i in range(10)] + [row(i, "open", "2099-12-31") for i in range(10)]
        full = ai_refine.snapshot_bytes(rows)
        # sections·quality·evidence·forms 를 던진 뒤에야 상한 안에 들어오게 한다
        trimmed, note = ai_refine.trim_snapshot(rows, budget=full - 30_000)
        self.assertLessEqual(ai_refine.snapshot_bytes(trimmed), full - 30_000)
        active = [r for r in trimmed if r["status"] == "open"]
        closed = [r for r in trimmed if r["status"] == "closed"]
        self.assertTrue(all(r["guide"].get("guide_text") for r in active), f"활성 글 guide_text 가 보존돼야 한다: {note}")
        # 2026-12-29: 마감 글의 해설 본문은 예산과 무관하게 선제로 던진다
        self.assertTrue(all("guide_text" not in r["guide"] for r in closed), f"마감 글 guide_text 선제 제거: {note}")
        self.assertIn("해설 내부 칸", note)
        dropped = [r for r in trimmed if "sections" not in r["guide"]]
        self.assertTrue(dropped, "sections 를 던진 행이 있다")
        for r in dropped:
            self.assertNotIn("quality", r["guide"])
            self.assertNotIn("evidence", r["guide"])
            self.assertNotIn("forms", r["guide"])
            self.assertTrue(r["guide"].get("hasForms"), "forms 는 hasForms 불리언으로 남긴다")
        self.assertTrue(all("hashtags" in r for r in trimmed), "해시태그는 지우지 않는다")
        # 예산 단계에서 해설 본문을 더 던지지 않았다(선제 단계의 마감 글 guide_text 제외)
        self.assertNotIn("해설 본문", note.replace("마감 글 해설 본문(선제)", ""))

    def test_trim_snapshot_keeps_closed_hashtags_when_trimming(self):
        """2026-12-20 — 마감 글의 hashtags 를 지우면 isOffTopic(제목+해시태그) 판정이 바뀌어 무관 공고 3건이 되살아났다."""
        def row(index: int, status: str) -> dict:
            return {
                "id": f"s:{index}",
                "name": "공고",
                "status": status,
                "apply_end": "2026-01-01" if status == "closed" else "2099-12-31",
                "hashtags": ["유기농업자재", "농가"],
                "attachments": [{"name": "공고문.hwp", "url": "https://example.test/a.hwp"}],
            }
        rows = [row(i, "closed") for i in range(10)] + [row(i, "open") for i in range(10)]
        full = ai_refine.snapshot_bytes(rows)
        trimmed, note = ai_refine.trim_snapshot(rows, budget=full - 1_000)
        self.assertTrue(all(r.get("hashtags") == ["유기농업자재", "농가"] for r in trimmed), "마감 글 해시태그가 남는다")
        self.assertTrue(any("attachments" not in r for r in trimmed), f"무거운 칸(첨부)은 먼저 던진다: {note}")

    def test_trim_snapshot_default_budget_keeps_guide_text_at_365_row_scale(self):
        """상한 2,250,000B — 실데이터 규모(약 2.0MB)에서 해설 본문을 하나도 덜지 않는다."""
        rows = [
            {
                "id": f"s:{index}",
                "name": "공고",
                "status": "open",
                "summary": "가" * 2400,
                "guide": {"headline": "해설", "guide_text": "나" * 250, "limit_text": "5,000만원"},
            }
            for index in range(250)
        ]
        size = ai_refine.snapshot_bytes(rows)
        self.assertGreater(size, 1_900_000, "옛 상한 규모는 넘고")
        self.assertLess(size, ai_refine.SNAPSHOT_BUDGET_BYTES, "새 상한 안에는 들어간다")
        trimmed, note = ai_refine.trim_snapshot(rows)
        self.assertEqual(note, "그대로")
        self.assertTrue(all(r["guide"].get("guide_text") for r in trimmed), "해설 본문이 모두 남는다")

    def test_trim_snapshot_always_drops_unused_guide_fields_and_duplicate_extras(self):
        """2026-12-21 — 상한과 무관하게 웹이 안 읽는 guide 칸·guide 가 가진 최상위 중복 칸을 민저 던다.

        실데이터 389행에서 368KB 를 벌어, 새 행 50건가량이 늘어도 guide_text 가 안 잘린다.
        중복 부가 칸은 값이 달라도(최상위가 빈 목록) guide 에 키가 있으면 던다.
        """
        rows = [
            {
                "id": f"s:{index}",
                "name": "공고",
                "status": "open",
                "apply_end": "2099-12-31",
                "documents": [] if index % 2 else ["사업자등록증명"],
                "attachment_summary": "" if index % 2 else "요약",
                "hashtags": ["소상공인"],
                "guide": {
                    "headline": "해설",
                    "guide_text": "나" * 200,
                    "documents": ["사업자등록증명"],
                    "attachment_summary": "요약",
                    "attachment_files": ["공고문.hwp"],
                    "attachment_hash": "a" * 32,
                    "content_hash": "c" * 32,
                    "source_hash": "s" * 32,
                    "refined_at": "2026-12-20T00:00:00+00:00",
                    "refined_by": "ai",
                    "apply_status": "",
                },
                "extra": {"registered_at": "2026-12-01"},
            }
            for index in range(5)
        ]
        trimmed, note = ai_refine.trim_snapshot(rows)
        self.assertIn("중복 부가 칸", note)
        self.assertIn("guide 미사용 칸", note)
        for row in trimmed:
            self.assertNotIn("documents", row)
            self.assertNotIn("attachment_summary", row)
            for key in (
                "attachment_files",
                "attachment_hash",
                "content_hash",
                "source_hash",
                "refined_by",
                "apply_status",
            ):
                self.assertNotIn(key, row["guide"])
            # 2026-12-22: refined_at 은 남긴다 — 수정 공고의 최종 확인일이 웹에서 이 값을 본다(128431)
            self.assertEqual(row["guide"]["refined_at"], "2026-12-20T00:00:00+00:00")
            self.assertEqual(row["guide"]["documents"], ["사업자등록증명"], "guide 안의 값은 남는다")
            self.assertTrue(row["guide"]["guide_text"], "해설 본문은 남는다")
            self.assertEqual(row["hashtags"], ["소상공인"])
            self.assertEqual(row["extra"], {"registered_at": "2026-12-01"})

    def test_trim_snapshot_drops_closed_guide_extras_before_guide_text(self):
        """2026-12-22 — 마감 글의 guide 부가 칸(제외·서류·대상·함정·첨부 요약)을 guide_text 보다 먼저 던다.

        상한과 무관하게 마감 글부터 덜어 스냅샷 여유를 만든다. 마감 글의 guide_text·headline·limit_text 는 남는다.
        2026-12-28: 활성 글의 guide 부가 칸(exclusions·targets·pitfalls)도 예산과 무관하게 먼저 던다 —
        documents(카드 '서류' 배지)와 guide_text 는 남는다(test_1228_biz.py).
        """

        def row(index: int, status: str, end: str) -> dict:
            return {
                "id": f"s:{status}{index}",
                "name": "공고",
                "status": status,
                "apply_end": end,
                "hashtags": ["소상공인"],
                "guide": {
                    "headline": "해설",
                    "guide_text": "나" * 300,
                    "limit_text": "5,000만원",
                    "exclusions": ["휴·폐업 기업"] * 10,
                    "documents": ["사업자등록증명"] * 10,
                    "targets": ["소상공인"] * 10,
                    "pitfalls": ["예산 소진 시 조기 마감"] * 10,
                    "attachment_summary": "요약" * 50,
                },
            }

        rows = [row(i, "closed", "2026-01-01") for i in range(5)] + [row(i, "open", "2099-12-31") for i in range(5)]
        trimmed, note = ai_refine.trim_snapshot(rows)
        self.assertIn("마감 글 해설 부가 칸", note)
        closed = [r for r in trimmed if r["status"] == "closed"]
        opened = [r for r in trimmed if r["status"] == "open"]
        for r in closed:
            for key in ("exclusions", "documents", "targets", "pitfalls", "attachment_summary"):
                self.assertNotIn(key, r["guide"])
            # 2026-12-29: 마감 글의 해설 본문도 선제로 던진다
            self.assertNotIn("guide_text", r["guide"], "마감 글 guide_text 선제 제거")
            self.assertEqual(r["guide"]["limit_text"], "5,000만원")
            self.assertEqual(r["hashtags"], ["소상공인"])
        for r in opened:
            # 2026-12-28: 활성 글의 부가 칸도 예산과 무관하게 먼저 던다(12-22에는 남겼다)
            for key in ("exclusions", "targets", "pitfalls", "attachment_summary"):
                self.assertNotIn(key, r["guide"])
            self.assertEqual(r["guide"].get("documents"), ["사업자등록증명"] * 10, "documents 는 남긴다")
            self.assertTrue(r["guide"].get("guide_text"))

    def test_scale_amount_values_reads_spaced_and_budget_receive_labels(self):
        """2026-12-22 — 128447 충북 마을기업: `(지 원 금)` 공백 라벨과 `예산지원 (금액)` 이 받는 돈 라벨이다.

        예전에는 `예산지원` 의 `예산` 이 전체 사업 규모 라벨에 먼저 걸려 5천만·3천만·2천만원이
        총사업비로 오판되어 AI 한도가 반려됐다.
        """
        text = (
            "❍ (지 원 금) 예비미지원, 신규5천만원, 재지정3천만원, 고도화2천만원\n"
            "(1회차) 신규 마을기업 | 【신청대상】 의무교육 이수 법인 | 예산지원 (50,000천원)\n"
            "(2회차) 재지정 마을기업 | 【신청대상】 의무교육 이수 법인 | 예산지원 (30,000천원)\n"
            "(3회차) 고도화 마을기업 | 【신청대상】 의무교육 이수 법인 | 예산지원 (20,000천원)\n"
        )
        self.assertEqual(ai_refine.scale_amount_values(text), set())
        # 5천만원·3천만원·2천만원이 규모 집합에 없어야 한다
        scale = ai_refine.scale_amount_values(text)
        self.assertNotIn("50000000원", scale)
        self.assertNotIn("30000000원", scale)
        self.assertNotIn("20000000원", scale)

    def test_collect_keeps_ai_guides_and_keeps_new_posts_out_of_snapshot(self):
        """수집(collect)은 스냅샷의 AI 해설을 규칙 해설로 덮지 않고, 새 글을 공개 스냅샷에 넣지 않는다."""

        class Source:
            def collect(self, **kwargs):
                return [
                    NormalizedProgram(source="bizinfo", source_id=source_id, name="2026년 소상공인 시설개선 자금 지원 공고",
                                      url="https://example.test", attachment_text=NOTICE)
                    for source_id in ("OLD", "NEW")
                ]

        ai_guide = {"headline": "AI 가 쓴 해설", "refined_by": "ai", "attachment_hash": "a1", "quality": {"ok": True}}
        with tempfile.TemporaryDirectory() as tmp:
            base = pathlib.Path(tmp)
            out, queue = base / "programs.json", base / "queue.json"
            out.write_text(json.dumps([{"id": "bizinfo:OLD", "guide": ai_guide}], ensure_ascii=False), encoding="utf-8")
            with mock.patch("biz_data.cli.adapter", return_value=Source()), contextlib.redirect_stdout(io.StringIO()):
                code = cli.main(["collect", "--force", "--source", "bizinfo", "--out", str(out), "--queue-out", str(queue),
                                 "--state", str(base / "state.json"), "--today", "2026-12-07"])
            public = json.loads(out.read_text(encoding="utf-8"))
            queued = {row["id"]: row for row in json.loads(queue.read_text(encoding="utf-8"))}
        self.assertEqual(code, 0)
        self.assertEqual([row["id"] for row in public], ["bizinfo:OLD"])
        self.assertEqual(public[0]["guide"], ai_guide)
        self.assertTrue(queued["bizinfo:NEW"]["guide"]["quality"]["ok"], "규칙 해설이 검증을 통과해도 새 글은 공개 스냅샷에 없다")
        self.assertNotIn("refined_by", queued["bizinfo:NEW"]["guide"])


# 조각 3개짜리 전문 — 맨 끝(3번 조각)에만 있는 금액이 하나 들어 있다
LONG = NOTICE + "".join(f"{n}. 시설개선 자금 세부 안내 {n}번째 줄입니다.\n" for n in range(1, 1300)) + "[별표] 우대 한도는 최대 7,000만원입니다.\n"
LONG_PARTS = source.parts("bizinfo:1", LONG)


def _attached(program_id: str = "bizinfo:1", **overrides) -> dict:
    """첨부가 있는 글 — biz_programs 에는 발췌(1,500자)만 있다."""
    return {**_row(program_id), "attachments": ATTACHED, "attachment_text": LONG[:1500].rstrip() + "…", **overrides}


class SourceQueueTest(unittest.TestCase):
    """대기열은 발췌가 아니라 전문을 조각으로 싣고, 글자 수 예산만큼만 담는다."""

    def test_item_carries_the_full_source_in_parts(self):
        db = FakeDb([_attached()], sources=[_full("bizinfo:1", LONG)])
        payload = ai_refine.queue(db, today=TODAY)
        item = payload["items"][0]
        self.assertEqual(payload["schema"], "biz-data/refine-queue@2")
        self.assertNotIn("attachment_text", item)
        self.assertEqual(len(LONG_PARTS), 3)
        self.assertEqual(item["source_parts"], LONG_PARTS)
        self.assertEqual("".join(part["text"] for part in item["source_parts"]), LONG.strip(), "이어 붙이면 원문(앞뒤 공백 제외)")
        self.assertEqual(item["source"], {
            "chars": len(LONG), "parts": 3, "files": [{"name": "공고문.hwp", "chars": len(LONG), "ok": True}], "truncated": False,
        })
        self.assertIn("receipts", payload["spec"])

    def test_row_without_full_source_falls_back_to_the_excerpt(self):
        db = FakeDb([_attached()])
        item = ai_refine.queue(db, today=TODAY)["items"][0]
        self.assertEqual([part["text"] for part in item["source_parts"]], [db.rows["bizinfo:1"]["attachment_text"]])
        # 전문 행이 있어도 본문이 비었으면(파일을 못 읽음) 발췌로 내려가고, 못 읽은 파일은 그대로 알린다
        db = FakeDb([_attached()], sources=[_full("bizinfo:1", "")])
        item = ai_refine.queue(db, today=TODAY)["items"][0]
        self.assertEqual(item["source"]["chars"], len(db.rows["bizinfo:1"]["attachment_text"]))
        self.assertEqual(item["source"]["files"], [{"name": "공고문.hwp", "chars": 0, "ok": False}])

    def _db(self, sizes: list[int]) -> FakeDb:
        ids = [f"s:{index:02d}" for index in range(len(sizes))]
        return FakeDb(
            [_attached(program_id, views=100 - index) for index, program_id in enumerate(ids)],
            sources=[_full(program_id, "가" * size) for program_id, size in zip(ids, sizes)],
        )

    def test_budget_stops_the_batch(self):
        # 짧은 글 여러 건 — 예산 안이면 다 담는다
        payload = ai_refine.queue(self._db([10_000, 10_000, 10_000]), budget_chars=300_000, today=TODAY)
        self.assertEqual([item["id"] for item in payload["items"]], ["s:00", "s:01", "s:02"])
        # 합이 예산을 넘는 글에서 멈춘다 — 뒤에 짧은 글이 있어도 순서를 건너뛰지 않는다
        payload = ai_refine.queue(self._db([200_000, 200_000, 10_000]), budget_chars=300_000, today=TODAY)
        self.assertEqual([item["id"] for item in payload["items"]], ["s:00"])
        self.assertEqual(payload["counts"]["exported"], 1)
        self.assertEqual(payload["counts"]["new"], 3, "남은 글은 다음 묶음에서 이어 나온다")

    def test_one_long_row_is_still_exported(self):
        payload = ai_refine.queue(self._db([500_000, 10_000]), budget_chars=300_000, today=TODAY)
        self.assertEqual([item["id"] for item in payload["items"]], ["s:00"], "예산보다 긴 글도 최소 1건은 담는다")
        self.assertEqual(payload["items"][0]["source"]["parts"], len(source.split("가" * 500_000)))

    def test_limit_still_caps_the_count_and_sources_are_read_lazily(self):
        db = self._db([1_000] * 12)
        self.assertEqual(len(ai_refine.queue(db, limit=4, today=TODAY)["items"]), 4)
        db = self._db([200_000] * 12)
        ai_refine.queue(db, limit=12, budget_chars=300_000, today=TODAY)
        self.assertEqual(db.source_reads, [[f"s:{index:02d}" for index in range(5)]], "예산을 넘긴 뒤에는 전문을 더 읽지 않는다")

    def test_inline_chars_sends_only_leading_parts_with_text(self):
        db = FakeDb(
            [_attached("s:a", views=9), _attached("s:b", views=1)],
            sources=[_full("s:a", LONG), _full("s:b", NOTICE)],
        )
        payload = ai_refine.queue(db, inline_chars=20_000, today=TODAY)
        first, second = payload["items"]
        self.assertEqual(first["source_parts"][0], source.parts("s:a", LONG)[0])
        # 20,000자를 넘는 조각부터는 번호만 — 확인표는 본문과 함께만 나간다
        self.assertEqual(first["source_parts"][1:], [{"n": 2}, {"n": 3}])
        self.assertEqual(second["source_parts"], [{"n": 1}])
        self.assertEqual(first["source"]["parts"], 3)

    def test_source_part_returns_one_part(self):
        db = FakeDb([_attached()], sources=[_full("bizinfo:1", LONG)])
        part = ai_refine.source_part(db, "bizinfo:1", 3)
        self.assertEqual(part, {"id": "bizinfo:1", "n": 3, "of": 3, "receipt": LONG_PARTS[2]["receipt"], "text": LONG_PARTS[2]["text"]})
        for bad in (0, 4):
            with self.assertRaises(ValueError):
                ai_refine.source_part(db, "bizinfo:1", bad)
        with self.assertRaises(ValueError):
            ai_refine.source_part(db, "bizinfo:none", 1)


class ReceiptTest(unittest.TestCase):
    """원문 조각을 끝까지 읽은 글만 반영한다 — 확인표는 지금 DB 전문으로 다시 계산해 맞춰 본다."""

    def _db(self) -> FakeDb:
        return FakeDb([_attached()], sources=[_full("bizinfo:1", LONG)])

    def _item(self, receipts, **guide) -> dict:
        return {**_item(**guide), "receipts": receipts}

    def test_missing_receipt_is_rejected(self):
        db = self._db()
        receipts = [part["receipt"] for part in LONG_PARTS]
        for given, shown in ((receipts[:2], "2/3"), (None, "0/3"), ([], "0/3"), ("문자열", "0/3")):
            report = ai_refine.apply(db, {"items": [self._item(given)]})
            self.assertEqual(report["rejected"][0]["problems"], [f"원문을 끝까지 읽지 않음 (확인표 {shown})"])
        self.assertEqual(db.rows["bizinfo:1"]["status"], "pending")
        self.assertEqual(db.applied, [])

    def test_wrong_order_is_rejected(self):
        receipts = [part["receipt"] for part in LONG_PARTS]
        report = ai_refine.apply(self._db(), {"items": [self._item([receipts[1], receipts[0], receipts[2]])]})
        self.assertEqual(report["rejected"][0]["problems"], ["원문을 끝까지 읽지 않음 (확인표 1/3)"])

    def test_all_receipts_in_order_are_applied_with_full_source_checks(self):
        db = self._db()
        # 7,000만원은 3번 조각(발췌 밖)에만 있다 — 숫자 검사가 전문 기준이라 통과한다
        item = self._item([part["receipt"] for part in LONG_PARTS], limit_text="우대 최대 7천만원")
        report = ai_refine.apply(db, {"items": [item]})
        self.assertEqual(report["published"], ["bizinfo:1"])
        guide = db.rows["bizinfo:1"]["guide"]
        self.assertEqual(guide["source_hash"], db.sources["bizinfo:1"]["attachment_hash"])
        self.assertEqual(guide["quality"]["attachment_chars"], len(LONG))

    def test_number_outside_the_excerpt_needs_the_full_source(self):
        # 전문이 표에 없으면 발췌로 내려간다 — 확인표도 숫자 검사도 발췌 기준
        db = FakeDb([_attached()])
        receipts = [part["receipt"] for part in source.parts("bizinfo:1", db.rows["bizinfo:1"]["attachment_text"])]
        report = ai_refine.apply(db, {"items": [self._item(receipts, limit_text="우대 최대 7천만원")]})
        self.assertIn("7천만원", report["rejected"][0]["problems"][0])
        report = ai_refine.apply(db, {"items": [self._item(receipts)]})
        self.assertEqual(report["published"], ["bizinfo:1"])
        self.assertEqual(db.rows["bizinfo:1"]["guide"]["source_hash"], "")
        self.assertEqual(db.rows["bizinfo:1"]["guide"]["quality"]["attachment_chars"], 800, "발췌일 때는 초안이 적어 둔 길이")

    def test_source_changed_after_export_is_rejected(self):
        db = self._db()
        item = self._item([part["receipt"] for part in LONG_PARTS])
        db.sources["bizinfo:1"] = _full("bizinfo:1", LONG + "정정: 접수 마감일이 바뀌었습니다.\n")
        report = ai_refine.apply(db, {"items": [item]})
        self.assertIn("원문을 끝까지 읽지 않음", report["rejected"][0]["problems"][0])

    def test_row_without_source_text_needs_no_receipt(self):
        db = FakeDb([{**_row(), "attachment_text": ""}])
        report = ai_refine.apply(db, {"items": [{"id": "bizinfo:1", "content_hash": "h1", "guide": _item()["guide"]}]})
        self.assertEqual(report["applied"], ["bizinfo:1"])


class RefillTest(unittest.TestCase):
    """리필은 ① 전문 다시 채우기 → ② AI 다시 쓰기. 둘 다 한 번에 조금씩 돌고, 상태는 DB 에 남는다."""

    AI = {"refined_by": "ai", "content_hash": "h1", "attachment_hash": "a1"}

    def _db(self) -> FakeDb:
        return FakeDb(
            [
                _attached("s:new", views=1),
                _attached("s:upgrade", status="open", views=50),
                _attached("s:ai", status="open", views=90, guide=self.AI),
                _attached("s:filled", status="open", views=99),
                _attached("s:closed", status="closed"),
                _attached("s:skipped", status="skipped"),
                _attached("s:expired", status="open", apply_end="2026-12-01"),
                _row("s:no-file", status="open"),
            ],
            sources=[_full("s:filled", LONG)],
        )

    def test_public_rows_wait_until_the_full_source_is_filled(self):
        db = self._db()
        payload = ai_refine.queue(db, today=TODAY)
        # 새 글은 그대로, 공개 글(upgrade)은 전문이 채워진 것만 — 잘린 원문으로 AI 를 돌리지 않는다
        self.assertEqual([(item["id"], item["reason"]) for item in payload["items"]],
                         [("s:new", "new"), ("s:filled", "upgrade"), ("s:no-file", "upgrade")])
        self.assertEqual(payload["counts"], {"exported": 3, "new": 1, "changed": 0, "upgrade": 2, "source_pending": 2})

    def test_filled_source_puts_ai_row_back_as_changed(self):
        db = self._db()
        db.sources["s:ai"] = _full("s:ai", LONG)
        # 다시 받아도 못 읽은 글(0자·ok=false)은 대기열에서 빠진다 — 매일 upgrade 로 다시 굴러가지 않게(2026-12-13)
        db.sources["s:upgrade"] = _full("s:upgrade", "")
        payload = ai_refine.queue(db, today=TODAY)
        self.assertEqual([(item["id"], item["reason"]) for item in payload["items"]],
                         [("s:new", "new"), ("s:ai", "changed"), ("s:filled", "upgrade"), ("s:no-file", "upgrade")])
        self.assertEqual(payload["counts"]["upgrade"], 2)
        self.assertEqual(payload["counts"]["source_pending"], 0)
        # AI 가 전문을 읽고 쓰면 대기열에서 빠진다 — 언제 멈춰도 이어서 돈다
        item = {"id": "s:ai", "content_hash": "h1", "guide": _item()["guide"],
                "receipts": [part["receipt"] for part in source.parts("s:ai", LONG)]}
        self.assertEqual(ai_refine.apply(db, {"items": [item]})["applied"], ["s:ai"])
        self.assertNotIn("s:ai", [item["id"] for item in ai_refine.queue(db, today=TODAY)["items"]])

    def test_unreadable_attachment_is_not_queued_again(self):
        """첨부를 다 받아 봤지만 하나도 못 읽은 글은 upgrade 로 매일 다시 오지 않는다(2026-12-13).

        라이브: 127845·127749·128175·127340·128049·127549·127808 가 날마다 upgrade 로 재선정됐다.
        """
        db = FakeDb([_attached("s:blind", status="open", views=9)], sources=[_full("s:blind", "")])
        self.assertEqual(ai_refine.pick(ai_refine._states(db), 0, today=TODAY), [])
        payload = ai_refine.queue(db, today=TODAY)
        self.assertEqual((payload["items"], payload["counts"]["upgrade"]), ([], 0))
        # 반쯤이라도 읽었으면(ok=true 파일이 하나라도 있으면) 그대로 AI 가 쓴다
        db.sources["s:blind"] = {**_full("s:blind", LONG), "meta": [
            {"name": "공고문.pdf", "chars": 0, "full": True, "ok": False},
            {"name": "붙임.hwp", "chars": len(LONG), "full": True, "ok": True},
        ]}
        self.assertEqual([(item["id"], item["reason"]) for item in ai_refine.queue(db, today=TODAY)["items"]],
                         [("s:blind", "upgrade")])

    def test_targets_are_unfilled_open_rows_pending_first(self):
        report = ai_refine.refill(self._db(), dry_run=True, today=TODAY)
        self.assertEqual(report["targets"], ["s:new", "s:ai", "s:upgrade"])
        self.assertEqual((report["remaining"], report["filled"], report["failed"]), (3, [], []))

    def _refill(self, db: FakeDb, **kwargs) -> tuple[dict, mock.Mock]:
        downloaded = attachments.Downloaded(name="공고문.hwp", data=b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1", content_type="", url="")
        with (
            mock.patch("biz_data.attachments.fetch_attachment", return_value=downloaded) as fetch,
            mock.patch("biz_data.attachments.extract_text", return_value=attachments.Extraction(text=LONG, method="hwp5")),
            mock.patch("biz_data.sources.adapter", side_effect=AssertionError("리필은 출처 API 를 부르지 않는다")),
        ):
            return ai_refine.refill(db, today=TODAY, **kwargs), fetch

    def test_refill_runs_in_slices_and_resumes(self):
        db = self._db()
        report, fetch = self._refill(db, limit=2)
        self.assertEqual((report["filled"], report["failed"], report["remaining"]), (["s:new", "s:ai"], [], 1))
        self.assertEqual([call.args[0] for call in fetch.call_args_list], ["https://example.test/a.hwp"] * 2, "저장된 첨부 주소만 받는다")
        saved = db.sources["s:new"]
        self.assertEqual(saved["text"], ("[공고문.hwp]\n" + LONG).rstrip("\n"), "발췌가 아니라 자르지 않은 본문")
        self.assertTrue(saved["meta"][0]["full"] and saved["meta"][0]["ok"])
        self.assertEqual(saved["attachment_hash"], NormalizedProgram(source="s", source_id="new", name="", attachment_text=saved["text"]).attachment_hash())
        # 다음 실행이 이어서 한다 — 채운 글은 다시 고르지 않는다
        report, _ = self._refill(db, limit=2)
        self.assertEqual((report["filled"], report["remaining"]), (["s:upgrade"], 0))
        report, fetch = self._refill(db, limit=2)
        self.assertEqual((report["targets"], fetch.call_count), ([], 0))

    def test_unreadable_row_is_retried_three_times_then_given_up(self):
        db = FakeDb([_attached("s:scan", status="open", extra={"attach_skip": True, "attach_fail": 3})])
        self.assertEqual(ai_refine.REFILL_TRIES, 3)
        with (
            mock.patch("biz_data.attachments.fetch_attachment", side_effect=attachments.AttachmentError("HTTP 404")),
            mock.patch("biz_data.enrich._fresh_url", return_value=None),
        ):
            # 1·2번째 실패 — full 을 붙이지 않아 대상에 남는다
            for tries in (1, 2):
                report = ai_refine.refill(db, today=TODAY)
                self.assertEqual((report["filled"], report["failed"], report["remaining"]), ([], ["s:scan"], 1))
                meta = db.sources["s:scan"]["meta"][0]
                self.assertEqual((meta.get("full"), meta["ok"], meta["tries"]), (None, False, tries))
                self.assertIn("404", meta["warning"])
                self.assertEqual(ai_refine.refill(db, dry_run=True, today=TODAY)["targets"], ["s:scan"])
                payload = ai_refine.queue(db, today=TODAY)
                self.assertEqual((payload["items"], payload["counts"]["source_pending"]), ([], 1))
            # 3번째 실패 — '못 읽음'(full·ok=false)으로 굳히고 다시 고르지 않는다
            report = ai_refine.refill(db, today=TODAY)
            self.assertEqual((report["failed"], report["remaining"]), (["s:scan"], 0))
            meta = db.sources["s:scan"]["meta"][0]
            self.assertEqual((meta["full"], meta["ok"], meta["tries"]), (True, False, 3))
            self.assertEqual(db.sources["s:scan"]["text"], "")
            self.assertEqual(ai_refine.refill(db, today=TODAY)["targets"], [])
        # 굳힌 글(0자 첨부)은 대기열에 오르지 않는다 — AI 가 읽을 원문이 없어 매일 다시 굴러갔다(2026-12-13)
        self.assertEqual(ai_refine.queue(db, today=TODAY)["items"], [])

    def test_rows_that_failed_before_go_after_untried_rows(self):
        failed = {"program_id": "s:failed", "text": "", "attachment_hash": "",
                  "meta": [{"name": "공고문.hwp", "url": "https://example.test/a.hwp", "ok": False, "tries": 1}]}
        db = FakeDb([_attached("s:failed", views=99), _attached("s:untried", status="open", views=1)], sources=[failed])
        self.assertEqual(ai_refine.refill(db, dry_run=True, today=TODAY)["targets"], ["s:untried", "s:failed"])

    def test_retry_that_succeeds_leaves_the_targets_at_once(self):
        db = FakeDb([_attached("s:flaky", status="open")])
        with (
            mock.patch("biz_data.attachments.fetch_attachment", side_effect=attachments.AttachmentError("HTTP 503")),
            mock.patch("biz_data.enrich._fresh_url", return_value=None),
        ):
            ai_refine.refill(db, today=TODAY)
        self.assertEqual(db.sources["s:flaky"]["meta"][0]["tries"], 1)
        report, _ = self._refill(db)
        self.assertEqual((report["filled"], report["failed"], report["remaining"]), (["s:flaky"], [], 0))
        meta = db.sources["s:flaky"]["meta"][0]
        self.assertEqual((meta["full"], meta["ok"]), (True, True))
        self.assertNotIn("tries", meta)
        self.assertEqual(ai_refine.refill(db, dry_run=True, today=TODAY)["targets"], [])

    def test_time_budget_stops_the_run(self):
        db = self._db()
        report, fetch = self._refill(db, budget=0)
        self.assertEqual((report["filled"], report["remaining"], fetch.call_count), ([], 3, 0))


class PairTest(unittest.TestCase):
    """피클 경로(cli)와 Claude 경로(MCP)는 ai_refine.queue·apply 만 부른다 — 한쪽에만 판단을 넣지 않는다."""

    def test_file_path_and_mcp_path_read_the_same_parts_and_get_the_same_result(self):
        def fresh() -> FakeDb:
            return FakeDb([_attached()], sources=[_full("bizinfo:1", LONG)])

        # 피클: 파일에 모든 조각이 들어 있다
        db = fresh()
        with tempfile.TemporaryDirectory() as tmp, mock.patch("biz_data.cli._require_db", return_value=db), contextlib.redirect_stdout(io.StringIO()):
            path = pathlib.Path(tmp) / "pending_refine.json"
            self.assertEqual(cli.main(["ai-export", "--out", str(path)]), 0)
            from_file = json.loads(path.read_text(encoding="utf-8"))["items"][0]["source_parts"]
        # Claude: refine_next 는 앞 조각만 싣고 나머지는 refine_source 로 받는다(mcp_server 는 이 두 함수만 부른다)
        from_mcp = []
        for part in ai_refine.queue(fresh(), inline_chars=ai_refine.INLINE_CHARS, today=TODAY)["items"][0]["source_parts"]:
            if "text" not in part:
                fetched = ai_refine.source_part(fresh(), "bizinfo:1", part["n"])
                part = {key: fetched[key] for key in ("n", "receipt", "text")}
            from_mcp.append(part)
        self.assertEqual(from_file, from_mcp)
        self.assertEqual(from_file, LONG_PARTS)

        now = dt.datetime(2026, 12, 8, tzinfo=dt.timezone.utc)
        reports, guides = [], []
        for parts in (from_file, from_mcp):
            db = fresh()
            item = {**_item(), "receipts": [part["receipt"] for part in parts]}
            with mock.patch("biz_data.ai_refine.indexnow.submit", return_value={"urls": 1}):
                reports.append(ai_refine.apply(db, {"items": [item]}, now=now))
            guides.append(db.rows["bizinfo:1"]["guide"])
        self.assertEqual(reports[0], reports[1])
        self.assertEqual(reports[0]["published"], ["bizinfo:1"])
        self.assertEqual(guides[0], guides[1])

    def test_cli_calls_core(self):
        self.assertIn("ai_refine.queue(", inspect.getsource(cli.cmd_ai_export))
        self.assertIn("ai_refine.apply(", inspect.getsource(cli.cmd_ai_apply))
        self.assertIn("ai_refine.snapshot(", inspect.getsource(cli.cmd_ai_snapshot))
        self.assertIn("ai_refine.refill(", inspect.getsource(cli.cmd_source_refill))

    def test_mcp_calls_core_and_nothing_else(self):
        source = (SRC / "mcp_server.py").read_text(encoding="utf-8")
        self.assertIn(
            "return ai_refine.queue(_db(), limit=limit, budget_chars=budget_chars, inline_chars=ai_refine.INLINE_CHARS)", source
        )
        self.assertIn("return ai_refine.source_part(_db(), id, part)", source)
        self.assertIn("return ai_refine.apply(_db(),", source)
        for word in ("quality", "pipeline", "refine.", "source"):
            self.assertNotIn(f"import {word}", source)
            self.assertNotIn(f"{word}check", source)

    def test_mcp_tools_register(self):
        try:
            from biz_data import mcp_server
        except ImportError:
            self.skipTest("mcp 패키지가 없다 (pip install 'mcp>=2.3,<3')")
        self.assertTrue(callable(mcp_server.refine_next) and callable(mcp_server.refine_save))


if __name__ == "__main__":
    unittest.main()
