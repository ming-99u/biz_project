"""기업마당 어댑터 — 실제 응답 픽스처(2026-11-27)로 파싱을 검증한다."""

from __future__ import annotations

import json
import pathlib
import sys
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data.http import ApiError  # noqa: E402
from biz_data.sources.bizinfo import Bizinfo  # noqa: E402

FIXTURE = pathlib.Path(__file__).parent / "fixtures" / "bizinfo_sample.json"


def load_items() -> list[dict]:
    return json.loads(FIXTURE.read_text(encoding="utf-8"))["jsonArray"]


class ParseTest(unittest.TestCase):
    def setUp(self):
        self.adapter = Bizinfo()
        self.items = load_items()

    def test_fixture_is_real_shape(self):
        self.assertEqual(len(self.items), 3)
        for item in self.items:
            for field in ("pblancId", "pblancNm", "jrsdInsttNm", "reqstBeginEndDe", "inqireCo", "bsnsSumryCn", "pblancUrl"):
                self.assertIn(field, item)

    def test_maps_all_fields(self):
        program = self.adapter.to_normalized(self.items[0]).to_dict()
        self.assertTrue(program["id"].startswith("bizinfo:PBLN_"))
        self.assertEqual(program["source"], "bizinfo")
        self.assertEqual(program["name"], self.items[0]["pblancNm"].strip())
        self.assertEqual(program["provider"], self.items[0]["jrsdInsttNm"].strip())
        self.assertEqual(program["category"], self.items[0]["pldirSportRealmLclasCodeNm"].strip())
        self.assertGreater(program["views"], 0)
        self.assertIn("https://www.bizinfo.go.kr/sii/siia/selectSIIA200Detail.do", program["url"])
        self.assertTrue(program["summary"])
        self.assertNotIn("<p>", program["summary"])

    def test_attachment_from_print_file(self):
        program = self.adapter.to_normalized(self.items[0])
        self.assertEqual(len(program.attachments), 1)
        self.assertIn("name", program.attachments[0])
        self.assertIn("url", program.attachments[0])

    def test_date_range_parsed(self):
        program = self.adapter.to_normalized(self.items[0])
        self.assertRegex(program.apply_start or "", r"^\d{4}-\d{2}-\d{2}$")
        self.assertRegex(program.apply_end or "", r"^\d{4}-\d{2}-\d{2}$")

    def test_budget_until_notice_has_no_dates(self):
        item = next(i for i in self.items if "예산" in i["reqstBeginEndDe"])
        program = self.adapter.to_normalized(item)
        self.assertIsNone(program.apply_start)
        self.assertIsNone(program.apply_end)

    def test_content_hash_stable_and_sensitive(self):
        first = self.adapter.to_normalized(self.items[0]).content_hash()
        again = self.adapter.to_normalized(self.items[0]).content_hash()
        self.assertEqual(first, again, "같은 공고는 같은 해시여야 한다(멱등 적재)")
        changed = dict(self.items[0])
        changed["pblancNm"] = changed["pblancNm"] + " (변경)"
        self.assertNotEqual(first, self.adapter.to_normalized(changed).content_hash())

    def test_id_is_unique_across_items(self):
        ids = {self.adapter.to_normalized(item).id for item in self.items}
        self.assertEqual(len(ids), len(self.items))


class AttachmentIntegrationTest(unittest.TestCase):
    """수집 단계에서 첨부 본문까지 받는 연동 — 네트워크 없이 enrich 호출만 확인한다."""

    def test_collect_passes_attachment_limit(self):
        page = {"jsonArray": load_items(), "totCnt": 3}
        with mock.patch("biz_data.sources.bizinfo.get_json", side_effect=[page]):
            with mock.patch("biz_data.sources.bizinfo.enrich.enrich") as enrich_mock:
                with mock.patch.dict("os.environ", {"BIZINFO_API_KEY": "k"}):
                    programs = Bizinfo().collect(pages=1, attach_limit=2)
        self.assertEqual(len(programs), 3)
        enrich_mock.assert_called_once()
        self.assertEqual(enrich_mock.call_args.kwargs.get("limit"), 2)

    def test_no_attachment_download_without_limit(self):
        page = {"jsonArray": load_items(), "totCnt": 3}
        with mock.patch("biz_data.sources.bizinfo.get_json", side_effect=[page]):
            with mock.patch("biz_data.sources.bizinfo.enrich.enrich") as enrich_mock:
                with mock.patch.dict("os.environ", {"BIZINFO_API_KEY": "k"}):
                    Bizinfo().collect(pages=1)
        enrich_mock.assert_not_called()

    def test_dict_contains_attachment_fields(self):
        item = load_items()[0]
        data = Bizinfo().to_normalized(item).to_dict()
        self.assertEqual(data["attachment_text"], "")
        self.assertEqual(data["attachment_meta"], [])
        self.assertEqual(data["attachment_hash"], "")
        self.assertTrue(data["content_hash"])

    def test_attachment_hash_tracks_text(self):
        program = Bizinfo().to_normalized(load_items()[0])
        empty = program.attachment_hash()
        program.attachment_text = "업체당 최대 5,000만원"
        filled = program.attachment_hash()
        self.assertEqual(empty, "")
        self.assertNotEqual(filled, "")
        program.attachment_text = "업체당 최대 5,000만원 (수정)"
        self.assertNotEqual(filled, program.attachment_hash())


class FetchTest(unittest.TestCase):
    def test_missing_json_array_raises_without_leaking_key(self):
        with mock.patch("biz_data.sources.bizinfo.get_json", return_value={"reqErr": "인증키 오류"}):
            with mock.patch.dict("os.environ", {"BIZINFO_API_KEY": "SECRETKEY"}):
                with self.assertRaises(ApiError) as ctx:
                    Bizinfo().fetch(1)
        self.assertNotIn("SECRETKEY", str(ctx.exception))

    def test_missing_key_raises(self):
        with mock.patch.dict("os.environ", {"BIZINFO_API_KEY": ""}):
            with self.assertRaises(RuntimeError) as ctx:
                Bizinfo().fetch(1)
        self.assertIn("BIZINFO_API_KEY", str(ctx.exception))

    def test_paging_stops_when_short_page(self):
        adapter = Bizinfo()
        page_one = {"jsonArray": load_items(), "totCnt": 3}
        with mock.patch("biz_data.sources.bizinfo.get_json", side_effect=[page_one]) as mocked:
            with mock.patch.dict("os.environ", {"BIZINFO_API_KEY": "k"}):
                programs = adapter.collect(pages=3)
        self.assertEqual(len(programs), 3)
        self.assertEqual(mocked.call_count, 1, "3건(페이지 크기 미만)이면 다음 페이지를 부르지 않는다")


if __name__ == "__main__":
    unittest.main()
