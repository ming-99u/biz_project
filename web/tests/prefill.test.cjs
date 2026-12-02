// URL 파라미터 프리필 — 에이전트가 만든 링크의 값을 검증해 받는지.
const assert = require("node:assert/strict");
const { load } = require("./_load.cjs");

const prefill = load("prefill");

// repay
const repay = prefill.repayPrefill({
  principal: "50,000,000",
  rate: "4.72",
  grace: "1",
  term: "4",
  method: "equal-payment",
  fee: "0.5",
});
assert.deepEqual(repay, { principal: "50000000", rate: "4.72", grace: "1", term: "4", method: "equal-payment", fee: "0.5" });

// 범위 밖·모르는 값은 무시 — 오류 화면 대신 기본값으로 연다
assert.deepEqual(prefill.repayPrefill({ principal: "999", rate: "99", grace: "-1", term: "abc", method: "nope", fee: "50" }), {});
assert.deepEqual(prefill.repayPrefill({}), {});

// 배열로 여러 번 온 값은 첫 번째
assert.equal(prefill.repayPrefill({ rate: ["4.12", "9.9"] }).rate, "4.12");

// refinance
assert.deepEqual(prefill.refinancePrefill({ balance: "30000000", oldRate: "12", years: "3", newRate: "4.5", fee: "1" }), {
  balance: "30000000",
  oldRate: "12",
  years: "3",
  newRate: "4.5",
  fee: "1",
});
assert.deepEqual(prefill.refinancePrefill({ years: "0", newRate: "40" }), {});

// 자가진단 — 업종 id 검증, 플래그 짧은 이름
const me = prefill.selfCheckPrefill({
  type: "retail",
  years: "5",
  age: "45",
  revenue: "80000000",
  employees: "2",
  credit: "850",
  region: "비수도권",
  flags: "woman,creditEducation,모르는것",
});
assert.equal(me.businessTypeId, "retail");
assert.equal(me.years, 5);
assert.equal(me.age, 45);
assert.equal(me.annualRevenue, 80000000);
assert.equal(me.employees, 2);
assert.equal(me.creditScore, 850);
assert.equal(me.region, "비수도권");
assert.deepEqual(me.flags, { isWoman: true, creditEducation: true });

assert.equal(prefill.selfCheckPrefill({ type: "없는업종" }).businessTypeId, undefined);
assert.equal(prefill.selfCheckPrefill({ credit: "2000" }).creditScore, undefined);
assert.equal(prefill.selfCheckPrefill({ region: "제주" }).region, undefined);
// ?flag=woman&flag=disaster (여러 번) 도 받는다
assert.deepEqual(prefill.selfCheckPrefill({ flag: ["woman", "disaster"] }).flags, { isWoman: true, hasDisasterCert: true });

// 금리표 필터
assert.deepEqual(prefill.fundFilterPrefill({ channel: "대리대출", group: "일반경영안정자금", sort: "rate", prefer: "1", q: "청년" }), {
  channel: "대리대출",
  group: "일반경영안정자금",
  sort: "rate",
  prefer: true,
  q: "청년",
});
assert.deepEqual(prefill.fundFilterPrefill({ channel: "전체", sort: "이상한값" }), {});
assert.equal(prefill.fundFilterPrefill({ q: "가".repeat(100) }).q.length, 40);

console.log("prefill.test 통과");
