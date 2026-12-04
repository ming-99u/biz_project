/**
 * 소상공인 정책자금 상품 데이터 — 2026년 4분기 소진공 금리표.
 *
 * 출처: 소상공인시장진흥공단 «소상공인정책자금» 금리안내
 *   https://semas.or.kr/web/SUP01/SUP0103/SUP010301.kmdc
 *   ('26.10.06부터 적용 / 확인 2026-11-27)
 *
 * 공식 금리표의 "현재 사업" 표는 18줄이다(직접대출 10 · 대리대출 8).
 * 거제·통영 호우피해 자금은 직접대출 1.50% / 대리대출 1.40% 두 줄로 나뉜다.
 * 표에 "(사업종료)"로 표시된 과거 자금은 싣지 않는다.
 *
 * 한도·기간은 「2026년 소상공인 정책자금 융자사업」 공고를 따른다.
 *  - 기업당 한도: 운전자금 5억원 이내(시설자금 포함 10억원 이내), 긴급경영안정자금은 별도
 *  - 일반경영안정자금: 연 7,000만원, 5년 이내(거치 2년 포함)
 *  - 확인하지 못한 자금의 연간 한도는 비워 두고 화면에서 "공고 확인"으로 표시한다(추측값을 넣지 않는다).
 *
 * 금리는 분기마다 바뀐다. 새 분기 금리표가 나오면 이 파일만 고치고 FUNDS_EFFECTIVE_FROM 을 함께 바꾼다.
 */
import { FUNDS_EFFECTIVE_FROM, FUNDS_QUARTER, FUNDS_SOURCE_URL } from "./site";
import { DEFAULT_CALC_RULES, type FundsRules } from "./calc-rules";
import { FUND_TERMS } from "./fund-terms";

export type FundChannel = "직접대출" | "대리대출";
export type FundGroup = "성장기반자금" | "일반경영안정자금" | "특별경영안정자금";

export interface FundProduct {
  /** 주소·코드에 쓰는 고정 id */
  id: string;
  name: string;
  channel: FundChannel;
  group: FundGroup;
  /** 기준금리(%) — 고정금리 상품은 null */
  baseRate: number | null;
  /** 가산금리(%p) — 고정금리 상품은 null */
  spread: number | null;
  /** 적용금리(%) */
  rate: number;
  rateType: "변동" | "고정";
  /** 연간 대출한도(만원). 확인하지 못했으면 null */
  limitAnnualManwon: number | null;
  /** 한도 표시 문구 */
  limitText: string;
  /** 대출기간 표시 문구 */
  termText: string;
  /** 상환방식 표시 문구 */
  repayText: string;
  /** 신청 대상 (공식 안내 요약) */
  target: string;
  /** 우대금리(최대 0.8%p) 적용 대상인지 — 고정금리 상품은 우대 없음 */
  prefersApplicable: boolean;
  /** 화면에 함께 보여 줄 주의 문구 */
  note?: string;
  /** 특수자금(재해·호우피해·장애인·홈플러스피해) — 금리표 첫 화면에서는 뒤로 빼고 탭으로 나눈다 */
  special?: boolean;
  /** 한도 문구 아래에 붙는 한 줄 — 왜 이 한도인지 (lib/fund-terms.ts) */
  limitNote?: string;
}

export const FUNDS_QUARTER_LABEL = `${FUNDS_QUARTER} 기준금리 ${DEFAULT_CALC_RULES.funds.baseRate}%`;
export const FUNDS_CHECKED = DEFAULT_CALC_RULES.funds.checkedAt;
export const FUNDS_SOURCE = FUNDS_SOURCE_URL;
export { FUNDS_EFFECTIVE_FROM };

/** 기준금리 — 기본값은 web/data/calc-rules.json, 화면은 DB 규칙(fundsWithRules)을 쓴다 */
export const BASE_RATE = DEFAULT_CALC_RULES.funds.baseRate;

