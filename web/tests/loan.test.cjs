// 상환·대환 계산 — 소진공 표준 구조(70% 3개월 분할 + 30% 만기), 원리금균등, 대환 절감.
const assert = require("node:assert/strict");
const { load } = require("./_load.cjs");

const loan = load("loan");

const near = (actual, expected, tolerance, label) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: ${actual} (기대 ${expected} ± ${tolerance})`,
  );
};

// ── 원리금균등 공식: 1,000만원 · 연 6% · 12개월 = 860,664원 ─────────
near(loan.annuityPayment(10_000_000, 6, 12), 860_664, 2, "원리금균등 월 납입액");
near(loan.annuityPayment(10_000_000, 0, 10), 1_000_000, 0, "무이자 원리금균등");

// ── 소진공 표준: 5,000만원 · 4.72% · 거치 2년 + 상환 3년 ────────────
const base = loan.simulateRepayment({
  principal: 50_000_000,
  annualRate: 4.72,
  graceYears: 2,
  repayYears: 3,
  method: "split70",
  guaranteeFeeRate: 0,
});

assert.equal(base.months, 60, "거치 24 + 상환 36 = 60개월");
assert.equal(base.graceMonths, 24);
near(base.totalPrincipal, 50_000_000, 60, "원금 합계는 대출금과 같아야 한다(반올림 오차 허용)");
assert.equal(base.rows[base.rows.length - 1].balance, 0, "마지막 회차 뒤 잔액은 0");
near(base.gracePayment, 196_667, 2, "거치 중 월 이자 = 5천만 × 4.72% ÷ 12");

// 30%는 만기에 몰린다 — 마지막 회차가 가장 크다
assert.equal(base.peakMonth, 60, "70/30 구조는 마지막 달 납부액이 가장 크다");
assert.ok(base.peakPayment > 15_000_000, "만기 회차에는 원금 30%(1,500만원)가 포함된다");

// 이자는 거치 이자(약 472만) + 상환기간 이자(약 460만) = 900만원 안팎
assert.ok(base.totalInterest > 8_000_000 && base.totalInterest < 10_500_000, `총 이자 범위: ${base.totalInterest}`);
assert.equal(base.totalFee, 0);
assert.equal(base.totalPayment, base.totalPrincipal + base.totalInterest);

// 70% 분할은 3개월마다 일어난다 (24+3, 27, 30 …)
const quarterly = base.rows.filter((row, index) => row.principal > 0 && row.principal < 15_000_000).map((row) => row.month);
assert.deepEqual(quarterly.slice(0, 4), [27, 30, 33, 36], "거치가 끝난 뒤 3개월마다 원금을 나눈다");

// ── 보증료를 넣으면 총 보증료가 잔액에 비례해 늘어난다 ─────────────
const withFee = loan.simulateRepayment({
  principal: 50_000_000,
  annualRate: 4.72,
  graceYears: 2,
  repayYears: 3,
  method: "split70",
  guaranteeFeeRate: 0.8,
});
assert.ok(withFee.totalFee > 0, "보증료율을 넣으면 보증료가 계산된다");
assert.ok(withFee.totalPayment > base.totalPayment, "보증료만큼 총 납부액이 늘어난다");
assert.ok(withFee.totalInterest <= base.totalInterest + 60, "보증료는 이자와 따로 계산된다");

// ── 원금균등: 첫 달이 가장 많고 점점 줄어든다 ──────────────────────
const equalPrincipal = loan.simulateRepayment({
  principal: 30_000_000,
  annualRate: 4.12,
  graceYears: 0,
  repayYears: 3,
  method: "equal-principal",
  guaranteeFeeRate: 0,
});
assert.equal(equalPrincipal.months, 36);
assert.equal(equalPrincipal.rows[0].month, 1);
assert.ok(equalPrincipal.rows[0].payment > equalPrincipal.rows[35].payment, "원금균등은 첫 달이 가장 많다");
near(equalPrincipal.totalPrincipal, 30_000_000, 40, "원금균등 원금 합계");

// ── 거치가 길면 월 납부액은 줄고 총 이자는 늘어난다 ────────────────
const shortGrace = loan.simulateRepayment({ principal: 50_000_000, annualRate: 4.72, graceYears: 1, repayYears: 3, method: "split70", guaranteeFeeRate: 0 });
assert.ok(base.totalInterest > shortGrace.totalInterest, "거치 2년이 1년보다 총 이자가 많다");

// ── 0원·음수 입력도 터지지 않는다 ──────────────────────────────────
const zero = loan.simulateRepayment({ principal: 0, annualRate: 0, graceYears: 0, repayYears: 0, method: "split70", guaranteeFeeRate: 0 });
assert.equal(zero.totalPayment, 0);

// ── 대환 절감: 5,000만원 9.5% 5년 → 4.5% ─────────────────────────
const refi = loan.simulateRefinance({ balance: 50_000_000, oldRate: 9.5, remainYears: 5, newRate: 4.5, prepayFeeRate: 0 });
assert.equal(refi.months, 60);
assert.ok(refi.old.monthly > refi.next.monthly, "대환 쪽 월 납부액이 적다");
assert.ok(refi.monthlySaving > 50_000, `월 절감액이 의미 있어야 한다: ${refi.monthlySaving}`);
assert.ok(refi.totalSaving > 3_000_000, `총 이자 절감: ${refi.totalSaving}`);
assert.equal(refi.feeAmount, 0);
assert.equal(refi.netSaving, refi.totalSaving);
assert.equal(refi.breakEvenMonths, 0, "수수료가 0이면 회수할 것이 없다(0개월)");

// 수수료가 있으면 순 절감이 줄고 회수 개월이 나온다
const withFeeRefi = loan.simulateRefinance({ balance: 50_000_000, oldRate: 9.5, remainYears: 5, newRate: 4.5, prepayFeeRate: 1 });
assert.equal(withFeeRefi.feeAmount, 500_000);
assert.equal(withFeeRefi.netSaving, refi.totalSaving - 500_000);
assert.ok(withFeeRefi.breakEvenMonths > 0, "수수료 회수 개월이 계산된다");

// 금리가 같으면 절감 0
const same = loan.simulateRefinance({ balance: 20_000_000, oldRate: 4.5, remainYears: 3, newRate: 4.5, prepayFeeRate: 0 });
assert.equal(same.totalSaving, 0);
assert.equal(same.breakEvenMonths, null);

console.log("loan.test.cjs 통과");
