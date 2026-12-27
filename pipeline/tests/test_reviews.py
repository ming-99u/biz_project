"""웹 후기 규격·게시판 글 — 규칙 7항(1인칭·1후기=1글·'웹 후기' 라벨)이 코드대로 도는지."""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import pipeline, refine, reviews


def review(**overrides):
    base = {
        "summary": "시설개선 자금을 신청했는데 서류 세 개만 내면 됐어요. 열흘쯤 뒤에 입금됐습니다.",
        "headline": "서류 세 개, 열흘 만에 입금",
        "site": "네이버 블로그",
        "url": "https://blog.naver.com/example/1",
        "date": "2026-11",
    }
    base.update(overrides)
    return base


class VoiceTest(unittest.TestCase):
    def test_rejects_third_person_and_reports(self):
        self.assertIn("3인칭", reviews.review_text_problem("난자를 냉동한 미혼 여성의 이야기예요"))
        self.assertIn("3인칭", reviews.review_text_problem("보건소에서 2주 걸린다고 해요"))
        self.assertIn("3인칭", reviews.review_text_problem("지원받은 분은 이렇게 하셨어요"))
        self.assertIn("출처", reviews.review_text_problem("https://blog.naver.com/x 글쓴이가 적었어요"))

    def test_accepts_first_person(self):
        self.assertIsNone(reviews.review_text_problem("저는 화요일에 신청해서 금요일에 승인 문자를 받았어요."))
        self.assertIsNone(reviews.review_text_problem("서류는 사업자등록증만 챙기면 됨."))


class CleanReviewsTest(unittest.TestCase):
    def test_keeps_valid_review(self):
        items, errors = reviews.clean_reviews([review()], name="시설자금")
        self.assertEqual(errors, [])
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["headline"], "서류 세 개, 열흘 만에 입금")
        self.assertEqual(items[0]["date"], "2026-11")

    def test_limits_and_required_fields(self):
        items, errors = reviews.clean_reviews(
            [
                review(summary="가" * 701),
                review(headline="나" * 51, url="https://a.test/2"),
                review(site="", url="https://a.test/3"),
                review(url="http://a.test/4"),
                review(date="2026년 11월", url="https://a.test/5"),
            ]
        )
        self.assertEqual(items, [])
        self.assertEqual(len(errors), 5)

    def test_third_person_rejected(self):
        items, errors = reviews.clean_reviews([review(summary="유방 치료를 앞두고 난자를 냉동한 분의 이야기예요")])
        self.assertEqual(items, [])
        self.assertTrue(any("3인칭" in e for e in errors))

    def test_headline_required_after_rule_date(self):
        old = review(headline="")
        items, errors = reviews.clean_reviews([old], checked="2026-11-25")
        self.assertEqual(len(items), 1, "옛 날짜로 이어 쓰는 저장은 그대로 통과한다")
        items, errors = reviews.clean_reviews([old], checked="2026-12-01")
        self.assertEqual(items, [])
        self.assertTrue(any("headline" in e for e in errors))

    def test_same_url_once(self):
        items, errors = reviews.clean_reviews(
            [review(), review(summary="다른 경험", headline="다른 제목")]
        )
        self.assertEqual(len(items), 1)
        self.assertTrue(any("같은 원문" in e for e in errors))


class CommunityPostTest(unittest.TestCase):
    def test_one_post_per_review(self):
        guide = {
            "reviews": [
                review(),
                review(
                    summary="온라인으로만 신청했어요. 반려 없이 한 번에 통과됐습니다.",
                    headline="온라인 신청 한 번에 통과",
                    url="https://blog.naver.com/example/2",
                ),
            ]
        }
        posts = reviews.community_review_posts(guide, "시설자금")
        self.assertEqual(len(posts), 2)
        self.assertEqual(posts[0]["title"], "서류 세 개, 열흘 만에 입금")
        self.assertEqual(posts[0]["content"], guide["reviews"][0]["summary"])
        self.assertNotEqual(posts[0]["source_key"], posts[1]["source_key"])
        self.assertEqual(len(posts[0]["source_key"]), 16)

    def test_title_falls_back_to_first_sentence(self):
        posts = reviews.community_review_posts(
            {"reviews": [review(headline="", summary="지원금이 나왔어요. 신청은 금방 끝났습니다.")]}
        )
        self.assertEqual(posts[0]["title"], "지원금이 나왔어요")

    def test_skips_review_without_url(self):
        self.assertEqual(reviews.community_review_posts({"reviews": [review(url="")]}), [])


