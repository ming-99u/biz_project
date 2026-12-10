"""기업마당(비즈인포) 지원사업정보 — JSON API.

호출: https://www.bizinfo.go.kr/uss/rss/bizinfoApi.do
  crtfcKey=<기업마당 자체 발급 키>  dataType=json  pageUnit=<1~100>  pageIndex=<1부터>
  searchLclasId=<분야: 01 금융 02 기술 03 인력 04 수출 05 내수 06 창업 07 경영 09 기타>
  hashtags=<지역·키워드, 여러 개는 콤마>

응답(JSON):
  {"jsonArray": [{...}, ...], ...}   각 항목이 공고 하나이고, totCnt 는 전체 건수다.
  인증키가 틀리면 {"reqErr": "..."} 처럼 jsonArray 없이 온다 → ApiError.

항목 필드(2026-11-27 실응답):
  pblancId 공고ID · pblancNm 공고명 · jrsdInsttNm 소관기관 · excInsttNm 수행기관
  trgetNm 지원대상 · reqstBeginEndDe 신청기간 · inqireCo 조회수 · hashtags
  bsnsSumryCn 사업개요(HTML) · reqstMthPapersCn 신청방법 · pblancUrl 상세 URL
  printFlpthNm 본문출력파일 URL · printFileNm 본문출력파일 이름
  refrncNm 문의처 · creatPnttm 등록일시 · updtPnttm 수정일시
  pldirSportRealmLclasCodeNm 분야 · pldirSportRealmMlsfcCodeNm 중분류

특징:
  * 마감되지 않은 공고만 제공된다(공식 안내).
  * 상세 HTML 에 공고문 전문이 없고, 첨부(printFlpthNm)의 HWPX/PDF/HWP 안에 있다
    → attachments.extract_text 로 꺼낸다.
  * 조회수(inqireCo)가 내려오므로 인기 정렬에 쓸 수 있다.
"""

from __future__ import annotations

from typing import Any

from .. import config, enrich, normalize as n
from ..http import ApiError, get_json
from ..models import NormalizedProgram

URL = "https://www.bizinfo.go.kr/uss/rss/bizinfoApi.do"
PAGE_SIZE = 100
CATEGORIES = {
    "01": "금융",
    "02": "기술",
    "03": "인력",
    "04": "수출",
    "05": "내수",
    "06": "창업",
    "07": "경영",
    "09": "기타",
}


class Bizinfo:
    name = "bizinfo"
    label = "기업마당 지원사업"
    page_size = PAGE_SIZE

    def fetch(self, page: int = 1, category: str | None = None, hashtags: str | None = None) -> tuple[list[dict[str, Any]], int]:
        """(항목 목록, 전체 건수). page 는 1부터."""
        params: dict[str, Any] = {
            "crtfcKey": config.require("BIZINFO_API_KEY"),
            "dataType": "json",
            "pageUnit": PAGE_SIZE,
            "pageIndex": max(1, page),
        }
        if category:
            params["searchLclasId"] = category
        if hashtags:
            params["hashtags"] = hashtags
        data = get_json(URL, params)
        if not isinstance(data, dict):
            raise ApiError("기업마당 응답 형식이 예상과 다릅니다(JSON 객체 아님)")
        if "jsonArray" not in data:
            # 인증키 오류는 {"reqErr": "..."} 로 온다. 값 자체는 로그에 남기지 않는다.
            raise ApiError("기업마당 응답에 jsonArray 가 없습니다 — 인증키(BIZINFO_API_KEY)와 파라미터를 확인하세요.")
        items = data.get("jsonArray") or []
        total = n.views(items[0].get("totCnt")) if items else 0
        return items, total

    def to_normalized(self, item: dict[str, Any]) -> NormalizedProgram:
        tags = n.split_hashtags(item.get("hashtags"))
        # 신청기간 — 1년을 넘는 값은 원문 칸이 사업기간을 잘못 적은 것으로 보고 버린다(2026-12-09)
        start, end = n.parse_recruit_period(item.get("reqstBeginEndDe"))
        name = n.clean(item.get("pblancNm"))
        provider = n.clean(item.get("jrsdInsttNm"))
        category = n.clean(item.get("pldirSportRealmLclasCodeNm"))
        attachment_name = n.clean(item.get("printFileNm"))
        attachment_url = n.clean(item.get("printFlpthNm"))
        attachments = [{"name": attachment_name, "url": attachment_url}] if attachment_name and attachment_url else []
        # 지역 — 제목 표시([경북])·소관 광역자치단체를 해시태그보다 먼저 본다(2026-12-09)
        region = n.region_for_notice(name, provider, tags)
        return NormalizedProgram(
            source=self.name,
            source_id=n.clean(item.get("pblancId")),
            name=name,
            url=n.clean(item.get("pblancUrl")),
            category=category,
            subcategory=n.clean(item.get("pldirSportRealmMlsfcCodeNm")),
            # 지역 — 제목 표시([경북])·소관 광역자치단체를 해시태그보다 먼저 본다(2026-12-09)
            region=region,
            provider=provider,
            agency=n.clean(item.get("excInsttNm")),
            contact=n.clean(item.get("refrncNm")),
            target=n.tidy_notice(n.clean(item.get("trgetNm"))),
            # 사업개요·신청방법은 공고문 말투 그대로 온다 — 기호(☞ ※ ㅇ)와 상투 문구를 걷어 낸다(2026-12-02)
            summary=n.tidy_notice(n.html_to_text(item.get("bsnsSumryCn"), limit=800)),
            apply_method=n.tidy_notice(n.html_to_text(item.get("reqstMthPapersCn"), limit=800)),
            apply_start=start,
            apply_end=end,
            status=n.recruit_status(start, end),
            views=n.views(item.get("inqireCo")),
            hashtags=n.tidy_hashtags(tags, region),
            attachments=attachments,
            updated_at=n.clean(item.get("updtPnttm")) or None,
            extra={
                "registered_at": n.clean(item.get("creatPnttm")),
                "category_code": n.clean(item.get("pldirSportRealmLclasCodeNm")),
            },
        )

    def collect(
        self,
        pages: int = 1,
        category: str | None = None,
        *,
        attach_limit: int = 0,
        attach_config: enrich.AttachConfig | None = None,
        progress=None,
    ) -> list[NormalizedProgram]:
        """공고 목록 수집. attach_limit>0 이면 그만큼 첨부 본문까지 내려받아 텍스트를 붙인다."""
        out: list[NormalizedProgram] = []
        seen: set[str] = set()
        for page in range(1, pages + 1):
            items, total = self.fetch(page, category)
            for item in items:
                program = self.to_normalized(item)
                if not program.source_id or program.source_id in seen:
                    continue
                seen.add(program.source_id)
                out.append(program)
            if len(items) < PAGE_SIZE or page * PAGE_SIZE >= total:
                break
        if attach_limit or attach_config:
            enrich.enrich(out, config=attach_config, limit=attach_limit, progress=progress)
        return out
