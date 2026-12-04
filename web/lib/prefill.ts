/**
 * 계산기·자가진단 URL 파라미터 → 입력값 프리필.
 *
 * AI 에이전트(ChatGPT·Claude 등)는 "이 조건으로 계산해 보세요" 하며 링크를 꽂아 줄 때
 * 값을 미리 채운 URL 을 쓰면 사용자가 바로 결과를 볼 수 있다. 그래서 `/llms.txt` 에도
 * 파라미터 예시를 적어 두고, 여기서 그 값을 검증해 받는다.
 *
 * 규칙
 *  - 모르는 파라미터·범위 밖 값은 조용히 무시한다(오류 화면 대신 기본값으로 연다).
 *  - 숫자는 화면 입력칸과 같은 모양(문자열, 콤마 없음)으로 돌려준다.
 *  - 이 파일은 순수 함수만 둔다 — next 의존 없이 테스트에서 바로 부른다.
 */
import { BUSINESS_TYPES, type Profile } from "./self-check";
import type { RepayMethod } from "./loan";

export type SearchParamsLike = Record<string, string | string[] | undefined>;

export interface RepayPrefill {
  principal?: string;
  rate?: string;
  grace?: string;
  term?: string;
  method?: RepayMethod;
  fee?: string;
}

export interface RefinancePrefill {
  balance?: string;
  oldRate?: string;
  years?: string;
  newRate?: string;
  fee?: string;
}

export interface SelfCheckPrefill {
  businessTypeId?: string;
  years?: number;
  age?: number;
  annualRevenue?: number;
  employees?: number;
  creditScore?: number;
  region?: "수도권" | "비수도권";
  flags?: Partial<Profile["flags"]>;
}

export interface FundFilterPrefill {
  channel?: "직접대출" | "대리대출";
  group?: "성장기반자금" | "일반경영안정자금" | "특별경영안정자금";
  sort?: "official" | "rate" | "name" | "channel";
  /** 일반 / 특수자금 / 전체 — 특수자금(재해·호우피해·장애인·홈플러스피해) 보기 */
  scope?: "general" | "special" | "all";
  prefer?: boolean;
  q?: string;
}

/** `?a=1&a=2` 처럼 여러 번 온 값은 첫 번째만 쓴다 */
export function value(params: SearchParamsLike, key: string): string | undefined {
  const raw = params[key];
  const text = Array.isArray(raw) ? raw[0] : raw;
  if (typeof text !== "string") return undefined;
  const trimmed = text.trim();
  return trimmed ? trimmed : undefined;
}

function digitsOnly(text: string): string {
  return text.replace(/[^\d]/g, "");
}

/**
 * 금액(원) — 입력칸에 그대로 넣을 숫자 문자열. 범위 밖이면 undefined.
 * "5,000만" 같은 표기는 받지 않는다(에이전트가 원 단위 숫자를 쓰도록 llms.txt 에 적는다).
 */
export function parseAmount(params: SearchParamsLike, key: string, min: number, max: number): string | undefined {
  const raw = value(params, key);
  if (!raw) return undefined;
  const digits = digitsOnly(raw);
  if (!digits) return undefined;
  const amount = Number(digits);
  if (!Number.isFinite(amount) || amount < min || amount > max) return undefined;
  return String(Math.round(amount));
}

/** 소수(금리·수수료율) — 0~max, 소수 둘째 자리까지 */
export function parseDecimal(params: SearchParamsLike, key: string, min: number, max: number): string | undefined {
  const raw = value(params, key);
  if (!raw) return undefined;
  if (!/^-?\d{1,3}(?:\.\d{1,2})?$/.test(raw)) return undefined;
  const number = Number(raw);
  if (!Number.isFinite(number) || number < min || number > max) return undefined;
  return String(number);
}

/** 정수(년·개월·사람 수) */
export function parseInteger(params: SearchParamsLike, key: string, min: number, max: number): number | undefined {
  const raw = value(params, key);
  if (!raw || !/^\d{1,6}$/.test(raw)) return undefined;
  const number = Number(raw);
  if (!Number.isFinite(number) || number < min || number > max) return undefined;
  return Math.round(number);
}

export function parseChoice<T extends string>(params: SearchParamsLike, key: string, allowed: readonly T[]): T | undefined {
  const raw = value(params, key);
  if (!raw) return undefined;
  return (allowed as readonly string[]).includes(raw) ? (raw as T) : undefined;
}

const REPAY_METHODS: readonly RepayMethod[] = ["split70", "equal-payment", "equal-principal"];
const CHANNELS = ["직접대출", "대리대출"] as const;
const GROUPS = ["성장기반자금", "일반경영안정자금", "특별경영안정자금"] as const;
const SORTS = ["official", "rate", "name", "channel"] as const;

const MAX_AMOUNT = 10_000_000_000; // 100억 — 정책자금 한도보다 넉넉히 크다(오타 방지용 상한)

