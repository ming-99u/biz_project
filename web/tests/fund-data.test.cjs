// 정책자금 18개 상품의 한도·기간이 비어 있지 않은지 — 2026-12-04 이전에는 36칸 중 33칸이 "공고 확인"이었다.
const assert = require("node:assert/strict");
const { load } = require("./_load.cjs");

const funds = load("funds");

const products = funds.FUNDS;
assert.equal(products.length, 18, `상품 ${products.length}개 — 18개여야 한다`);

const empty = products.filter((fund) => !fund.limitText || fund.limitText === "공고 확인" || !fund.termText || fund.termText === "공고 확인");
assert.equal(
  empty.length,
  0,
  `한도·기간이 비어 있는 상품: ${empty.map((fund) => fund.id).join(", ")}`,
);

// 금액이 적힌 칸은 원·만원 단위가 보여야 한다 (문자 깨짐·빈 문자열 방지)
for (const fund of products) {
  assert.match(fund.limitText, /억|만원|원/, `${fund.id}: 한도 문구에 금액이 없다 (${fund.limitText})`);
  assert.match(fund.termText, /년/, `${fund.id}: 기간 문구에 햇수가 없다 (${fund.termText})`);
}

// 특수자금(재해·호우피해·장애인·홈플러스피해)은 따로 표시된다 — 일반 자금 1면을 차지하지 않게
const special = products.filter((fund) => fund.special).map((fund) => fund.id).sort();
assert.deepEqual(special, ["disabled", "disaster", "geoje-agency", "geoje-direct", "homeplus"]);
assert.equal(funds.GENERAL_FUNDS.length, 13, "일반 자금 13개");
assert.equal(funds.SPECIAL_FUNDS.length, 5, "특수자금 5개");

// 한도·기간은 공고 제2026–616호 표에서 옮긴 값 — 대표 상품으로 확인
const general = products.find((fund) => fund.id === "general-stability");
assert.equal(general.limitText, "연 7,000만원");
const innovation = products.find((fund) => fund.id === "innovation-growth");
assert.match(innovation.limitText, /운전 2억/);
assert.match(innovation.termText, /시설 8년/);

// DB 규칙이 "공고 확인"으로 덮어써도 표가 다시 비지 않는다
const rules = {
  quarterLabel: "2026년 4분기",
  baseRate: 4.12,
  products: products.map((fund) => ({
    id: fund.id,
    rate: fund.rate,
    baseRate: fund.baseRate,
    spread: fund.spread,
    rateType: fund.rateType,
    limitAnnualManwon: null,
    limitText: "공고 확인",
    termText: "공고 확인",
    repayText: "공고 확인",
  })),
};
const merged = funds.fundsWithRules(rules).find((fund) => fund.id === "small-maker");
assert.equal(merged.limitText, "연간 운전 1억 · 시설 5억", "DB 의 '공고 확인'이 공고문 값을 덮으면 안 된다");
assert.match(merged.termText, /운전 5년/);

console.log("fund-data: OK");
