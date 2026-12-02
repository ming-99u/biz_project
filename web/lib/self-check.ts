/**
 * 3분 자가진단 — 입력한 사업 조건으로 정책자금 18개 상품을
 * "받을 수 있음 / 확인 필요 / 제외"로 가르고, 제외 사유를 상품마다 남긴다.
 *
 * 규칙은 「2026년 소상공인 정책자금 융자사업」 공고의 신청대상·융자제한과
 * 소진공 «소상공인정책자금» 안내의 자금별 지원요건을 그대로 옮긴 것이다.
 * 확인하지 못한 부분(예: '일시적 경영애로 사유'의 인정 여부)은 단정하지 않고 "확인 필요"로 남긴다.
 *
 * 이 계산은 참고용이다. 실제 지원 여부와 한도는 소진공 심사·보증기관 심사에서 정해진다.
 */
import { FUNDS, FundProduct, rateWithPreference } from "./funds";
import { won } from "./format";
import { DEFAULT_CALC_RULES, type SelfCheckRules } from "./calc-rules";

export type Verdict = "eligible" | "check" | "excluded";

export interface BusinessType {
  id: string;
  label: string;
  /** 상시근로자 소상공인 기준 (제조·건설·운수·광업은 10인, 그 밖은 5인) */
  employeeLimit: number;
  /** 정책자금 융자제외 업종 */
  excluded: boolean;
  excludedReason?: string;
}

export const BUSINESS_TYPES: BusinessType[] = [
  { id: "manufacturing", label: "제조업", employeeLimit: 10, excluded: false },
  { id: "construction", label: "건설업", employeeLimit: 10, excluded: false },
  { id: "transport", label: "운수업", employeeLimit: 10, excluded: false },
  { id: "mining", label: "광업", employeeLimit: 10, excluded: false },
  { id: "retail", label: "도소매업", employeeLimit: 5, excluded: false },
  { id: "food", label: "음식점업", employeeLimit: 5, excluded: false },
  { id: "service", label: "서비스업", employeeLimit: 5, excluded: false },
  { id: "beauty", label: "미용·이용업", employeeLimit: 5, excluded: false },
  { id: "realestate", label: "부동산업", employeeLimit: 5, excluded: true, excludedReason: "부동산업은 정책자금 융자제외 업종입니다(비주거용 건물 임대업은 '착한 임대인'에 한해 예외)." },
  { id: "finance", label: "금융·보험업", employeeLimit: 5, excluded: true, excludedReason: "금융·보험업은 자금 조달이 상대적으로 쉬운 업종으로 정책자금 융자제외 업종입니다." },
  { id: "professional", label: "전문서비스업(법무·세무 등)", employeeLimit: 5, excluded: true, excludedReason: "법무·세무 등 전문서비스업은 정책자금 융자제외 업종입니다." },
  { id: "leisure", label: "유흥·향락업", employeeLimit: 5, excluded: true, excludedReason: "유흥·향락 업종은 정책자금 융자제외 업종입니다." },
  { id: "other", label: "그 밖의 업종", employeeLimit: 5, excluded: false },
];

export function businessTypeById(id: string, rules: SelfCheckRules = DEFAULTS): BusinessType {
  const type = BUSINESS_TYPES.find((b) => b.id === id) ?? BUSINESS_TYPES[BUSINESS_TYPES.length - 1];
  // 상시근로자 기준은 DB 규칙이 이기고, 없으면 업종표 기본값
  return { ...type, employeeLimit: rules.employeeLimits[type.id] ?? type.employeeLimit };
}

