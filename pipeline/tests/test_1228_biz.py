"""2026-12-28 점검 — 스냅샷 활성 글 선제 경량화 · 소상공인 무관 키워드 4개 · 배포 워밍 307 분류.

* 스냅샷 470행 2,009,111B / 여유 240,889B(10.71%) — 신규 22행이 하루에 200KB 를 먹어 내일 30건 상한이면
  상한을 넘길 자리였다. 예산과 무관하게 ① 활성 22행 attachment_text·attachment_meta(약 81KB)
  ② 활성 263행 guide.targets·pitfalls·exclusions(약 298KB)를 먼저 던다 — 실측 -380,047B, 여유 620,936B(27.6%).
  documents(카드 '서류' 배지)·hashtags(무관 공고 판정)·headline·guide_text 는 절대 남긴다.
* selection.py OUT_OF_SCOPE_KEYWORDS: 농산물 건조기 · 저온저장고 · 농촌융복합 · 농업법인 (오늘 skip 2건).
* 배포 워밍(warm)이 RSC 프리페치 원 주소의 정상 307 을 실패로 세던 것 — 리다이렉트 대상이 200 이면 성공.
"""

from __future__ import annotations

import json
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from biz_data import ai_refine, pipeline, selection  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[2]
SNAPSHOT = ROOT / "web" / "data" / "programs.json"


def _row(index: int, status: str, *, end: str) -> dict:
    return {
        "id": f"bizinfo:{status}{index}",
        "name": f"공고 {index}",
        "status": status,
        "apply_end": end,
        "summary": "가" * 250,
        "attachments": [{"name": "공고문.hwp", "url": "https://example.test/a.hwp"}],
        "hashtags": ["소상공인", "자금"],
        "attachment_text": "첨부 본문 " * 80,
        "attachment_meta": [{"ok": True, "chars": 400, "method": "hwpx"}],
        "guide": {
            "headline": "해설",
            "guide_text": "나" * 200,
            "limit_text": "5,000만원",
            "attachment_summary": "첨부 요약 " * 30,
            "targets": ["소상공인"],
            "pitfalls": ["예산 소진 시 조기 마감"] * 3,
            "exclusions": ["휴·폐업 기업"],
            "documents": ["사업자등록증명"],
        },
    }


class ActiveHeavyPreTrimTest(unittest.TestCase):
    def test_active_rows_drop_attachment_text_and_guide_extras_even_with_huge_budget(self):
        rows = [_row(i, "closed", end="2026-01-01") for i in range(2)] + [
            _row(i, "open", end="2099-12-31") for i in range(3)
        ]
        before = ai_refine.snapshot_bytes(rows)
        trimmed, note = ai_refine.trim_snapshot(rows, budget=before * 10)  # 예산 여유가 아주 커도
        self.assertIn("활성 글 첨부 본문 3건 뺌", note)
        self.assertIn("활성 글 해설 부가 칸 3건 뺌", note)

        active = [r for r in trimmed if r["status"] == "open"]
        for row in active:
            self.assertNotIn("attachment_text", row, "활성 행 첨부 본문 제거")
            self.assertNotIn("attachment_meta", row, "활성 행 첨부 추출 정보 제거")
            guide = row["guide"]
            for key in ("targets", "pitfalls", "exclusions"):
                self.assertNotIn(key, guide, f"활성 행 guide.{key} 제거")
            # 반드시 남길 것 — 카드 '서류' 배지·무관 공고 판정·해설 본문·소개문·첨부 목록
            self.assertEqual(guide.get("documents"), ["사업자등록증명"], "카드 '서류' 배지가 읽는 documents 는 남긴다")
            self.assertTrue(guide.get("headline"))
            self.assertTrue(guide.get("guide_text"), "해설 본문은 남긴다")
            self.assertEqual(guide.get("limit_text"), "5,000만원")
            self.assertEqual(row["hashtags"], ["소상공인", "자금"], "무관 공고 판정이 읽는 hashtags 는 남긴다")
            self.assertEqual(row["attachments"][0]["name"], "공고문.hwp", "첨부 목록은 남긴다")
            self.assertEqual(len(row["summary"]), 250, "활성 행 소개문은 그대로 (마감 행만 100자 축약)")
        self.assertLess(ai_refine.snapshot_bytes(trimmed), before)
        self.assertEqual(len(trimmed), len(rows), "행 수는 그대로")
        # 입력 목록은 건드리지 않는다
        self.assertIn("attachment_text", rows[-1])

    def test_closed_rows_keep_their_existing_behavior(self):
        rows = [_row(i, "closed", end="2026-01-01") for i in range(2)]
        trimmed, _note = ai_refine.trim_snapshot(rows, budget=10**9)
        for row in trimmed:
            self.assertNotIn("attachments", row, "마감 행 attachments 제거(12-27)")
            self.assertLessEqual(len(row["summary"]), ai_refine._CLOSED_SUMMARY_CHARS)
            # 2026-12-29: 마감 행 해설 본문은 선제로 던진다 — headline·limit_text·hashtags 는 남는다
            self.assertNotIn("guide_text", row["guide"], "마감 행 guide_text 선제 제거")
            self.assertTrue(row["guide"].get("headline"))
            self.assertEqual(row["hashtags"], ["소상공인", "자금"])