/** 기업당 한도 (공고 공통사항) */
export const COMPANY_LIMIT = DEFAULT_CALC_RULES.funds.companyLimit;

/** 우대금리 5유형 — 합계 최대 0.8%p, 같은 유형은 한 번만, 고정금리 상품에는 적용되지 않는다 */
export const PREFERENTIALS = DEFAULT_CALC_RULES.funds.preferentials;

export const MAX_PREFERENTIAL_RATE = DEFAULT_CALC_RULES.funds.maxPreferentialRate;

/**
 * 상품 기본값 — 이름·대상·금리. 한도·기간·특수자금 표시는 lib/fund-terms.ts 의 공고문 값으로 채운다
 * (2026-12-04: 36칸 중 33칸이 "공고 확인"이던 것을 공고 제2026-616호 표에서 채웠다).
 */
const FUND_BASE: FundProduct[] = [
  // ── 직접대출 ──────────────────────────────────────────────
  {
    id: "innovation-growth",
    name: "혁신성장촉진자금",
    channel: "직접대출",
    group: "성장기반자금",
    baseRate: 4.12,
    spread: 0.4,
    rate: 4.52,
    rateType: "변동",
    limitAnnualManwon: null,
    limitText: "공고 확인",
    termText: "공고 확인",
    repayText: "공고 확인",
    target:
      "혁신형: 수출 소상공인, 2년 연속 매출 10% 이상 신장, 스마트공장 도입, 강한 소상공인·로컬크리에이터, 졸업후보기업, 직접대출 성실상환 / 일반형: 스마트기술, 백년가게, 사회연대경제조직, 신사업창업사관학교 수료생",
    prefersApplicable: true,
  },
  {
    id: "private-matching",
    name: "민간투자연계형 매칭융자",
    channel: "직접대출",
    group: "성장기반자금",
    baseRate: 4.12,
    spread: 0.4,
    rate: 4.52,
    rateType: "변동",
    limitAnnualManwon: null,
    limitText: "공고 확인",
    termText: "공고 확인",
    repayText: "공고 확인",
    target: "민간투자 연계형 매칭융자 주관기관에서 투자금을 받고 '소상공인 선투자 추천서'를 발급받은 소상공인",
    prefersApplicable: true,
  },
  {
    id: "credit-weak",
    name: "신용취약소상공인자금",
    channel: "직접대출",
    group: "특별경영안정자금",
    baseRate: 4.12,
    spread: 1.6,
    rate: 5.72,
    rateType: "변동",
    limitAnnualManwon: null,
    limitText: "공고 확인",
    termText: "공고 확인",
    repayText: "공고 확인",
    target: "소상공인 지식배움터(edu.sbiz.or.kr)의 신용관리 교육을 사전에 이수한 중·저신용(NCB 839점 이하) 소상공인",
    prefersApplicable: true,
    note: "교육 이수증이 신청 전에 있어야 합니다.",
  },
  {
    id: "temp-hardship",
    name: "일시적경영애로자금",
    channel: "직접대출",
    group: "특별경영안정자금",
    baseRate: 4.12,
    spread: 0,
    rate: 4.12,
    rateType: "변동",
    limitAnnualManwon: null,
    limitText: "공고 확인",
    termText: "공고 확인",
    repayText: "공고 확인",
    target: "연매출 1억 400만원 미만이고 업력 7년 미만이면서 일시적 경영애로 사유가 있는 소상공인",
    prefersApplicable: true,
  },
  {
    id: "retry-general",
    name: "재도전특별자금 (일반형)",
    channel: "직접대출",
    group: "특별경영안정자금",
    baseRate: 4.12,
    spread: 1.6,
    rate: 5.72,
    rateType: "변동",
    limitAnnualManwon: null,
    limitText: "공고 확인",
    termText: "공고 확인",
    repayText: "공고 확인",
    target: "재창업 초기단계이거나 공단이 요구하는 요건 중 1개 이상을 충족하는 소상공인, 채무조정 후 성실상환 소상공인 등",
    prefersApplicable: true,
  },
  {
    id: "retry-hope",
    name: "재도전특별자금 (희망형)",
    channel: "직접대출",
    group: "특별경영안정자금",
    baseRate: 4.12,
    spread: 0.6,
    rate: 4.72,
    rateType: "변동",
    limitAnnualManwon: null,
    limitText: "공고 확인",
    termText: "공고 확인",
    repayText: "공고 확인",
    target: "최근 1년 이내 소상공인희망리턴패키지 재창업교육을 수료했거나 재기사업화를 완료한 소상공인 등",
    prefersApplicable: true,
  },
  {
    id: "retry-leap",
    name: "재도전특별자금 (도약형)",
    channel: "직접대출",
    group: "특별경영안정자금",
    baseRate: 4.12,
    spread: 0.4,
    rate: 4.52,
    rateType: "변동",
    limitAnnualManwon: null,
    limitText: "공고 확인",
    termText: "공고 확인",
    repayText: "공고 확인",
    target: "재창업(업력 2년 이상) 후 성장하는 성실상환 소상공인",
    prefersApplicable: true,
  },
  {
    id: "win-win",
    name: "상생성장지원자금",
    channel: "직접대출",
    group: "성장기반자금",
    baseRate: 4.12,
    spread: 0.4,
    rate: 4.52,
    rateType: "변동",
    limitAnnualManwon: null,
    limitText: "공고 확인",
    termText: "공고 확인",
    repayText: "공고 확인",
    target: "TOPS 1단계·OPS 2단계 선정 소상공인, 소진공과 상생협약을 맺은 온라인 플랫폼 입점 소상공인, Post-TOPS 선정 소상공인",
    prefersApplicable: true,
  },
  {
    id: "homeplus",
    name: "일시적경영애로자금 (홈플러스피해)",
    channel: "직접대출",
    group: "특별경영안정자금",
    baseRate: null,
    spread: null,
    rate: 2.5,
    rateType: "고정",
    limitAnnualManwon: 10000,
    limitText: "최대 1억원",
    termText: "공고 확인",
    repayText: "공고 확인",
    target: "홈플러스 입점업체 또는 거래업체 중 2025.3.4.~2026.7.3. 기간 내 홈플러스에서 영업·거래한 사실이 확인된 소상공인",
    prefersApplicable: false,
    note: "고정금리 상품이라 우대금리가 적용되지 않습니다. 피해 확인이 필요합니다.",
  },
  {
    id: "geoje-direct",
    name: "긴급경영안정자금 (거제·통영 호우피해)",
    channel: "직접대출",
    group: "특별경영안정자금",
    baseRate: null,
    spread: null,
    rate: 1.5,
    rateType: "고정",
    limitAnnualManwon: null,
    limitText: "공고 확인",
    termText: "공고 확인",
    repayText: "공고 확인",
    target: "2026년 거제·통영 호우피해로 '재해 중소기업(소상공인) 확인증'을 발급받은 소상공인 중 체납처분유예 등으로 어려움을 겪는 소상공인",
    prefersApplicable: false,
  },
  // ── 대리대출 ──────────────────────────────────────────────
  {
    id: "small-maker",
    name: "소공인특화자금 (일반)",
    channel: "대리대출",
    group: "성장기반자금",
    baseRate: 4.12,
    spread: 0.6,
    rate: 4.72,
    rateType: "변동",
    limitAnnualManwon: null,
    limitText: "공고 확인",
    termText: "공고 확인",
    repayText: "공고 확인",
    target: "제조업을 영위하는 상시근로자 10인 미만의 소공인",
    prefersApplicable: true,
  },
  {
    id: "general-stability",
    name: "일반경영안정자금",
    channel: "대리대출",
    group: "일반경영안정자금",
    baseRate: 4.12,
    spread: 0.6,
    rate: 4.72,
    rateType: "변동",
    limitAnnualManwon: 7000,
    limitText: "연 7,000만원",
    termText: "5년 이내 (거치 2년 포함)",
    repayText: "거치 후 70%는 3개월마다 분할, 30%는 만기 일시상환",
    target: "업력과 관계없이 「소상공인기본법」상 소상공인",
    prefersApplicable: true,
    note: "가장 문턱이 낮은 자금입니다. 다만 분기마다 접수하고 예산이 소진되면 마감됩니다.",
  },
  {
    id: "disaster",
    name: "긴급경영안정자금 (재해피해)",
    channel: "대리대출",
    group: "특별경영안정자금",
    baseRate: null,
    spread: null,
    rate: 2.0,
    rateType: "고정",
    limitAnnualManwon: null,
    limitText: "공고 확인",
    termText: "공고 확인",
    repayText: "공고 확인",
    target: "재해 피해를 입고 지자체에서 '재해 중소기업(소상공인) 확인증'을 발급받은 소상공인",
    prefersApplicable: false,
  },
  {
    id: "temp-hardship-agency",
    name: "긴급경영안정자금 (일시적 경영애로)",
    channel: "대리대출",
    group: "특별경영안정자금",
    baseRate: 4.12,
    spread: 0,
    rate: 4.12,
    rateType: "변동",
    limitAnnualManwon: null,
    limitText: "공고 확인",
    termText: "공고 확인",
    repayText: "공고 확인",
    target: "지역경제 위기가 우려되는 지역 또는 감염병 등으로 영업에 피해를 입은 소상공인",
    prefersApplicable: true,
  },
  {
    id: "disabled",
    name: "장애인기업지원자금",
    channel: "대리대출",
    group: "특별경영안정자금",
    baseRate: null,
    spread: null,
    rate: 2.0,
    rateType: "고정",
    limitAnnualManwon: null,
    limitText: "공고 확인",
    termText: "공고 확인",
    repayText: "공고 확인",
    target: "장애인복지카드(국가유공자 카드·증서) 또는 장애인기업확인서를 소지한 장애 소상공인",
    prefersApplicable: false,
  },
  {
    id: "youth-hire",
    name: "청년고용연계자금",
    channel: "대리대출",
    group: "특별경영안정자금",
    baseRate: 4.12,
    spread: 0,
    rate: 4.12,
    rateType: "변동",
    limitAnnualManwon: null,
    limitText: "공고 확인",
    termText: "공고 확인",
    repayText: "공고 확인",
    target: "업력 3년 미만의 청년(만 39세 이하) 소상공인, 상시근로자 과반수가 청년인 소상공인, 최근 1년 이내 청년 근로자를 1인 이상 고용하고 유지 중인 소상공인",
    prefersApplicable: true,
  },
  {
    id: "refinance",
    name: "대환대출",
    channel: "대리대출",
    group: "특별경영안정자금",
    baseRate: null,
    spread: null,
    rate: 4.5,
    rateType: "고정",
    limitAnnualManwon: null,
    limitText: "공고 확인",
    termText: "공고 확인",
    repayText: "공고 확인",
    target: "중·저신용 소상공인이 보유한 은행권·비은행권의 고금리 대출 또는 만기연장에 어려움이 있는 대출",
    prefersApplicable: false,
    note: "고정금리라 우대금리는 없지만, 기존 고금리 대출을 갈아타는 절감 효과가 가장 큰 상품입니다.",
  },
  {
    id: "geoje-agency",
    name: "긴급경영안정자금 (거제·통영 호우피해·대리)",
    channel: "대리대출",
    group: "특별경영안정자금",
    baseRate: null,
    spread: null,
    rate: 1.4,
    rateType: "고정",
    limitAnnualManwon: null,
    limitText: "공고 확인",
    termText: "공고 확인",
    repayText: "공고 확인",
    target: "2026년 거제·통영 호우피해로 '재해 중소기업(소상공인) 확인증'을 발급받은 소상공인",
    prefersApplicable: false,
  },
];

