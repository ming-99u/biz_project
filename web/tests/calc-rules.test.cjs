// 계산기·금리표 기준값 — 기본값(JSON)·DB 덮어쓰기 병합·상품표 반영·자가진단 기준
// node tests/calc-rules.test.cjs
const assert = require("node:assert/strict");
const { load } = require("./_load.cjs");

const rules = load("calc-rules");
const file = load("../data/calc-rules.json");
const fundsLib = load("funds");
const selfCheck = load("self-check");

// ── 기본값은 web/data/calc-rules.json 그대로 ─────────────────────────────
assert.deepEqual(rules.CALC_RULE_SLUGS.slice().sort(), ["funds", "refinance", "repay", "self-check"]);
assert.equal(rules.DEFAULT_CALC_RULES.funds.baseRate, 4.12);
assert.equal(rules.DEFAULT_CALC_RULES.funds.quarterLabel, "2026년 4분기");
assert.equal(rules.DEFAULT_CALC_RULES.funds.products.length, 18);
assert.equal(rules.DEFAULT_CALC_RULES.refinance.rate, 4.5);
assert.equal(rules.DEFAULT_CALC_RULES.repay.standard.splitRatio, 0.7);
assert.equal(rules.DEFAULT_CALC_RULES["self-check"].creditWeakMax, 839);
assert.ok(file.funds && file.funds.products.length === 18, "원본 JSON 을 읽었다");

// 기본값끼리 어긋나지 않는가 — 코드 상품표와 파일 상품 목록
assert.deepEqual(
  rules.DEFAULT_CALC_RULES.funds.products.map((p) => p.id).sort(),
  fundsLib.FUNDS.map((f) => f.id).sort(),
  "파일의 products 는 코드 상품표와 같은 id 집합이어야 한다",
);
for (const product of rules.DEFAULT_CALC_RULES.funds.products) {
  const code = fundsLib.FUNDS.find((f) => f.id === product.id);
  assert.equal(product.rate, code.rate, `${product.id} 금리가 파일과 코드에서 같아야 한다`);
}

// ── 병합: 보내지 않은 칸은 그대로 ───────────────────────────────────────
const merged = rules.mergeCalcRule("funds", { baseRate: 4.2 });
assert.equal(merged.baseRate, 4.2);
assert.equal(merged.quarterLabel, "2026년 4분기");
assert.deepEqual(merged.products.map((p) => p.rate), rules.DEFAULT_CALC_RULES.funds.products.map((p) => p.rate));

// ── 상품 배열은 id 로 맞춘다 (일부만·순서 달라도) ───────────────────────
const byId = rules.mergeCalcRule("funds", {
  products: [
    { id: "general-stability", rate: 4.9, spread: 0.78 },
    { id: "youth-hire", rate: 4.3 },
  ],
});
const general = byId.products.find((p) => p.id === "general-stability");
const youth = byId.products.find((p) => p.id === "youth-hire");
const weak = byId.products.find((p) => p.id === "credit-weak");
assert.equal(general.rate, 4.9);
assert.equal(general.spread, 0.78);
assert.equal(general.termText, rules.DEFAULT_CALC_RULES.funds.products.find((p) => p.id === "general-stability").termText);
assert.equal(youth.rate, 4.3);
assert.equal(weak.rate, 5.72); // 보내지 않은 상품은 그대로
assert.equal(byId.products.length, 18); // 상품이 늘거나 줄지 않는다

// ── 모양이 틀린 값은 버린다 ─────────────────────────────────────────────
const bad = rules.mergeCalcRule("funds", { baseRate: "4.2", maxPreferentialRate: null, products: "nope" });
assert.equal(bad.baseRate, 4.12);
assert.equal(bad.maxPreferentialRate, 0.8);
assert.equal(bad.products.length, 18);

// ── 상품표에 규칙 반영: 이름·대상은 그대로, 금리·한도만 바뀐다 ──────────
const products = fundsLib.fundsWithRules(byId);
const patched = products.find((f) => f.id === "general-stability");
assert.equal(patched.rate, 4.9);
assert.equal(patched.name, "일반경영안정자금");
assert.equal(patched.target, fundsLib.FUNDS.find((f) => f.id === "general-stability").target);
assert.equal(products.find((f) => f.id === "credit-weak").rate, 5.72);
assert.equal(products.length, 18);

// 기본값으로 반영하면 코드 상품표와 같다
assert.deepEqual(
  fundsLib.fundsWithRules(rules.DEFAULT_CALC_RULES.funds).map((f) => f.rate),
  fundsLib.FUNDS.map((f) => f.rate),
);

// 우대금리 상한을 넘겨 받지 않는다 (규칙 값이 상한)
assert.equal(fundsLib.rateWithPreference({ ...patched, prefersApplicable: true }, 0.5), 4.4);
assert.equal(fundsLib.rateWithPreference({ ...patched, prefersApplicable: false }, 0.5), 4.9);

// ── 자가진단 기준: 상시근로자·매출·신용 한도를 DB 값으로 바꾸면 판정도 바뀐다 ──
const selfRules = rules.mergeCalcRule("self-check", {
  employeeLimits: { food: 3 },
  revenueSmallWon: 200_000_000,
  creditWeakMax: 900,
});
assert.equal(selfCheck.businessTypeById("food", selfRules).employeeLimit, 3);
assert.equal(selfCheck.businessTypeById("food").employeeLimit, 5); // 기본값

const profile = {
  ...selfCheck.EMPTY_PROFILE,
  businessTypeId: "food",
  employees: 4,
  annualRevenue: 150_000_000,
  creditScore: 880,
  age: 41,
  years: 8,
};
// 기본 기준: 근로자 4명은 5인 미만이라 통과, 매출 1.5억은 1억400만 이상이라 일시적경영애로 제외
const base = selfCheck.runSelfCheck(profile);
const hardshipBase = base.judgements.find((j) => j.fund.id === "temp-hardship");
assert.equal(hardshipBase.verdict, "excluded");
// DB 기준: 근로자 3인 미만이라 소상공인에서 벗어나고, 매출 2억 미만이라 일시적경영애로는 대상
const patchedResult = selfCheck.runSelfCheck(profile, selfRules);
assert.ok(patchedResult.blockingReasons.some((r) => r.includes("상시근로자")), "상시근로자 기준 초과 사유가 붙는다");

console.log("calc-rules checks passed");
