"""K-Startup 사업공고 (창업진흥원, 공공데이터포털 15125364).

복지알리미(gov_project)의 어댑터와 같은 구조를 쓴다 — 같은 공공데이터 키(GOV_API_KEY)를 재사용한다.
"""

from __future__ import annotations

from typing import Any

from .. import config, normalize as n
from ..http import ApiError, get_json
from ..models import NormalizedProgram

URL = "https://apis.data.go.kr/B552735/kisedKstartupService01/getAnnouncementInformation01"
PAGE_SIZE = 200

_APPLY = [
    ("aply_mthd_onli_rcpt_istc", "온라인"),
    ("aply_mthd_eml_rcpt_istc", "이메일"),
    ("aply_mthd_vst_rcpt_istc", "방문"),
    ("aply_mthd_pssr_rcpt_istc", "우편"),
    ("aply_mthd_fax_rcpt_istc", "팩스"),
    ("aply_mthd_etc_istc", "기타"),
]


class KStartup:
    name = "kstartup"
    label = "K-Startup 사업공고"
    page_size = PAGE_SIZE

    def fetch(self, page: int = 1, recruit_only: bool = True) -> tuple[list[dict[str, Any]], int]:
        params: dict[str, Any] = {
            "serviceKey": config.require("GOV_API_KEY"),
            "page": max(1, page),
            "perPage": PAGE_SIZE,
            "returnType": "json",
        }
        if recruit_only:
            params["cond[rcrt_prgs_yn::EQ]"] = "Y"
        data = get_json(URL, params)
        if not isinstance(data, dict):
            raise ApiError("K-Startup 응답 형식이 예상과 다릅니다")
        items = data.get("data") or []
        total = n.views(data.get("matchCount") or data.get("totalCount"))
        return items, total

    def to_normalized(self, item: dict[str, Any]) -> NormalizedProgram:
        start = n.ymd(item.get("pbanc_rcpt_bgng_dt"))
        end = n.ymd(item.get("pbanc_rcpt_end_dt"))
        status = n.recruit_status(start, end)
        if item.get("rcrt_prgs_yn") == "N" and status in ("open", "unknown"):
            status = "closed"

        apply_lines = [f"{label}: {n.clean(item[key])}" for key, label in _APPLY if item.get(key)]
        if item.get("biz_aply_url"):
            apply_lines.append(f"신청 페이지: {n.clean(item['biz_aply_url'])}")

        target = "\n".join(
            part
            for part in [
                n.clean(item.get("aply_trgt_ctnt")),
                f"대상 구분: {n.clean(item['aply_trgt'])}" if item.get("aply_trgt") else "",
                f"창업업력: {n.clean(item['biz_enyy'])}" if item.get("biz_enyy") else "",
                f"대상연령: {n.clean(item['biz_trgt_age'])}" if item.get("biz_trgt_age") else "",
            ]
            if part
        )

        return NormalizedProgram(
            source=self.name,
            source_id=n.clean(item.get("pbanc_sn")),
            name=n.clean(item.get("biz_pbanc_nm")),
            url=n.clean(item.get("detl_pg_url")),
            category="창업",
            subcategory=n.clean(item.get("supt_biz_clsfc")),
            region=n.region_from_hashtags([n.clean(item.get("supt_regin"))]),
            provider=n.clean(item.get("pbanc_ntrp_nm")),
            agency=n.clean(item.get("biz_prch_dprt_nm")),
            contact=n.clean(item.get("prch_cnpl_no")),
            target=target,
            summary=n.html_to_text(item.get("pbanc_ctnt"), limit=800),
            apply_method="\n".join(apply_lines),
            apply_start=start,
            apply_end=end,
            status=status,
            views=0,
            hashtags=[tag for tag in {n.clean(item.get("supt_regin")), n.clean(item.get("aply_trgt"))} if tag],
            attachments=[],
            updated_at=None,
            extra={
                "guide_url": n.clean(item.get("biz_gdnc_url")),
                "supervisor": n.clean(item.get("sprv_inst")),
                "integrated_biz": n.clean(item.get("intg_pbanc_biz_nm")),
            },
        )

    def collect(self, pages: int = 1, recruit_only: bool = True) -> list[NormalizedProgram]:
        out: list[NormalizedProgram] = []
        seen: set[str] = set()
        for page in range(1, pages + 1):
            items, total = self.fetch(page, recruit_only)
            for item in items:
                program = self.to_normalized(item)
                if not program.source_id or program.source_id in seen:
                    continue
                seen.add(program.source_id)
                out.append(program)
            if len(items) < PAGE_SIZE or page * PAGE_SIZE >= total:
                break
        return out