export interface Profile {
  businessTypeId: string;
  /** 업력(년) — 1년 미만은 0 */
  years: number;
  /** 연매출(원) */
  annualRevenue: number;
  /** 상시근로자 수 (대표·무급 가족 제외) */
  employees: number;
  /** 대표 나이 */
  age: number;
  /** NCB 신용점수 (1~1000) */
  creditScore: number;
  region: "수도권" | "비수도권";
  flags: {
    hasDisability: boolean;
    isWoman: boolean;
    hasYouthWorker: boolean;
    creditEducation: boolean;
    hasHighRateLoan: boolean;
    hasRehabProgram: boolean;
    hasGrowthTrack: boolean;
    hasDisasterCert: boolean;
    hasHomeplusDamage: boolean;
    hasGeojeDamage: boolean;
    hasTaxDelinquency: boolean;
    isClosed: boolean;
  };
}

export const EMPTY_PROFILE: Profile = {
  businessTypeId: "food",
  years: 3,
  annualRevenue: 80000000,
  employees: 1,
  age: 40,
  creditScore: 820,
  region: "수도권",
  flags: {
    hasDisability: false,
    isWoman: false,
    hasYouthWorker: false,
    creditEducation: false,
    hasHighRateLoan: false,
    hasRehabProgram: false,
    hasGrowthTrack: false,
    hasDisasterCert: false,
    hasHomeplusDamage: false,
    hasGeojeDamage: false,
    hasTaxDelinquency: false,
    isClosed: false,
  },
};

export interface FundJudgement {
  fund: FundProduct;
  verdict: Verdict;
  /** 제외 사유 또는 확인할 점 */
  reasons: string[];
  /** 우대금리를 받았을 때의 금리(%) */
  rateAfterPreference: number;
  /** 연간 한도(만원) — 확인하지 못한 상품은 null */
  limitAnnualManwon: number | null;
  limitLabel: string;
}

export interface SelfCheckResult {
  judgements: FundJudgement[];
  eligible: FundJudgement[];
  check: FundJudgement[];
  excluded: FundJudgement[];
  /** 조건 충족 상품의 연간 한도 합계(만원). 한도를 모르는 상품이 있으면 그 사실을 함께 알린다 */
  estimatedAnnualLimitManwon: number;
  hasUnknownLimit: boolean;
  /** 공통 제외 사유(있으면 모든 상품이 제외된다) */
  blockingReasons: string[];
}

/** 자가진단 기준 기본값 — web/data/calc-rules.json(self-check). 화면은 DB 규칙을 넘긴다 */
const DEFAULTS: SelfCheckRules = DEFAULT_CALC_RULES["self-check"];

/** 공통 요건 — 하나라도 걸리면 모든 자금이 제외된다 */
export function commonBlocks(p: Profile, rules: SelfCheckRules = DEFAULTS): string[] {
  const type = businessTypeById(p.businessTypeId, rules);
  const reasons: string[] = [];
  if (type.excluded) reasons.push(type.excludedReason ?? "정책자금 융자제외 업종입니다.");
  if (p.flags.isClosed) reasons.push("휴·폐업 중인 사업자는 융자 대상이 아닙니다.");
  if (p.flags.hasTaxDelinquency) reasons.push("세금을 체납 중이면 융자 대상에서 제외됩니다(압류·매각 유예 등은 직접대출에 한해 예외).");
  if (p.employees >= type.employeeLimit) {
    reasons.push(
      `상시근로자 기준을 넘었습니다 — ${type.label}은 ${type.employeeLimit}인 미만이어야 소상공인입니다(입력 ${p.employees}인).`,
    );
  }
  return reasons;
}

