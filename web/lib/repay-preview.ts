/**
 * 상세 첫 화면의 **상환액 미리보기** (2026-12-07).
 *
 * 왜
 *  공고를 읽는 사장님이 가장 먼저 궁금한 것은 "이걸 받으면 매달 얼마를 갚나"다. 지금은 그 답이
 *  상세 하단의 계산기 링크까지 내려가야 나온다. 첫 화면에서 대표 금액·금리로 한 줄을 보여 주고,
 *  내 금액으로 넘어가는 계산기 링크를 바로 붙인다.
 *
 * 규칙
 *  - **융자(대출) 공고에만** 붙인다. 보조금·바우처·수수료 지원 공고에 '월 상환액'을 보여 주면
 *    갚아야 할 돈이 있는 것처럼 읽힌다.
 *  - 숫자는 화면 계산기와 같은 함수(`lib/loan.ts simulateRepayment`)·같은 규칙(거치·분할)으로 계산한다.
 *  - 금리는 공고문에서 읽은 값(`guide.rate_text`)이 있으면 그 값을, 없으면 분기 기준금리를 쓴다.
 *    금액은 한도가 3,000만원보다 작으면 한도를, 크면 3,000만원을 예시로 쓴다(추측값을 만들지 않는다).
 */
import { limitAmount } from "./limit-amount";
import { simulateRepayment } from "./loan";
import type { RepayRules } from "./calc-rules";

export interface RepayPreviewInput {
  name: string;
  category?: string | null;
  summary?: string | null;
  /** 공고문에서 읽은 금리 문구 (`연 4.12%`) */
  rateText?: string | null;
  /** 지원 한도 문구 (`5,000만원`·`3억원`) */
  limitText?: string | null;
  /** 해설(guide)이 있으면 `rate_text`·`limit_text` 를 여기서도 본다 */
  guide?: { rate_text?: string | null; limit_text?: string | null } | null;
}

export interface RepayPreview {
  principal: number;
  rate: number;
  /** 거치기간 월 납부액(이자만) */
  gracePayment: number;
  /** 원금이 섞이기 시작하는 달의 납부액 — 소진공 구조는 거치 뒤 3개월마다 원금을 나눠 갚는다 */
  firstPrincipalPayment: number;
  /** 그 달이 몇 개월차인가 */
  firstPrincipalMonth: number;
  /** 가장 많이 내는 달의 납부액 */
  peakPayment: number;
  graceYears: number;
  repayYears: number;
}

/** 예시로 쓰는 대출금 — 한도가 이보다 작으면 한도를 쓴다 */
export const PREVIEW_PRINCIPAL = 30_000_000;
/** 예시 금액의 하한 — 100만원보다 작은 '한도'는 대출 한도로 보지 않는다 */
const MIN_PRINCIPAL = 1_000_000;

const LOAN_WORDS = /융자|대출|보증/;
const GRANT_WORDS = /보조금|바우처|지원금|수수료|인센티브|장려금/;

/** 융자(대출) 공고인가 — 분야가 금융이거나, 이름·요약에 융자·대출·보증이 있고 보조금 낱말이 앞서지 않을 때 */
export function isLoanProgram(program: Pick<RepayPreviewInput, "name" | "category" | "summary">): boolean {
  const text = `${program.name ?? ""} ${program.summary ?? ""}`;
  if (program.category === "금융") return true;
  if (!LOAN_WORDS.test(text)) return false;
  // '보조금으로 대출이자를 지원' 같은 공고는 갚을 돈이 아니다
  return !GRANT_WORDS.test(program.name ?? "");
}

/** `연 4.12%` · `4.5% 고정` → 4.12 · 4.5 (3% 미만·15% 초과는 금리로 보지 않는다) */
export function rateFromText(text?: string | null): number | null {
  const match = String(text ?? "").match(/(\d{1,2}(?:\.\d+)?)\s*%/);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0 || value > 15) return null;
  return value;
}

/**
 * 미리보기 값 — 융자 공고가 아니면 null.
 * `fallbackRate` 는 분기 기준금리(공고문에 금리가 없을 때만 쓴다).
 */
export function repayPreview(
  program: RepayPreviewInput,
  rules: RepayRules,
  fallbackRate: number,
): RepayPreview | null {
  if (!isLoanProgram(program)) return null;
  const rate = rateFromText(program.guide?.rate_text) ?? rateFromText(program.rateText) ?? fallbackRate;
  if (!(rate > 0)) return null;

  const limit = limitAmount(program.guide?.limit_text || program.limitText);
  const principal = limit && limit.value >= MIN_PRINCIPAL ? Math.min(limit.value, PREVIEW_PRINCIPAL) : PREVIEW_PRINCIPAL;
  const graceYears = rules.standard.graceYears;
  const repayYears = Math.max(0, rules.standard.termYears - rules.standard.graceYears);
  const result = simulateRepayment({
    principal,
    annualRate: rate,
    graceYears,
    repayYears,
    method: "split70",
    guaranteeFeeRate: 0,
  });
  const firstPrincipal = result.rows.find((row) => row.principal > 0);
  return {
    principal,
    rate,
    gracePayment: result.gracePayment,
    // `firstRepayment`(거치 끝난 첫 달)는 이자만 내는 달이라 금액이 작다 — 원금이 섞이는 달을 보여 준다
    firstPrincipalPayment: firstPrincipal?.payment ?? result.peakPayment,
    firstPrincipalMonth: firstPrincipal?.month ?? result.peakMonth,
    peakPayment: result.peakPayment,
    graceYears,
    repayYears,
  };
}

/** 계산기 링크 — 계산기 입력칸과 같은 이름의 파라미터(prefill.ts: `term` 은 거치 뒤 상환기간) */
export function repayHref(preview: RepayPreview): string {
  return `/calculator/repay?principal=${preview.principal}&rate=${preview.rate}&grace=${preview.graceYears}&term=${preview.repayYears}&method=split70`;
}