class RecollectTest(unittest.TestCase):
    def test_old_review_without_headline(self):
        self.assertTrue(reviews.reviews_need_recollect({"reviews": [review(headline="")]}))
        self.assertFalse(reviews.reviews_need_recollect({"reviews": [review()]}))
        self.assertFalse(reviews.reviews_need_recollect({"reviews": []}))
        self.assertFalse(reviews.reviews_need_recollect(None))


class PlanTest(unittest.TestCase):
    def test_create_update_unchanged_hide_duplicate(self):
        desired = reviews.community_review_posts(
            {"reviews": [review(), review(summary="두 번째", headline="두 번째", url="https://blog.naver.com/x/2")]}
        )
        # 첫 후기는 그대로 있는 글, 두 번째는 없는 글
        existing = [
            {
                "id": "p1",
                "source_key": desired[0]["source_key"],
                "title": desired[0]["title"],
                "content": desired[0]["content"],
                "author_label": "웹 후기",
                "is_hidden": False,
            },
            {"id": "old", "source_key": None, "title": "옛 글", "content": "옛 내용", "author_label": "익명", "is_hidden": False},
        ]
        plan = reviews.plan_review_posts(existing, desired)
        self.assertEqual(plan["unchanged"], 1)
        self.assertEqual(plan["create"], [], "키 없는 옛 글을 남는 후기에 물려준다")
        self.assertEqual(plan["update"][0][0], "old")
        self.assertEqual(plan["update"][0][1]["source_key"], desired[1]["source_key"])
        self.assertEqual(plan["hide"], [], "옛 글이 남는 후기에 쓰였으니 숨기지 않는다")

    def test_legacy_post_adopted(self):
        desired = reviews.community_review_posts({"reviews": [review()]})
        existing = [{"id": "old", "source_key": None, "title": "옛 제목", "content": "옛 내용", "author_label": "익명", "is_hidden": False}]
        plan = reviews.plan_review_posts(existing, desired)
        self.assertEqual(plan["create"], [])
        self.assertEqual(plan["update"][0][0], "old", "글 id 를 유지해 댓글이 남는다")

    def test_duplicate_of_other_program(self):
        desired = reviews.community_review_posts({"reviews": [review()]})
        plan = reviews.plan_review_posts([], desired, taken={desired[0]["source_key"]})
        self.assertEqual(plan["duplicate"], 1)
        self.assertEqual(plan["create"], [])


class PatchTest(unittest.TestCase):
    def test_set_with_expect(self):
        guide = {"limit_text": "5,000만원", "reviews": [review()]}
        updated, changed = reviews.apply_review_patch(
            guide,
            [{"url": review()["url"], "expect": review()["summary"], "set": "저는 온라인으로 넣었고 사흘 만에 답을 받았어요."}],
        )
        self.assertEqual(changed, 1)
        self.assertEqual(updated["reviews"][0]["summary"], "저는 온라인으로 넣었고 사흘 만에 답을 받았어요.")
        self.assertEqual(updated["limit_text"], "5,000만원", "다른 칸은 그대로")

    def test_expect_mismatch_does_not_write(self):
        with self.assertRaises(reviews.ReviewPatchError):
            reviews.apply_review_patch({"reviews": [review()]}, [{"url": review()["url"], "expect": "다른 문장", "set": "새 문장"}])