/** 상품별 판정 — 공통 요건을 통과한 사람에게만 의미가 있다 */
function judge(fund: FundProduct, p: Profile, rules: SelfCheckRules = DEFAULTS): { verdict: Verdict; reasons: string[] } {
  const type = businessTypeById(p.businessTypeId, rules);
  const weak = p.creditScore <= rules.creditWeakMax;
  const young = p.age <= rules.youthAgeMax;

  switch (fund.id) {
    case "general-stability":
      return { verdict: "eligible", reasons: [] };

    case "small-maker":
      if (type.id !== "manufacturing") {
        return { verdict: "excluded", reasons: ["소공인특화자금은 제조업을 영위하는 소공인만 신청할 수 있습니다."] };
      }
      if (p.employees >= rules.smallMakerEmployeesUnder) {
        return { verdict: "excluded", reasons: [`제조업 상시근로자 ${rules.smallMakerEmployeesUnder}인 미만 소공인만 해당합니다.`] };
      }
      return { verdict: "eligible", reasons: [] };

    case "youth-hire": {
      if (young && p.years < rules.youthHireYearsUnder) return { verdict: "eligible", reasons: [] };
      if (p.flags.hasYouthWorker) return { verdict: "eligible", reasons: [] };
      if (young) {
        return {
          verdict: "check",
          reasons: [`청년(만 ${rules.youthAgeMax}세 이하)이지만 업력이 ${p.years}년입니다. 청년고용연계자금은 업력 ${rules.youthHireYearsUnder}년 미만이거나 청년 근로자를 고용·유지 중이어야 합니다.`],
        };
      }
      return { verdict: "excluded", reasons: [`청년 대표(만 ${rules.youthAgeMax}세 이하)도, 청년 근로자 고용 요건도 해당하지 않습니다.`] };
    }

    case "credit-weak": {
      if (!weak) return { verdict: "excluded", reasons: [`신용취약소상공인자금은 NCB ${rules.creditWeakMax}점 이하가 대상입니다(입력 ${p.creditScore}점).`] };
      if (!p.flags.creditEducation) {
        return { verdict: "check", reasons: ["NCB 839점 이하로 대상 범위에는 들지만, 신청 전 소상공인 지식배움터의 신용관리 교육을 이수해야 합니다."] };
      }
      return { verdict: "eligible", reasons: [] };
    }

    case "disabled":
      return p.flags.hasDisability
        ? { verdict: "eligible", reasons: [] }
        : { verdict: "excluded", reasons: ["장애인복지카드(국가유공자 카드·증서)나 장애인기업확인서가 있어야 합니다."] };

    case "disaster":
      return p.flags.hasDisasterCert
        ? { verdict: "eligible", reasons: [] }
        : { verdict: "excluded", reasons: ["지자체가 발급한 '재해 중소기업(소상공인) 확인증'이 있어야 합니다."] };

    case "homeplus":
      return p.flags.hasHomeplusDamage
        ? { verdict: "eligible", reasons: [] }
        : { verdict: "excluded", reasons: ["홈플러스 입점·거래 사실이 확인돼야 합니다(2025.3.4.~2026.7.3. 기간)."] };

    case "geoje-direct":
    case "geoje-agency":
      return p.flags.hasGeojeDamage
        ? { verdict: "eligible", reasons: [] }
        : { verdict: "excluded", reasons: ["2026년 거제·통영 호우피해 확인증이 있어야 합니다."] };

    case "temp-hardship": {
      if (p.annualRevenue >= rules.revenueSmallWon) {
        return { verdict: "excluded", reasons: [`직접대출 일시적경영애로자금은 연매출 1억 400만원 미만이 대상입니다(입력 ${won(p.annualRevenue)}).`] };
      }
      if (p.years >= 7) {
        return { verdict: "excluded", reasons: [`업력 7년 미만이 대상입니다(입력 ${p.years}년).`] };
      }
      return { verdict: "check", reasons: ["매출·업력 요건은 맞습니다. '일시적 경영애로 사유'가 인정되는지는 소진공 확인이 필요합니다."] };
    }

    case "temp-hardship-agency":
      return { verdict: "check", reasons: ["지역경제 위기가 우려되는 지역이거나 감염병 등으로 영업 피해를 입은 사실을 확인해야 합니다."] };

    case "retry-general":
    case "retry-hope":
    case "retry-leap":
      return p.flags.hasRehabProgram
        ? { verdict: "check", reasons: ["재창업·채무조정 요건에 해당한다고 입력하셨습니다. 어떤 유형(일반·희망·도약)인지 공고에서 확인하세요."] }
        : { verdict: "excluded", reasons: ["희망리턴패키지 수료, 재창업 초기, 채무조정 후 성실상환 등 재도전 요건이 필요합니다."] };

    case "innovation-growth":
      return p.flags.hasGrowthTrack
        ? { verdict: "check", reasons: ["혁신형·일반형 요건 중 하나에 해당한다고 입력하셨습니다. 어떤 요건인지 증빙으로 확인해야 합니다."] }
        : { verdict: "excluded", reasons: ["수출·매출 성장, 스마트공장, 강한 소상공인·로컬크리에이터, 백년가게 등 혁신성장 요건이 필요합니다."] };

    case "win-win":
      return p.flags.hasGrowthTrack
        ? { verdict: "check", reasons: ["TOPS·OPS 선정이나 상생협약 플랫폼 입점 여부를 확인해야 합니다."] }
        : { verdict: "excluded", reasons: ["TOPS·OPS·Post-TOPS 선정 또는 소진공과 상생협약을 맺은 온라인 플랫폼 입점이 필요합니다."] };

    case "private-matching":
      return { verdict: "check", reasons: ["민간투자 연계 매칭융자 주관기관의 투자금과 '소상공인 선투자 추천서'가 필요합니다."] };

    case "refinance": {
      if (weak && p.flags.hasHighRateLoan) return { verdict: "eligible", reasons: [] };
      if (weak) return { verdict: "check", reasons: ["중·저신용에 해당합니다. 갈아탈 7% 이상 고금리 대출이나 만기연장에 어려운 대출이 있는지 확인하세요."] };
      if (p.flags.hasHighRateLoan) return { verdict: "check", reasons: [`고금리 대출은 있지만 신용점수가 중·저신용 기준(NCB ${rules.creditWeakMax}점 이하)을 넘습니다. 보증기관 심사에서 결정됩니다.`] };
      return { verdict: "excluded", reasons: ["중·저신용이면서 갈아탈 고금리 대출이 있어야 대상입니다."] };
    }

    default:
      return { verdict: "check", reasons: ["공고에서 세부 요건을 확인하세요."] };
  }
}

