/**
 * 정책자금 상환·대환 계산 (순수 함수 — 화면과 테스트가 같은 코드를 쓴다).
 *
 * 소진공 정책자금의 실제 상환구조를 기본값으로 둔다.
 *  - 대출기간 5년, 거치 2년 포함 → 거치 2년은 이자만, 나머지 3년(36개월)에 원금을 나눠 갚는다
 *  - 원금의 70%는 3개월마다 균등분할(12회), 30%는 만기에 일시상환
 *  - 거치기간에도 이자는 난다
 *  - 보증서부 대출은 보증료(연 %)가 잔액에 붙는다
 *
 * 금리는 연 이율(%)이고, 이자 계산은 월 단위 단리(잔액 × 연이율 ÷ 12)다.
 * 화면 표시를 위해 원 단위로 반올림하고, 마지막 회차에서 반올림 오차를 흡수한다.
 */

export type RepayMethod = "split70" | "equal-payment" | "equal-principal";

export interface RepayInput {
  /** 대출금(원) */
  principal: number;
  /** 연 금리(%) */
  annualRate: number;
  /** 거치기간(년) — 이자만 납부 */
  graceYears: number;
  /** 상환기간(년) — 거치 후 원금을 나눠 갚는 기간 */
  repayYears: number;
  method: RepayMethod;
  /** 보증료 연 이율(%) — 없으면 0 */
  guaranteeFeeRate: number;
}

export interface RepayRow {
  month: number;
  payment: number;
  principal: number;
  interest: number;
  fee: number;
  balance: number;
}

export interface RepayResult {
  rows: RepayRow[];
  months: number;
  graceMonths: number;
  totalPayment: number;
  totalPrincipal: number;
  totalInterest: number;
  totalFee: number;
  /** 거치기간의 월 납부액(이자+보증료) */
  gracePayment: number;
  /** 첫 상환 회차(원금이 섞이는 달) 납부액 */
  firstRepayment: number;
  /** 가장 많이 내는 달의 납부액과 그 달 */
  peakPayment: number;
  peakMonth: number;
  /** 전체 기간 월 평균 납부액 */
  monthlyAverage: number;
}

const round = (n: number) => Math.round(n);

function clampInput(input: RepayInput): Required<RepayInput> {
  return {
    principal: Math.max(0, Math.round(input.principal || 0)),
    annualRate: Math.max(0, input.annualRate || 0),
    graceYears: Math.max(0, input.graceYears || 0),
    repayYears: Math.max(0, input.repayYears || 0),
    method: input.method,
    guaranteeFeeRate: Math.max(0, input.guaranteeFeeRate || 0),
  };
}

/** 원리금균등 월 납입액 */
export function annuityPayment(principal: number, annualRate: number, months: number): number {
  if (months <= 0) return principal;
  const r = annualRate / 100 / 12;
  if (r === 0) return round(principal / months);
  const factor = Math.pow(1 + r, months);
  return round((principal * r * factor) / (factor - 1));
}

/** 원리금균등 스케줄 */
export function equalPaymentRows(principal: number, annualRate: number, months: number): RepayRow[] {
  const rows: RepayRow[] = [];
  const r = annualRate / 100 / 12;
  const pay = annuityPayment(principal, annualRate, months);
  let balance = principal;
  for (let m = 1; m <= months; m++) {
    const interest = round(balance * r);
    let principalPart = pay - interest;
    if (m === months) principalPart = balance;
    const payment = principalPart + interest;
    balance = Math.max(0, balance - principalPart);
    rows.push({ month: m, payment, principal: principalPart, interest, fee: 0, balance });
  }
  return rows;
}

/**
 * 소진공 표준 구조 — 거치 후 70%는 3개월마다 분할, 30%는 만기 일시상환.
 * 분할 횟수는 상환기간 안의 3개월 주기 수(최소 1회).
 */
export function split70Rows(
  principal: number,
  annualRate: number,
  graceMonths: number,
  repayMonths: number,
): RepayRow[] {
  const rows: RepayRow[] = [];
  const r = annualRate / 100 / 12;
  const installments = Math.max(1, Math.floor(repayMonths / 3));
  const firstPart = round(principal * 0.7);
  const lastPart = principal - firstPart;
  const perStep = Math.floor(firstPart / installments);
  let balance = principal;

  for (let m = 1; m <= graceMonths + repayMonths; m++) {
    const interest = round(balance * r);
    let principalPart = 0;
    if (m > graceMonths) {
      const stepCount = m - graceMonths;
      if (stepCount % 3 === 0 || m === graceMonths + repayMonths) {
        const stepNo = Math.ceil(stepCount / 3);
        principalPart += stepNo <= installments ? perStep : 0;
      }
      if (m === graceMonths + repayMonths) {
        // 남은 원금(분할 잔여 + 30%)을 만기에 정리 — 반올림 오차도 여기서 흡수
        principalPart = balance;
        void lastPart;
      }
    }
    principalPart = Math.min(principalPart, balance);
    const payment = principalPart + interest;
    balance = Math.max(0, balance - principalPart);
    rows.push({ month: m, payment, principal: principalPart, interest, fee: 0, balance });
  }
  return rows;
}