class _FakeDb:
    def __init__(self, existing=None, taken=None, fail=False):
        self.existing = existing or {}
        self.taken = taken or set()
        self.fail = fail
        self.created = []
        self.updated = []
        self.hidden = []

    def community_summary_rows(self, program_id):
        if self.fail:
            raise RuntimeError("column source_key does not exist")
        return list(self.existing.get(program_id, []))

    def community_summary_keys_elsewhere(self, keys, program_id):
        return set(self.taken)

    def community_summary_insert(self, program_id, post, *, program_name=None, program_slug=None):
        self.created.append((program_id, post["source_key"]))

    def community_summary_update(self, post_id, post):
        self.updated.append((post_id, post["source_key"]))

    def community_summary_hide(self, post_id):
        self.hidden.append(post_id)


class SyncTest(unittest.TestCase):
    def test_sync_creates_posts(self):
        db = _FakeDb()
        result = reviews.sync_community_summary("bizinfo:A", {"reviews": [review()]}, "시설자금", "bizinfo:A", db=db)
        self.assertEqual(result["action"], "created")
        self.assertEqual(result["created"], 1)
        self.assertEqual(db.created[0][0], "bizinfo:A")

    def test_sync_reports_missing_migration(self):
        result = reviews.sync_community_summary("bizinfo:A", {"reviews": [review()]}, "시설자금", None, db=_FakeDb(fail=True))
        self.assertIn("003_biz_community_web_reviews.sql", result["skipped"])

    def test_sync_hides_removed_review(self):
        db = _FakeDb(existing={"bizinfo:A": [{"id": "old", "source_key": "k" * 16, "title": "옛", "content": "옛", "is_hidden": False, "author_label": "웹 후기"}]})
        result = reviews.sync_community_summary("bizinfo:A", {"reviews": []}, "시설자금", None, db=db)
        self.assertEqual(result["action"], "hidden")
        self.assertEqual(db.hidden, ["old"])


class GuideKeepsReviewsTest(unittest.TestCase):
    def test_rebuild_keeps_valid_reviews_and_drops_bad(self):
        program = {
            "name": "소상공인 시설개선 자금",
            "summary": "노후 시설 교체 비용을 지원합니다.",
            "attachment_text": "지원내용\n○ 업체당 최대 5,000만원\n",
            "guide": {
                "reviews": [review(), review(summary="…여성의 이야기예요", url="https://blog.naver.com/x/9")],
                "reviews_checked": "2026-11-25",
            },
        }
        guide = refine.build_guide(program)
        self.assertEqual(len(guide["reviews"]), 1)
        self.assertEqual(guide["reviews"][0]["headline"], "서류 세 개, 열흘 만에 입금")
        self.assertEqual(guide["reviews_checked"], "2026-11-25")
        self.assertTrue(guide["review_errors"], "못 쓴 후기는 사유를 남긴다")

    def test_export_marks_recollect(self):
        row = {
            "id": "bizinfo:A",
            "source": "bizinfo",
            "source_id": "A",
            "status": "open",
            "guide": {"headline": "요약", "reviews": [review(headline="")], "quality": {"ok": True}},
        }
        picked = pipeline.export_pending([row], only_missing=False)
        self.assertEqual(len(picked), 1)
        self.assertIn("옛 기준 후기", picked[0]["reviews_recollect"])


class ApplySyncTest(unittest.TestCase):
    def test_apply_refined_syncs_posts(self):
        class Db(_FakeDb):
            def program_states(self, ids=None):
                return [{"id": item, "status": "open"} for item in ids or []]

            def count_created_since(self, since):
                return 0

            def upsert_program(self, payload):
                return "updated"

            def apply_refined(self, payload):
                return "applied"

        db = Db()
        row = {
            "id": "bizinfo:A",
            "name": "시설자금",
            "content_hash": "h",
            "attachment_hash": "a",
            # 공개 게이트: 검증(quality)을 통과한 해설만 DB 에 쓴다
            "guide": {"reviews": [review()], "quality": {"ok": True, "problems": []}},
        }
        counts = pipeline.apply_refined([row], db)
        self.assertEqual(counts["refined"], 1)
        self.assertEqual(counts["posts_created"], 1)


if __name__ == "__main__":
    unittest.main()
