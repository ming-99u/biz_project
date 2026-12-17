"""소상공인 무관 공고 선별 — 실제 기업마당 공고 제목·대상으로 확인한다."""

from __future__ import annotations

import unittest

from biz_data import selection
from biz_data.models import NormalizedProgram


def program(name: str, target: str = "", hashtags: list[str] | None = None) -> NormalizedProgram:
    return NormalizedProgram(
        source="bizinfo",
        source_id="1",
        name=name,
        url="https://example.com",
        target=target,
        hashtags=hashtags or [],
    )


class SelectionTest(unittest.TestCase):
    def test_farm_and_fishery_notices_are_dropped(self) -> None:
        # 2026-12-04 스냅샷에서 실제로 목록에 섞여 있던 공고들
        for name in (
            "[경기] 화성시 2027년 유기질비료 지원사업 추가ㆍ변경 신청 공고",
            "[전남광주] 보성군 2027년 청년어촌정착 지원사업 신청 공고",
            "[부산] 서구 2027년 수산자원보호 직불제 사업 신청안내 공고",
            "2027년 충북 청년농업인 스마트팜 창업 지원사업 공모",
            "2027년 AI데이터센터 서비스 이용자 정기모집(1트랙) 공고",
            # 2026-12-04 배포 뒤 라이브 목록에 남아 있던 공고 — '농수산'이 낱말 목록에 없었다
            "[전남광주] 구례군 2026년 농수산 수출 특화품목 직불금 지원사업 공고",
        ):
            self.assertTrue(selection.is_out_of_scope(program(name)), name)

    def test_small_business_notices_are_kept(self) -> None:
        # 소상공인을 가리키는 낱말이 하나라도 있으면 남긴다
        for name, target in (
            ("2026년 소상공인 정책자금 융자사업 공고", "소상공인"),
            ("[경기] 소상공인 냉방비 지원", "관내 소상공인"),
            ("전통시장 온누리상품권 가맹점 모집", "전통시장 상인"),
            ("2026년 중소기업 기술나눔 공고", "중소기업"),
            ("2027년 농촌창업 아이디어 공모", "농촌 창업 소상공인"),
        ):
            self.assertFalse(selection.is_out_of_scope(program(name, target)), name)

    def test_broad_words_alone_do_not_drop(self) -> None:
        # '연구기관'·'농촌' 같은 넓은 낱말은 목록에 넣지 않는다 — 중소기업 공고를 지우면 안 된다
        self.assertFalse(selection.is_out_of_scope(program("2026년 공공연구기관 기술나눔", "중소기업")))
        self.assertFalse(selection.is_out_of_scope(program("2026년 K-푸드 콜드풀링 시범사업", "식품 제조업체")))

    def test_farm_only_notices_dropped_2026_12_17(self) -> None:
        # 2026-12-17 점검 — 시군별 농업 단독 공고가 목록에 남아 있었다(소상공인 언급 0)
        for name in (
            "[경남] 산청군 2027년 청년창업농 맞춤형 지원사업 신청 공고",
            "[전남광주] 2027년 원예특작분야 사업신청ㆍ접수 공고",
            "[경남] 함안군 2027년 과수 고품질 시설현대화사업 신청 공고",
            "[경남] 진주시 농업기금 융자 특별지원 계획 공고",
        ):
            self.assertTrue(selection.is_out_of_scope(program(name, "농업인")), name)
        # 점포·사업장이 대상이라는 말이 함께 있으면 그대로 둔다
        self.assertFalse(
            selection.is_out_of_scope(program("청년창업농 점포 개선 지원", "소상공인")),
            "소상공인 언급이 있으면 남긴다",
        )

    def test_split_returns_reason(self) -> None:
        kept, dropped = selection.split_by_scope(
            [program("유기질비료 지원"), program("소상공인 점포환경 개선")]
        )
        self.assertEqual(len(kept), 1)
        self.assertEqual(len(dropped), 1)
        self.assertEqual(dropped[0][1], "유기질비료")


if __name__ == "__main__":
    unittest.main()
