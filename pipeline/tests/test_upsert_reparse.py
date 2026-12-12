"""원문 지문이 같아도 파싱이 고친 값을 DB 가 받아 주는가 (2026-12-10).

왜 이 시험이 필요한가
  * biz_upsert_program 은 content_hash 가 같으면 views 만 갱신하고 끝냈다. content_hash 는
    제목·신청기간·요약·대상·주소만 보므로, **분류·지역·소관기관·연락처·신청방법·해시태그·첨부**처럼
    파싱 규칙을 고쳐서 달라지는 값은 원문이 바뀌기 전까지 DB 에 낡은 채로 남았다.
  * 그래서 008_biz_upsert_reparse.sql 이 unchanged 분기에서 그 칸들을 실제로 달라졌을 때만 맞춘다.

지키려는 것
  1) 파이프라인은 그 칸들을 매번 payload 에 실어 보낸다(빼면 DB 가 맞출 값이 없다)
  2) content_hash 는 그 칸들을 보지 않는다 — 이 시험이 깨지면 위 구멍의 전제가 달라진 것이니
     008 이 아직 필요한지 다시 본다
  3) 008 의 unchanged 분기는 빈 값으로 지우지 않고, status(AI 게이트·마감 상태)는 건드리지 않는다
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data.models import NormalizedProgram  # noqa: E402
from biz_data.pipeline import upsert_payload  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[1]
MIGRATION = ROOT / "sql" / "008_biz_upsert_reparse.sql"

# 원문 지문(content_hash)이 보지 않아서, 파싱 규칙이 좋아져도 예전엔 DB 에 낡은 채로 남던 칸
REPAIR_FIELDS = (
    "category",
    "subcategory",
    "region",
    "provider",
    "agency",
    "contact",
    "apply_method",
    "hashtags",
    "attachments",
    "extra",
)


def _program(**overrides) -> NormalizedProgram:
    base = dict(
        source="bizinfo",
        source_id="PBLN_1",
        name="2026년 소상공인 정책자금",
        url="https://www.bizinfo.go.kr/x?pblancId=PBLN_1",
        category="금융",
        subcategory="",
        region="전국",
        provider="중소벤처기업부",
        agency="소상공인시장진흥공단",
        contact="1357",
        target="소상공인",
        summary="운전자금을 지원합니다.",
        apply_method="온라인 신청",
        apply_start="2026-12-01",
        apply_end="2026-12-31",
        status="open",
        views=3,
        hashtags=["소상공인", "운전자금"],
        attachments=[{"name": "공고문.hwp", "url": "https://example.test/a.hwp"}],
        updated_at="2026-12-09",
        extra={"registered_at": "2026-11-30", "category_code": "금융"},
    )
    base.update(overrides)
    return NormalizedProgram(**base)


def _unchanged_branch() -> str:
    """008 의 unchanged 분기 본문(SQL) — 같은 지문일 때 실제로 도는 부분."""
    sql = MIGRATION.read_text(encoding="utf-8")
    start = sql.index("if v_existing_hash = v_hash then")
    end = sql.index("return 'unchanged';", start)
    return sql[start:end]


class TestContentHashDoesNotSeeRepairFields(unittest.TestCase):
    def test_parse_repair_fields_do_not_change_content_hash(self):
        before = _program().content_hash()
        after = _program(
            category="금융·경영",
            subcategory="정책자금",
            region="서울",
            provider="서울시",
            agency="서울신용보증재단",
            contact="02-000-0000",
            apply_method="방문 접수",
            hashtags=["서울", "소상공인"],
            attachments=[{"name": "공고문_수정.hwp", "url": "https://example.test/b.hwp"}],
            extra={"registered_at": "2026-11-30", "category_code": "금융·경영"},
        ).content_hash()
        self.assertEqual(before, after, "이 칸들은 지문 밖이라 DB 가 따로 맞춰야 한다")

    def test_content_fields_still_change_the_hash(self):
        base = _program().content_hash()
        for change in (
            {"name": "2026년 소상공인 정책자금 2차"},
            {"apply_end": "2027-01-31"},
            {"summary": "다른 요약"},
            {"target": "소기업"},
            {"url": "https://www.bizinfo.go.kr/y"},
        ):
            with self.subTest(change=change):
                self.assertNotEqual(base, _program(**change).content_hash())


class TestUpsertPayloadCarriesRepairFields(unittest.TestCase):
    def test_payload_sends_every_field_the_db_compares(self):
        payload = upsert_payload(_program().to_dict())
        for field in REPAIR_FIELDS:
            with self.subTest(field=field):
                self.assertIn(field, payload)
                self.assertNotEqual(payload[field], None)

    def test_payload_region_defaults_to_national(self):
        payload = upsert_payload(_program(region="").to_dict())
        self.assertEqual(payload["region"], "전국")


class TestMigrationUnchangedBranch(unittest.TestCase):
    def test_migration_exists_and_replaces_the_function(self):
        self.assertTrue(MIGRATION.exists(), "008_biz_upsert_reparse.sql 이 있어야 한다")
        sql = MIGRATION.read_text(encoding="utf-8")
        self.assertIn("create or replace function public.biz_upsert_program(payload jsonb)", sql)

    def test_unchanged_branch_updates_repair_fields_without_erasing(self):
        branch = _unchanged_branch()
        for field in REPAIR_FIELDS:
            with self.subTest(field=field):
                self.assertIn(f"{field}", branch)
                self.assertIn("is distinct from", branch)  # NULL 안전 비교
        # 빈 값은 기존 값 유지 — case when ... <> '' then ... else <칸> end
        for field in ("category", "subcategory", "region", "provider", "agency", "contact", "apply_method"):
            with self.subTest(field=field):
                self.assertRegex(
                    branch,
                    rf"coalesce\(payload->>'{field}',''\)\s*<>\s*''\s+then payload->>'{field}'\s+else {field}\s+end",
                )

    def test_hashtags_and_attachments_are_not_wiped_by_empty_lists(self):
        branch = _unchanged_branch()
        for field in ("hashtags", "attachments"):
            with self.subTest(field=field):
                self.assertRegex(branch, rf"jsonb_array_length\(coalesce\(payload->'{field}','\[\]'::jsonb\)\) > 0")

    def test_repair_resets_refined_at_so_the_guide_is_rewritten(self):
        branch = _unchanged_branch()
        self.assertIn("v_reparsed then null", branch)

    def test_unchanged_branch_never_touches_status(self):
        """status 는 AI 게이트(pending·skipped)와 마감 상태다 — unchanged 분기가 덮으면 글이 새어 나간다."""
        branch = _unchanged_branch()
        self.assertNotRegex(branch, r"\bstatus\s*=")

    def test_unchanged_branch_keeps_hash_and_attachment_handling(self):
        branch = _unchanged_branch()
        self.assertIn("attachment_text = case when", branch)
        self.assertIn("attachment_hash = case when", branch)


if __name__ == "__main__":
    unittest.main()
