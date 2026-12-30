"""2026-12-30 점검 — 비즈모아 수정 3건 (마감 시각 · 서류 칸 · 기간 한 줄).

* `deadline_time` 누락 6건(128582·128583·128581·128571·128579·128570) — 해설이 `2027년 1월 15일 17시까지`
  처럼 마감일과 시각을 함께 적었는데 카드 기간에 시각이 안 붙었다. 공고문 원문에서 읽는 규칙
  (`refine._find_deadline_time`)은 `:` 가 있는 줄만, `17시까지` 는 `마감` 이 있는 줄에서만 읽어
  `(신청·접수기간) … 17시까지` 줄을 놓친다. `ai_refine._tidy_guide` 가 해설·서류 칸의 시각을 옮긴다.
* 128568 — 서류 체크리스트 2~4번이 `신청·접수:`·`공고 확인:`·`문의:` 줄이었다.
* 128552 — `apply_note` 가 `12:00 마감 · 12:00 마감`.
"""

from __future__ import annotations

import datetime as dt
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import ai_refine, pipeline, source  # noqa: E402

# 128582 — 신청·접수기간 줄에 `17시까지` (줄에 `:` 가 없어 원문 규칙이 놓친 모양)
NOTICE_128582 = """[2027년 수출지원기반활용사업 참여기업 1차 모집 공고.pdf]
중소벤처기업부 공고 제2026-700호
1. 사업 개요
□ (사업목적) 내수 및 수출 중소기업에게 디자인 개발, 홍보·광고, 바이어 발굴 등 수출서비스를 지원합니다.
□ (지원한도) 기업당 연 50~120백만원(수출실적별 상이, 보조율 40~80%)
2. 신청기간
□ (신청·접수기간) ’26. 12. 30(수) ~ ‘27. 1. 15(금) 17시까지
□ (신청방법) 고비즈코리아 누리집에서 온라인 신청
"""


def _receipts(program_id: str, text: str) -> list[str]:
    return [part["receipt"] for part in source.parts(program_id, text)]


class _FakeDb:
    """`ai_refine.apply` 가 부르는 최소 인터페이스 — 반영 결과만 본다."""

    def __init__(self, row: dict):
        self.rows = {row["id"]: dict(row)}
        self.applied: list[dict] = []

    def programs_by_ids(self, ids):
        return [dict(self.rows[i]) for i in ids if i in self.rows]

    def sources_by_ids(self, ids):
        return []

    def apply_refined(self, payload):
        row = self.rows.get(payload["id"])
        if row is None or payload.get("content_hash") != row.get("content_hash"):
            return "stale"
        row["guide"] = payload["guide"]
        row["extra"] = payload.get("extra") or row.get("extra")
        self.applied.append(payload)
        return "applied"

    def patch_program(self, program_id, fields, *, content_hash):
        row = self.rows.get(program_id)
        if row is None or row.get("content_hash") != content_hash:
            return False
        row.update(fields)
        return True


def _row(program_id: str, notice: str, **extra) -> dict:
    return {
        "id": program_id,
        "source": "bizinfo",
        "source_id": program_id.split(":")[-1],
        "status": "pending",
        "name": "2027년 수출지원기반활용사업 참여기업 1차 모집 공고",
        "summary": "수출바우처로 디자인·홍보·전시회 참가를 지원합니다.",
        "apply_start": "2026-12-30",
        "apply_end": "2027-01-15",
        "content_hash": "h1",
        "attachment_hash": "a1",
        "attachment_text": notice,
        "guide": {},
        **extra,
    }


def _item(program_id: str, notice: str, **guide) -> dict:
    written = {
        "headline": "수출 준비 소상공인에게 바우처로 수출서비스 이용을 지원해요",
        "limit_text": "기업당 연 50~120백만원",
        "targets": ["수출을 준비하는 중소기업"],
        "documents": ["사업신청서", "사업자등록증명원"],
    }
    written.update(guide)
    return {"id": program_id, "content_hash": "h1", "receipts": _receipts(program_id, notice), "guide": written}


