/**
 * 비즈모아 계산기·금리표 기준값 — 코드 기본값과 DB 덮어쓰기 규칙.
 *
 * 원본은 `web/data/calc-rules.json` 한 곳이다. 파이프라인(`biz-data rules`)도 같은 파일을 읽어
 * Supabase `biz_calc_rules` 에 넣고, 웹은 그 표를 읽어 기본값 위에 덮어쓴다.
 *  - DB 가 비었거나 끊겨도 계산기·금리표는 이 기본값으로 그대로 돈다.
 *  - 병합은 모양이 맞는 칸만 반영한다(배열은 id 가 있으면 id 로, 없으면 순서로 맞춘다).
 *
 * 왜: 정책자금 기준금리·가산금리·한도·상환기간은 분기마다, 소상공인 기준·대환금리는 해마다 바뀐다.
 *     그때마다 코드를 고쳐 배포하지 않아도 되게 한다.
 */
import data from "@/data/calc-rules.json";

export interface PreferentialRule {
  id: string;
  label: string;
  detail: string;
  /** %p */
  rate: number;
}

/** 상품표에서 분기마다 바뀌는 칸만 — 이름·대상·주의 문구는 lib/funds.ts 에 있다 */
export interface FundRateFields {
  id: string;
  /** 적용금리(%) */
  rate: number;
  /** 기준금리(%) — 고정금리 상품은 null */
  baseRate: number | null;
  /** 가산금리(%p) — 고정금리 상품은 null */
  spread: number | null;
  rateType: "변동" | "고정";
  /** 연간 한도(만원) — 확인하지 못했으면 null */
  limitAnnualManwon: number | null;
  limitText: string;
  termText: string;
  repayText: string;
}

export interface FundsRules {
  year: number;
  quarter: number;
  /** 화면 머리글 — "2026년 4분기" */
  quarterLabel: string;
  /** 이 금리표를 적용하기 시작한 날 (YYYY-MM-DD) */
  effectiveFrom: string;
  /** 공식 금리표를 확인한 날 */
  checkedAt: string;
  sourceUrl: string;
  /** 기준금리(%) */
  baseRate: number;
  /** 우대금리 합계 상한(%p) */
  maxPreferentialRate: number;
  preferentials: PreferentialRule[];
  products: FundRateFields[];
  companyLimit: { working: string; withFacility: string; note: string };
}

export interface RepayRules {
  year: number;
  /** 소진공 표준 상환구조 */
  standard: {
    /** 대출기간(년) */
    termYears: number;
    /** 거치기간(년, 기간에 포함) */
    graceYears: number;
    /** 거치 후 분할상환 비율 (0.7 = 70% 분할 · 나머지 만기) */
    splitRatio: number;
    /** 분할 주기(개월) */
    splitIntervalMonths: number;
  };
  /** 일반경영안정자금 연간 한도(만원) */
  generalLimitManwon: number;
  /** 기본 금리로 쓰는 상품 id */
  defaultFundId: string;
  /** 금리 프리셋에 보여 줄 상품 id (순서대로) */
  ratePresetFundIds: string[];
}

export interface RefinanceRules {
  year: number;
  /** 대환대출 금리(%) */
  rate: number;
  /** 화면에 보여 줄 한 줄 설명 */
  note: string;
}

export interface SelfCheckRules {
  year: number;
  /** 일시적경영애로자금 연매출 상한(원) — "1억 400만원 미만" */
  revenueSmallWon: number;
  /** 중·저신용 기준 NCB 점수 상한 */
  creditWeakMax: number;
  /** 청년 기준 나이(만) */
  youthAgeMax: number;
  /** 청년고용연계자금 업력 요건(년 미만) */
  youthHireYearsUnder: number;
  /** 소공인 상시근로자 기준(명 미만) */
  smallMakerEmployeesUnder: number;
  /** 업종별 소상공인 상시근로자 기준(명 미만) */
  employeeLimits: Record<string, number>;
}

export interface CalcRules {
  funds: FundsRules;
  repay: RepayRules;
  refinance: RefinanceRules;
  "self-check": SelfCheckRules;
}

export type CalcRuleSlug = keyof CalcRules;

/** DB(`biz_calc_rules`)에 넣을 수 있는 규칙 slug — 표의 slug 와 1:1 이다 */
export const CALC_RULE_SLUGS: CalcRuleSlug[] = ["funds", "repay", "refinance", "self-check"];

/** 코드 기본값 (= web/data/calc-rules.json) */
export const DEFAULT_CALC_RULES = data as unknown as CalcRules;

/** DB payload(부분 덮어쓰기)를 기본값에 병합한다 */
export function mergeCalcRule<S extends CalcRuleSlug>(slug: S, payload: unknown): CalcRules[S] {
  return mergeShape(DEFAULT_CALC_RULES[slug], payload) as CalcRules[S];
}

/** 기본값 전체에 DB 행들을 차례로 덮어쓴 사본 — 화면·계산에 넘기는 값 */
export function mergeCalcRules(overrides: Partial<Record<string, unknown>> = {}): CalcRules {
  const out: Record<string, unknown> = {};
  for (const slug of CALC_RULE_SLUGS) out[slug] = mergeCalcRule(slug, overrides[slug]);
  return out as unknown as CalcRules;
}

/**
 * 기본값의 모양을 틀 삼아 **있는 칸만** 바꾼다. 타입이 틀린 값·모르는 칸은 버린다.
 * 배열은 항목에 `id` 가 있으면 id 로 짝을 찾아 그 칸만 바꾼다(순서가 달라도 된다).
 * id 가 없으면 같은 자리끼리 바꾸고, 기본값보다 길어져도 새 항목을 만들지 않는다(새 상품은 코드 추가).
 */
function mergeShape<T>(base: T, override: unknown): T {
  if (override === null || override === undefined) return base;
  if (typeof base === "number") {
    return (typeof override === "number" && Number.isFinite(override) ? override : base) as T;
  }
  if (typeof base === "string" || typeof base === "boolean") {
    return (typeof override === typeof base ? override : base) as T;
  }
  if (Array.isArray(base)) {
    if (!Array.isArray(override)) return base;
    const byId = base.length > 0 && base.every((item) => item && typeof item === "object" && "id" in (item as object));
    return base.map((item, i) => {
      if (byId) {
        const id = (item as { id?: unknown }).id;
        const match = override.find((o) => o && typeof o === "object" && (o as { id?: unknown }).id === id);
        return match ? mergeShape(item, match) : item;
      }
      return i < override.length ? mergeShape(item, override[i]) : item;
    }) as T;
  }
  if (base && typeof base === "object") {
    if (typeof override !== "object" || Array.isArray(override)) return base;
    const src = override as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(base as Record<string, unknown>)) {
      out[k] = k in src ? mergeShape(v, src[k]) : v;
    }
    return out as T;
  }
  return base;
}