/** 공고문 값(한도·기간·상환·특수자금)을 입힌 상품 목록 — 화면은 늘 이 값을 쓴다 */
export const FUNDS: FundProduct[] = FUND_BASE.map((fund) => {
  const terms = FUND_TERMS[fund.id];
  if (!terms) return fund;
  return {
    ...fund,
    limitText: terms.limitText,
    termText: terms.termText,
    repayText: terms.repayText ?? fund.repayText,
    limitAnnualManwon: terms.limitAnnualManwon === undefined ? fund.limitAnnualManwon : terms.limitAnnualManwon,
    ...(terms.special ? { special: true } : {}),
    ...(terms.limitNote ? { limitNote: terms.limitNote } : {}),
  };
});

/** 일반 자금(소상공인 대부분이 해당) — 특수자금 제외 */
export const GENERAL_FUNDS: FundProduct[] = FUNDS.filter((fund) => !fund.special);

/** 특수자금(재해·호우피해·장애인·홈플러스피해) */
export const SPECIAL_FUNDS: FundProduct[] = FUNDS.filter((fund) => fund.special);

export const FUND_CHANNELS: FundChannel[] = ["직접대출", "대리대출"];
export const FUND_GROUPS: FundGroup[] = ["성장기반자금", "일반경영안정자금", "특별경영안정자금"];

