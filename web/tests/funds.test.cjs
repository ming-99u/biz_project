// 정책자금 상품 데이터 — 2026년 4분기 소진공 금리표를 옮긴 값이 서로 맞는지.
const assert = require("node:assert/strict");
const { load } = require("./_load.cjs");

const funds = load("funds");

const F = funds.FUNDS;
assert.equal(F.length, 18, "2026년 4분기 공식 금리표의 현재 상품은 18개다");

// id 중복 없음
assert.equal(new Set(F.map((f) => f.id)).size, F.length, "상품 id 는 유일해야 한다");

// 방식별 개수 — 공식 표: 직접대출 10, 대리대출 8
const direct = F.filter((f) => f.channel === "직접대출");
const agency = F.filter((f) => f.channel === "대리대출");
assert.equal(direct.length, 10);
assert.equal(agency.length, 8);

for (const fund of F) {
  assert.ok(fund.name && fund.target, `${fund.id}: 이름과 대상이 있어야 한다`);
  assert.ok(fund.rate > 0 && fund.rate < 10, `${fund.id}: 금리 범위`);
  if (fund.rateType === "변동") {
    assert.equal(fund.baseRate, 4.12, `${fund.id}: 4분기 기준금리`);
    const expected = Number((fund.baseRate + fund.spread).toFixed(2));
    assert.equal(fund.rate, expected, `${fund.id}: 기준금리 + 가산 = 적용금리`);
  } else {
    assert.equal(fund.baseRate, null, `${fund.id}: 고정금리는 기준금리가 없다`);
    assert.equal(fund.spread, null, `${fund.id}: 고정금리는 가산금리가 없다`);
    assert.equal(fund.prefersApplicable, false, `${fund.id}: 고정금리에는 우대금리가 없다`);
  }
}

// 공식 표에서 확인한 대표 값
const rate = (id) => F.find((f) => f.id === id).rate;
assert.equal(rate("innovation-growth"), 4.52);
assert.equal(rate("credit-weak"), 5.72);
assert.equal(rate("temp-hardship"), 4.12);
assert.equal(rate("retry-general"), 5.72);
assert.equal(rate("retry-hope"), 4.72);
assert.equal(rate("retry-leap"), 4.52);
assert.equal(rate("homeplus"), 2.5);
assert.equal(rate("geoje-direct"), 1.5);
assert.equal(rate("small-maker"), 4.72);
assert.equal(rate("general-stability"), 4.72);
assert.equal(rate("disaster"), 2.0);
assert.equal(rate("temp-hardship-agency"), 4.12);
assert.equal(rate("disabled"), 2.0);
assert.equal(rate("youth-hire"), 4.12);
assert.equal(rate("refinance"), 4.5);
assert.equal(rate("geoje-agency"), 1.4);

// 일반경영안정자금 — 공고에서 확인한 한도·기간
const general = F.find((f) => f.id === "general-stability");
assert.equal(general.limitAnnualManwon, 7000, "연 7,000만원");
assert.equal(general.limitText, "연 7,000만원");
assert.match(general.termText, /5년/);
assert.match(general.repayText, /70%/);

// 우대금리
assert.equal(funds.MAX_PREFERENTIAL_RATE, 0.8);
assert.equal(funds.PREFERENTIALS.length, 5);
assert.equal(funds.PREFERENTIALS.reduce((sum, p) => sum + p.rate, 0), 0.8, "우대 5유형 합계가 최대치와 같다");
assert.equal(funds.rateWithPreference(general), 3.92, "4.72 - 0.8 = 3.92");
assert.equal(funds.rateWithPreference(general, 0.3), 4.42);
assert.equal(funds.rateWithPreference(general, 5), 3.92, "최대 0.8%p 를 넘지 않는다");
assert.equal(funds.rateWithPreference(F.find((f) => f.id === "refinance")), 4.5, "고정금리 상품은 그대로");

// 정렬
const sorted = funds.fundsByRate(F);
assert.equal(sorted[0].rate, 1.4);
assert.ok(sorted[sorted.length - 1].rate >= sorted[0].rate);

// 금리 표기
assert.equal(funds.rateText(4.5), "4.5%");
assert.equal(funds.rateText(4.72), "4.72%");

console.log("funds.test.cjs 통과");