class DeadlineTimeFromProseTest(unittest.TestCase):
    """해설이 마감일과 함께 적은 시각을 deadline_time 으로 옮긴다 (오늘 누락 6건 유형)."""

    def test_korean_hour_after_end_date(self):
        guide = {
            "apply_end": "2027-01-15",
            "guide_text": "2026년 12월 30일부터 2027년 1월 15일 17시까지 고비즈코리아에서 신청하고, 서류검토를 거쳐요.",
        }
        self.assertEqual(ai_refine.deadline_time_from_prose(guide), "17:00")

    def test_clock_until_after_end_date(self):
        guide = {"apply_end": "2027-01-20", "guide_text": "2027년 1월 20일 18:00까지 시군 농정부서에 내면 돼요."}
        self.assertEqual(ai_refine.deadline_time_from_prose(guide), "18:00")

    def test_clock_way_variants(self):
        cases = (
            ("2027-01-21", "2027년 1월 21일 18시까지 사업별 담당자 이메일로 신청해요.", "18:00"),
            ("2027-01-04", "2027. 1. 4.(월) 17시까지 부천산업진흥원 홈페이지에서 신청해요.", "17:00"),
            ("2027-01-15", "접수는 2027-01-15 17:00 에 마감해요.", "17:00"),
            ("2027-01-15", "모집기간: ’26. 12. 28.(월) ~ ’27. 1. 15.(금) 18:00", "18:00"),
        )
        for end, text, want in cases:
            self.assertEqual(ai_refine.deadline_time_from_prose({"apply_end": end, "guide_text": text}), want, text)

    def test_time_not_tied_to_the_end_date_is_ignored(self):
        guide = {
            "apply_end": "2027-01-15",
            "guide_text": "상담은 평일 09:00 ~ 18:00 에 받아요. 1월 15일까지 신청하세요.",
        }
        self.assertEqual(ai_refine.deadline_time_from_prose(guide), "", "마감일과 붙어 있지 않은 운영 시간은 마감이 아니다")

    def test_other_date_is_ignored(self):
        guide = {"apply_end": "2027-01-15", "guide_text": "설명회는 2027년 1월 8일 14시까지 신청을 받아요."}
        self.assertEqual(ai_refine.deadline_time_from_prose(guide), "")

    def test_apply_writes_deadline_time_into_guide_and_extra(self):
        notice = NOTICE_128582
        program_id = "bizinfo:PBLN_000000000128582"
        db = _FakeDb(_row(program_id, notice))
        item = _item(
            program_id,
            notice,
            guide_text="2026년 12월 30일부터 2027년 1월 15일 17시까지 고비즈코리아에서 신청해요.",
        )
        report = ai_refine.apply(db, {"items": [item]}, now=dt.datetime(2026, 12, 30, tzinfo=dt.timezone.utc))
        self.assertEqual(report["rejected"], [])
        row = db.rows[program_id]
        self.assertEqual(row["guide"]["deadline_time"], "17:00")
        # 목록·API 는 guide 없이 extra.deadline_time 을 읽는다 — 스냅샷을 만들 때 해설에서 옮긴다
        pipeline.attach_deadline_time(row, row["guide"])
        self.assertEqual((row.get("extra") or {}).get("deadline_time"), "17:00")

    def test_filled_deadline_time_is_not_overwritten(self):
        guide = {"apply_end": "2027-01-28", "deadline_time": "12:00", "guide_text": "2027년 1월 28일 16:00까지 내면 돼요."}
        ai_refine._tidy_guide(guide)
        self.assertEqual(guide["deadline_time"], "12:00")


class DocumentsApplyLineTest(unittest.TestCase):
    """서류 칸은 '무엇을 내야 하나'만 담는다 — 신청 안내 줄은 apply_points 로 뺀다 (128568)."""

    def test_apply_lines_are_moved_out(self):
        guide = {
            "documents": [
                "사업별 개별 공고의 제출서류 확인",
                "신청·접수: 소상공인24(www.sbiz24.kr) 또는 사업별 안내창구",
                "공고 확인: 중소벤처기업부(www.mss.go.kr), 소상공인시장진흥공단(www.semas.or.kr)",
                "문의: 국번없이 1357",
            ]
        }
        moved = ai_refine.split_apply_lines(guide)
        self.assertEqual(len(moved), 3)
        self.assertEqual(guide["documents"], ["사업별 개별 공고의 제출서류 확인"])
        self.assertIn("문의: 국번없이 1357", guide["apply_points"])
        self.assertNotIn("신청·접수: 소상공인24(www.sbiz24.kr) 또는 사업별 안내창구", guide["documents"])

    def test_genuine_documents_are_kept(self):
        docs = ["사업신청서, 신용정보조회 및 정보제공 동의서", "국세·지방세 완납증명서", "제출처 확인서"]
        guide = {"documents": list(docs)}
        ai_refine.split_apply_lines(guide)
        self.assertEqual(guide["documents"], docs)
        self.assertNotIn("apply_points", guide)

    def test_all_apply_lines_leave_documents_untouched(self):
        # 서류 목록이 그 줄들뿐이면 서류 칸이 비어 공개 검사에서 반려된다 — 그때는 손대지 않는다
        guide = {"documents": ["신청: 누리집", "문의: 1357"]}
        ai_refine.split_apply_lines(guide)
        self.assertEqual(guide["documents"], ["신청: 누리집", "문의: 1357"])
        self.assertNotIn("apply_points", guide)


class ApplyNoteDedupeTest(unittest.TestCase):
    def test_same_fragment_is_collapsed(self):
        guide = {"apply_note": "12:00 마감 · 12:00 마감"}
        ai_refine.dedupe_apply_note(guide)
        self.assertEqual(guide["apply_note"], "12:00 마감")

    def test_round_note_is_kept(self):
        note = "1회차 1.11~1.20 · 2회차 4.5~4.9 · 3회차 6.7~6.11"
        guide = {"apply_note": note}
        ai_refine.dedupe_apply_note(guide)
        self.assertEqual(guide["apply_note"], note)

    def test_note_without_separator_is_untouched(self):
        guide = {"apply_note": "예산 소진 시까지(선착순)"}
        ai_refine.dedupe_apply_note(guide)
        self.assertEqual(guide["apply_note"], "예산 소진 시까지(선착순)")


if __name__ == "__main__":
    unittest.main()