class SnapshotActiveTrimRegressionTest(unittest.TestCase):
    @unittest.skipUnless(SNAPSHOT.exists(), "web/data/programs.json 스냅샷이 없다")
    def test_current_snapshot_keeps_required_fields_and_saves_space(self):
        rows = json.loads(SNAPSHOT.read_text(encoding="utf-8"))
        before = ai_refine.snapshot_bytes(rows)
        # 예산을 아주 크게 두고 사전(pre-trim) 단계만 돌린다 — 데이터가 바뀌어도 성립하는 규칙만 본다
        trimmed, note = ai_refine.trim_snapshot(rows, budget=before * 10)
        after = ai_refine.snapshot_bytes(trimmed)
        self.assertEqual(len(trimmed), len(rows), "행 수 유지")
        # 2026-12-30: ai-snapshot 이 **이미 경량화한** 스냅샷을 저장소에 둔다. 그런 파일은 사전 단계가
        # 뺄 것이 없어 바이트가 그대로다(12-29 스냅샷 1,565,913B → 같음). "줄일 것이 있을 때만 준다"로 본다.
        self.assertLessEqual(after, before, "선제 경량화가 스냅샷을 늘리지는 않는다")
        if before != after:
            self.assertLess(after, before, "선제 경량화로 스냅샷이 줄어든다")
        active = [r for r in trimmed if not pipeline.is_expired(r)]
        self.assertTrue(active, "활성 행이 있어야 한다")
        original = {r["id"]: r for r in rows}
        orig_active = [original[r["id"]] for r in active]
        had_attach_text = sum(1 for r in orig_active if "attachment_text" in r or "attachment_meta" in r)
        had_guide_extra = sum(
            1
            for r in orig_active
            if any(key in (r.get("guide") or {}) for key in ("targets", "pitfalls", "exclusions"))
        )
        for row in active:
            self.assertNotIn("attachment_text", row)
            self.assertNotIn("attachment_meta", row)
            guide = row.get("guide") or {}
            for key in ("targets", "pitfalls", "exclusions"):
                self.assertNotIn(key, guide, f"{row.get('id')} guide.{key}")
            orig_guide = original[row["id"]].get("guide") or {}
            if orig_guide.get("headline"):
                self.assertEqual(guide.get("headline"), orig_guide["headline"], f"{row.get('id')} headline 유지")
            if orig_guide.get("guide_text"):
                self.assertEqual(guide.get("guide_text"), orig_guide["guide_text"], f"{row.get('id')} guide_text 유지")
            orig_docs = orig_guide.get("documents")
            if orig_docs:
                self.assertEqual(guide.get("documents"), orig_docs, f"{row.get('id')} documents 유지")
            if original[row["id"]].get("hashtags"):
                self.assertEqual(row.get("hashtags"), original[row["id"]]["hashtags"], f"{row.get('id')} hashtags 유지")
        self.assertTrue(all(r.get("hashtags") for r in trimmed), "모든 행 hashtags 유지")
        # 오늘 데이터에 해당 행이 있을 때만 — 사전 단계가 실제로 돈 것을 본다
        if had_attach_text:
            self.assertRegex(note, f"활성 글 첨부 본문 {had_attach_text}건 뺌")
        if had_guide_extra:
            self.assertRegex(note, f"활성 글 해설 부가 칸 {had_guide_extra}건 뺌")


class OutOfScopeKeyword1228Test(unittest.TestCase):
    NEW_WORDS = ("농산물 건조기", "저온저장고", "농촌융복합", "농업법인")

    def test_new_keywords_are_out_of_scope(self):
        cases = (
            ("[경남] 산청군 2027년 농산물 건조기 및 저온저장고 지원사업 신청 공고", "농산물 건조기"),
            ("[강원] 2027년 농촌융복합활성화 기능보강지원 사업대상자 선정 공모 공고", "농촌융복합"),
            ("2027년 농업법인 경영컨설팅 지원사업 공고", "농업법인"),
            ("2027년 저온저장고 설치 지원 공고", "저온저장고"),
        )
        for name, topic in cases:
            row = {"name": name, "target": "중소기업", "hashtags": [], "subcategory": ""}
            self.assertEqual(selection.out_of_scope_reason(row), topic, name)
            self.assertTrue(selection.is_out_of_scope(row), name)

    def test_small_business_hint_keeps_notice(self):
        row = {"name": "소상공인 농업법인 판로 지원", "target": "", "hashtags": [], "subcategory": ""}
        self.assertFalse(selection.is_out_of_scope(row))

    def test_web_filter_has_the_same_words(self):
        source = (ROOT / "web" / "lib" / "program-filter.ts").read_text(encoding="utf-8")
        for word in self.NEW_WORDS:
            self.assertIn(f'"{word}"', source, word)
            self.assertIn(word, selection.OUT_OF_SCOPE_KEYWORDS)


if __name__ == "__main__":
    unittest.main()