/** `/calculator/repay?principal=50000000&rate=4.72&grace=2&term=3&method=split70&fee=0.5` */
export function repayPrefill(params: SearchParamsLike): RepayPrefill {
  const out: RepayPrefill = {};
  const principal = parseAmount(params, "principal", 1_000_000, MAX_AMOUNT);
  const rate = parseDecimal(params, "rate", 0, 30);
  const grace = parseInteger(params, "grace", 0, 30);
  const term = parseInteger(params, "term", 0, 30);
  const method = parseChoice(params, "method", REPAY_METHODS);
  const fee = parseDecimal(params, "fee", 0, 10);
  if (principal) out.principal = principal;
  if (rate) out.rate = rate;
  if (grace !== undefined) out.grace = String(grace);
  if (term !== undefined) out.term = String(term);
  if (method) out.method = method;
  if (fee) out.fee = fee;
  return out;
}

/** `/calculator/refinance?balance=50000000&oldRate=9.5&years=5&newRate=4.5&fee=0` */
export function refinancePrefill(params: SearchParamsLike): RefinancePrefill {
  const out: RefinancePrefill = {};
  const balance = parseAmount(params, "balance", 1_000_000, MAX_AMOUNT);
  const oldRate = parseDecimal(params, "oldRate", 0, 40);
  const years = parseInteger(params, "years", 1, 30);
  const newRate = parseDecimal(params, "newRate", 0, 30);
  const fee = parseDecimal(params, "fee", 0, 10);
  if (balance) out.balance = balance;
  if (oldRate) out.oldRate = oldRate;
  if (years !== undefined) out.years = String(years);
  if (newRate) out.newRate = newRate;
  if (fee) out.fee = fee;
  return out;
}

/**
 * 자가진단 플래그 짧은 이름 → Profile.flags 키.
 * `?flags=woman,creditEducation` (콤마) 또는 `?flag=woman`(여러 번) 둘 다 받는다.
 */
export const FLAG_ALIASES: Record<string, keyof Profile["flags"]> = {
  woman: "isWoman",
  disability: "hasDisability",
  youthWorker: "hasYouthWorker",
  creditEducation: "creditEducation",
  highRateLoan: "hasHighRateLoan",
  rehab: "hasRehabProgram",
  growth: "hasGrowthTrack",
  disaster: "hasDisasterCert",
  homeplus: "hasHomeplusDamage",
  geoje: "hasGeojeDamage",
  taxDelinquency: "hasTaxDelinquency",
  closed: "isClosed",
};

function flagTokens(params: SearchParamsLike): string[] {
  const tokens: string[] = [];
  for (const raw of [params.flags, params.flag]) {
    const list = Array.isArray(raw) ? raw : [raw];
    for (const item of list) {
      if (typeof item !== "string") continue;
      tokens.push(...item.split(",").map((part) => part.trim()).filter(Boolean));
    }
  }
  return tokens;
}

/** `/me?type=retail&years=5&age=45&revenue=80000000&employees=2&credit=850&region=수도권&flags=woman` */
export function selfCheckPrefill(params: SearchParamsLike): SelfCheckPrefill {
  const out: SelfCheckPrefill = {};
  const type = parseChoice(params, "type", BUSINESS_TYPES.map((item) => item.id));
  if (type) out.businessTypeId = type;
  const years = parseInteger(params, "years", 0, 60);
  if (years !== undefined) out.years = years;
  const age = parseInteger(params, "age", 14, 100);
  if (age !== undefined) out.age = age;
  const revenue = parseAmount(params, "revenue", 0, 100_000_000_000);
  if (revenue) out.annualRevenue = Number(revenue);
  const employees = parseInteger(params, "employees", 0, 1000);
  if (employees !== undefined) out.employees = employees;
  const credit = parseInteger(params, "credit", 1, 1000);
  if (credit !== undefined) out.creditScore = credit;
  const region = parseChoice(params, "region", ["수도권", "비수도권"] as const);
  if (region) out.region = region;

  const flags: Partial<Profile["flags"]> = {};
  for (const token of flagTokens(params)) {
    const key = FLAG_ALIASES[token];
    if (key) flags[key] = true;
  }
  if (Object.keys(flags).length > 0) out.flags = flags;
  return out;
}

/** `/funds?channel=대리대출&group=일반경영안정자금&sort=rate&prefer=1&q=청년` */
export function fundFilterPrefill(params: SearchParamsLike): FundFilterPrefill {
  const out: FundFilterPrefill = {};
  const channel = parseChoice(params, "channel", CHANNELS);
  if (channel) out.channel = channel;
  const group = parseChoice(params, "group", GROUPS);
  if (group) out.group = group;
  const scope = parseChoice(params, "scope", ["general", "special", "all"] as const);
  if (scope) out.scope = scope;
  const sort = parseChoice(params, "sort", SORTS);
  if (sort) out.sort = sort;
  const prefer = value(params, "prefer");
  if (prefer === "1" || prefer === "true") out.prefer = true;
  const q = value(params, "q");
  if (q) out.q = q.slice(0, 40);
  return out;
}