/** 우대금리 예상 합계 — 입력에서 알 수 있는 항목만 더한다(최대 0.8%p) */
export function preferenceSum(p: Profile): number {
  let sum = 0;
  if (p.region === "비수도권") sum += 0.2;
  if (p.flags.isWoman || p.flags.hasDisability) sum += 0.1;
  return Math.min(0.8, Math.round(sum * 10) / 10);
}

export function runSelfCheck(p: Profile, rules: SelfCheckRules = DEFAULTS, funds: FundProduct[] = FUNDS): SelfCheckResult {
  const blocks = commonBlocks(p, rules);
  const prefer = preferenceSum(p);

  const judgements: FundJudgement[] = funds.map((fund) => {
    const base = blocks.length > 0 ? { verdict: "excluded" as Verdict, reasons: blocks } : judge(fund, p, rules);
    return {
      fund,
      verdict: base.verdict,
      reasons: base.reasons,
      rateAfterPreference: rateWithPreference(fund, prefer),
      limitAnnualManwon: fund.limitAnnualManwon,
      limitLabel: fund.limitText,
    };
  });

  const eligible = judgements.filter((j) => j.verdict === "eligible");
  const check = judgements.filter((j) => j.verdict === "check");
  const excluded = judgements.filter((j) => j.verdict === "excluded");
  const estimated = eligible.reduce((s, j) => s + (j.limitAnnualManwon ?? 0), 0);

  return {
    judgements,
    eligible,
    check,
    excluded,
    estimatedAnnualLimitManwon: estimated,
    hasUnknownLimit: eligible.some((j) => j.limitAnnualManwon === null),
    blockingReasons: blocks,
  };
}
