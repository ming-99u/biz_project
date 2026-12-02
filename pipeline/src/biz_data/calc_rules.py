"""계산기·금리표 기준값 — web/data/calc-rules.json 을 Supabase biz_calc_rules 에 반영한다.

왜 파이프라인에 두나
  * 기준금리·상품별 금리·한도·상환기간은 분기마다, 소상공인 기준·대환금리는 해마다 바뀐다.
    웹은 그 표를 DB 에서 읽으므로, DB 만 갱신하면 배포 없이 화면이 새 기준으로 계산한다.
  * 사람이 SQL 을 쓰지 않아도 되게, 피클(GitHub Actions)이든 클로드 데스크톱이든 같은 명령으로 갱신한다:
        python -m biz_data rules --dry-run     # 무엇이 들어갈지만 본다
        python -m biz_data rules               # DB 에 반영(멱등)
  * 원본은 저장소의 `web/data/calc-rules.json` 한 곳이다. 웹 기본값도 같은 파일을 읽으므로
    DB 가 비어 있어도 화면은 이 값으로 계산한다.

값을 고치는 법
  1) web/data/calc-rules.json 의 숫자를 고친다(공식 금리표·공고 근거를 verifiedAt 옆에 남긴다).
  2) `python -m biz_data rules` 로 DB 에 넣는다.
  3) 웹은 5분(ISR) 안에 새 값으로 계산한다.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

from .supabase import Supabase, SupabaseError

# 저장소 루트 기준 원본 파일 — pipeline/src/biz_data/calc_rules.py → 루트는 parents[3]
DEFAULT_PATH = Path(__file__).resolve().parents[3] / "web" / "data" / "calc-rules.json"

# biz_calc_rules 에 들어갈 수 있는 slug = 화면/계산기 이름
SLUGS: tuple[str, ...] = ("funds", "repay", "refinance", "self-check")

# payload 에서 DB 로 보내지 않는 칸(설 명문) — "_comment" · "$comment"
SKIP_KEYS = ("_comment", "$comment")


class CalcRulesError(RuntimeError):
    """기준값 파일이 없거나 모양이 틀렸다."""


def load_rules(path: str | Path | None = None) -> dict[str, dict[str, Any]]:
    """기준값 파일을 읽어 slug 별 payload 로 돌려준다(검증 포함)."""
    target = Path(path) if path else DEFAULT_PATH
    try:
        raw = json.loads(target.read_text(encoding="utf-8"))
    except FileNotFoundError as error:
        raise CalcRulesError(f"기준값 파일이 없습니다: {target}") from error
    except json.JSONDecodeError as error:
        raise CalcRulesError(f"기준값 파일이 JSON 이 아닙니다({target}): {error}") from error
    return validate(raw, source=str(target))


def _number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and value >= 0


def validate(raw: Any, *, source: str = "calc-rules.json") -> dict[str, dict[str, Any]]:
    """필수 칸과 타입을 확인한다 — 잘못된 값이 DB 로 들어가 화면 계산이 깨지는 일을 막는다."""
    if not isinstance(raw, dict):
        raise CalcRulesError(f"{source}: 최상위가 객체가 아닙니다")
    out: dict[str, dict[str, Any]] = {}
    for slug in SLUGS:
        body = raw.get(slug)
        if not isinstance(body, dict):
            raise CalcRulesError(f"{source}: '{slug}' 규칙이 없습니다")
        out[slug] = clean(body)

    funds = out["funds"]
    if not _number(funds.get("baseRate")):
        raise CalcRulesError(f"{source}: funds.baseRate 는 0 이상의 숫자여야 합니다")
    if not _number(funds.get("maxPreferentialRate")):
        raise CalcRulesError(f"{source}: funds.maxPreferentialRate 는 0 이상의 숫자여야 합니다")
    if not isinstance(funds.get("year"), int):
        raise CalcRulesError(f"{source}: funds.year 는 정수여야 합니다")
    products = funds.get("products")
    if not isinstance(products, list) or not products:
        raise CalcRulesError(f"{source}: funds.products 가 비었습니다")
    for product in products:
        if not isinstance(product, dict) or not product.get("id"):
            raise CalcRulesError(f"{source}: funds.products 의 항목에는 id 가 있어야 합니다")
        if not _number(product.get("rate")):
            raise CalcRulesError(f"{source}: funds.products[{product['id']}].rate 가 숫자가 아닙니다")

    repay = out["repay"]
    standard = repay.get("standard")
    if not isinstance(standard, dict):
        raise CalcRulesError(f"{source}: repay.standard 가 없습니다")
    for key in ("termYears", "graceYears", "splitRatio", "splitIntervalMonths"):
        if not _number(standard.get(key)):
            raise CalcRulesError(f"{source}: repay.standard.{key} 는 0 이상의 숫자여야 합니다")
    if not _number(repay.get("generalLimitManwon")):
        raise CalcRulesError(f"{source}: repay.generalLimitManwon 은 0 이상의 숫자여야 합니다")

    if not _number(out["refinance"].get("rate")):
        raise CalcRulesError(f"{source}: refinance.rate 는 0 이상의 숫자여야 합니다")

    self_check = out["self-check"]
    for key in ("revenueSmallWon", "creditWeakMax", "youthAgeMax", "smallMakerEmployeesUnder"):
        if not _number(self_check.get(key)):
            raise CalcRulesError(f"{source}: self-check.{key} 는 0 이상의 숫자여야 합니다")
    limits = self_check.get("employeeLimits")
    if not isinstance(limits, dict) or not limits:
        raise CalcRulesError(f"{source}: self-check.employeeLimits 가 비었습니다")
    for key, value in limits.items():
        if not _number(value):
            raise CalcRulesError(f"{source}: self-check.employeeLimits['{key}'] 가 숫자가 아닙니다")
    return out


def clean(body: dict[str, Any]) -> dict[str, Any]:
    """설 명문 키(_comment·$comment)를 걷어낸 payload — DB 에는 계산에 쓰는 칸만 넣는다."""
    return {key: value for key, value in body.items() if key not in SKIP_KEYS}


def merge_payload(base: Any, patch: Any) -> Any:
    """DB 에 있는 payload 위에 새 값을 칸 단위로 덮어쓴다(--merge).

    * 객체는 키 단위로 합친다.
    * 배열은 항목에 `id` 가 있으면 id 로 짝을 찾아 그 항목만 합친다(순서가 달라도 된다).
    * 그 밖의 값은 새 값으로 바꾼다.
    """
    if isinstance(base, dict) and isinstance(patch, dict):
        out = copy.deepcopy(base)
        for key, value in patch.items():
            out[key] = merge_payload(out[key], value) if key in out else copy.deepcopy(value)
        return out
    if isinstance(base, list) and isinstance(patch, list):
        base_ids = [item.get("id") if isinstance(item, dict) else None for item in base]
        if base_ids and all(base_ids):
            out = copy.deepcopy(base)
            by_id = {item.get("id"): item for item in out if isinstance(item, dict)}
            for item in patch:
                if isinstance(item, dict) and item.get("id") in by_id:
                    by_id[item["id"]].update({key: value for key, value in item.items() if key != "id"})
            return out
        return copy.deepcopy(patch)
    return copy.deepcopy(patch)


def sync_rules(
    db: Supabase | None,
    rules: dict[str, dict[str, Any]],
    *,
    merge: bool = False,
    dry_run: bool = False,
) -> list[dict[str, Any]]:
    """slug 별 payload 를 biz_calc_rules 에 upsert 한다. 돌려주는 값: 무엇을 했는지 목록."""
    done: list[dict[str, Any]] = []
    for slug, payload in rules.items():
        body = clean(payload)
        existed = False
        if merge and db is not None:
            row = db.calc_rule(slug)
            if row and isinstance(row.get("payload"), dict):
                body = merge_payload(row["payload"], body)
                existed = True
        entry = {
            "slug": slug,
            "year": body.get("year"),
            "keys": sorted(body.keys()),
            "merged": existed,
            "wrote": False,
        }
        if not dry_run:
            if db is None:
                raise SupabaseError("SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY 가 필요합니다(DB 에 넣으려면)")
            db.upsert_calc_rule(
                slug,
                body,
                effective_from=body.get("effectiveFrom"),
                verified_at=body.get("verifiedAt"),
                source_url=body.get("sourceUrl"),
                note=str(body.get("quarterLabel") or body.get("note") or "") or None,
            )
            entry["wrote"] = True
        done.append(entry)
    return done