export function fundById(id: string): FundProduct | undefined {
  return FUNDS.find((f) => f.id === id);
}

/** 주소에 쓰는 slug — 지금은 id 와 같다(변경하지 않는다: 이미 색인된 주소) */
export function fundSlug(id: string): string {
  return id;
}

/**
 * DB 규칙(FundsRules)을 상품표에 반영한다 — 금리·가산금리·한도·기간·상환방식만 id 로 갈아 끼운다.
 * 이름·대상·주의 문구는 그대로 둔다(분기마다 바뀌지 않는다). 표에 없는 id 는 기본값을 쓴다.
 */
export function fundsWithRules(rules: FundsRules = DEFAULT_CALC_RULES.funds): FundProduct[] {
  const byId = new Map(rules.products.map((item) => [item.id, item]));
  return FUNDS.map((fund) => {
    const override = byId.get(fund.id);
    if (!override) return fund;
    // DB(biz_calc_rules)의 옛 행은 한도·기간이 비었거나 "공고 확인"이다. 그런 값으로는 덮지 않는다 —
    // 공고문에서 채운 값을 빈칸으로 되돌리면 표가 다시 비어 보인다(2026-12-04).
    const text = (value: string | undefined, fallback: string) =>
      value && value.trim() && value.trim() !== "공고 확인" ? value : fallback;
    return {
      ...fund,
      rate: override.rate,
      baseRate: override.baseRate,
      spread: override.spread,
      rateType: override.rateType,
      limitAnnualManwon: override.limitAnnualManwon ?? fund.limitAnnualManwon,
      limitText: text(override.limitText, fund.limitText),
      termText: text(override.termText, fund.termText),
      repayText: text(override.repayText, fund.repayText),
    };
  });
}

/** 우대금리를 모두 받았을 때의 금리(%) — 고정금리 상품은 그대로 */
export function rateWithPreference(fund: FundProduct, preferSum = MAX_PREFERENTIAL_RATE): number {
  if (!fund.prefersApplicable) return fund.rate;
  const applied = Math.min(preferSum, MAX_PREFERENTIAL_RATE);
  return Math.round((fund.rate - applied) * 100) / 100;
}

/** 금리 낮은 순 정렬(같으면 이름 순) — 비교표 기본 순서 */
export function fundsByRate(list: FundProduct[] = FUNDS): FundProduct[] {
  return [...list].sort((a, b) => a.rate - b.rate || a.name.localeCompare(b.name, "ko"));
}

/** 4.72 → "4.72%", 4.5 → "4.5%" (불필요한 0을 남기지 않는다) */
export function rateText(rate: number): string {
  return `${Number(rate.toFixed(2))}%`;
}