/** 원금균등 스케줄 (거치 후) */
export function equalPrincipalRows(
  principal: number,
  annualRate: number,
  graceMonths: number,
  repayMonths: number,
): RepayRow[] {
  const rows: RepayRow[] = [];
  const r = annualRate / 100 / 12;
  const perMonth = repayMonths > 0 ? principal / repayMonths : principal;
  let balance = principal;
  for (let m = 1; m <= graceMonths + repayMonths; m++) {
    const interest = round(balance * r);
    let principalPart = 0;
    if (m > graceMonths) {
      principalPart = m === graceMonths + repayMonths ? balance : round(perMonth);
      principalPart = Math.min(principalPart, balance);
    }
    const payment = principalPart + interest;
    balance = Math.max(0, balance - principalPart);
    rows.push({ month: m, payment, principal: principalPart, interest, fee: 0, balance });
  }
  return rows;
}

/** 보증료를 잔액 기준으로 붙이고 합계를 낸다 */
export function simulateRepayment(input: RepayInput): RepayResult {
  const v = clampInput(input);
  const graceMonths = Math.round(v.graceYears * 12);
  const repayMonths = Math.round(v.repayYears * 12);

  let rows: RepayRow[];
  if (v.method === "equal-payment") {
    rows = equalPaymentRows(v.principal, v.annualRate, graceMonths + repayMonths);
  } else if (v.method === "equal-principal") {
    rows = equalPrincipalRows(v.principal, v.annualRate, graceMonths, repayMonths);
  } else {
    rows = split70Rows(v.principal, v.annualRate, graceMonths, repayMonths);
  }

  if (v.guaranteeFeeRate > 0) {
    const feeRate = v.guaranteeFeeRate / 100 / 12;
    rows = rows.map((row) => {
      const fee = Math.round((row.balance + row.principal) * feeRate);
      return { ...row, fee, payment: row.payment + fee };
    });
  }

  const totalPayment = rows.reduce((s, r) => s + r.payment, 0);
  const totalPrincipal = rows.reduce((s, r) => s + r.principal, 0);
  const totalInterest = rows.reduce((s, r) => s + r.interest, 0);
  const totalFee = rows.reduce((s, r) => s + r.fee, 0);
  const graceRows = rows.filter((r) => r.month <= graceMonths);
  const afterGrace = rows.filter((r) => r.month > graceMonths);
  const peak = rows.reduce((a, b) => (b.payment > a.payment ? b : a), rows[0] ?? { month: 0, payment: 0 } as RepayRow);

  return {
    rows,
    months: rows.length,
    graceMonths,
    totalPayment,
    totalPrincipal,
    totalInterest,
    totalFee,
    gracePayment: graceRows.length ? graceRows[0].payment : 0,
    firstRepayment: afterGrace.length ? afterGrace[0].payment : 0,
    peakPayment: peak?.payment ?? 0,
    peakMonth: peak?.month ?? 0,
    monthlyAverage: rows.length ? round(totalPayment / rows.length) : 0,
  };
}

/* ── 대환대출 절감 ─────────────────────────────────────────
 * 기존 고금리 대출(원리금균등)과 정책 대환대출(원리금균등)을 같은 기간으로 비교한다.
 * 중도상환수수료는 잔액 × 수수료율(%).
 */
export interface RefinanceInput {
  balance: number;
  oldRate: number;
  remainYears: number;
  newRate: number;
  /** 중도상환수수료율(%) — 정책 대환은 보통 없음 */
  prepayFeeRate: number;
}

export interface RefinanceSide {
  monthly: number;
  totalInterest: number;
  totalPayment: number;
}

export interface RefinanceResult {
  months: number;
  old: RefinanceSide;
  next: RefinanceSide;
  monthlySaving: number;
  totalSaving: number;
  feeAmount: number;
  netSaving: number;
  /** 수수료를 회수하는 데 걸리는 개월 (절감이 0 이하면 null) */
  breakEvenMonths: number | null;
}

export function simulateRefinance(input: RefinanceInput): RefinanceResult {
  const balance = Math.max(0, Math.round(input.balance || 0));
  const months = Math.max(1, Math.round((input.remainYears || 0) * 12));
  const oldRows = equalPaymentRows(balance, Math.max(0, input.oldRate || 0), months);
  const newRows = equalPaymentRows(balance, Math.max(0, input.newRate || 0), months);

  const sum = (rows: RepayRow[], key: "payment" | "interest") => rows.reduce((s, r) => s + r[key], 0);
  const oldSide: RefinanceSide = {
    monthly: annuityPayment(balance, Math.max(0, input.oldRate || 0), months),
    totalInterest: sum(oldRows, "interest"),
    totalPayment: sum(oldRows, "payment"),
  };
  const nextSide: RefinanceSide = {
    monthly: annuityPayment(balance, Math.max(0, input.newRate || 0), months),
    totalInterest: sum(newRows, "interest"),
    totalPayment: sum(newRows, "payment"),
  };

  const monthlySaving = oldSide.monthly - nextSide.monthly;
  const totalSaving = oldSide.totalInterest - nextSide.totalInterest;
  const feeAmount = Math.round((balance * Math.max(0, input.prepayFeeRate || 0)) / 100);
  const netSaving = totalSaving - feeAmount;

  return {
    months,
    old: oldSide,
    next: nextSide,
    monthlySaving,
    totalSaving,
    feeAmount,
    netSaving,
    breakEvenMonths: monthlySaving > 0 ? Math.ceil(feeAmount / monthlySaving) : null,
  };
}
