// 3분 자가진단 — 공고의 신청대상·융자제한을 규칙으로 옮긴 결과가 맞는지.
const assert = require("node:assert/strict");
const { load } = require("./_load.cjs");

const sc = load("self-check");

const profile = (overrides = {}, flags = {}) => ({
  ...sc.EMPTY_PROFILE,
  ...overrides,
  flags: { ...sc.EMPTY_PROFILE.flags, ...flags },
});

const verdictOf = (result, id) => result.judgements.find((j) => j.fund.id === id).verdict;
const reasonsOf = (result, id) => result.judgements.find((j) => j.fund.id === id).reasons.join(" ");

// 기본값: 음식점·업력 3년·연매출 8,000만원·근로자 1인·만 40세·NCB 820·수도권
const base = sc.runSelfCheck(sc.EMPTY_PROFILE);
assert.equal(base.judgements.length, 18);
assert.equal(verdictOf(base, "general-stability"), "eligible", "일반경영안정자금은 업력 무관");
assert.equal(verdictOf(base, "small-maker"), "excluded", "제조업이 아니면 소공인특화자금 제외");
assert.match(reasonsOf(base, "small-maker"), /제조업/);
assert.equal(verdictOf(base, "youth-hire"), "excluded", "만 40세·청년 근로자 없음");
assert.equal(verdictOf(base, "credit-weak"), "check", "NCB 820 은 대상 범위지만 교육 이수 필요");
assert.match(reasonsOf(base, "credit-weak"), /신용관리 교육/);
assert.equal(verdictOf(base, "disabled"), "excluded");
assert.equal(verdictOf(base, "disaster"), "excluded");
assert.equal(verdictOf(base, "refinance"), "check", "중·저신용 조건은 맞고 고금리 대출 확인 필요");

// 조건 충족 상품의 연간 한도 합계
assert.equal(base.estimatedAnnualLimitManwon, 7000, "일반경영안정자금 7,000만원");
assert.equal(base.hasUnknownLimit, false);
assert.equal(base.blockingReasons.length, 0);

// ── 상시근로자 기준 초과 → 모든 상품 제외 ──────────────────────────
const manyStaff = sc.runSelfCheck(profile({ employees: 5 }));
assert.ok(manyStaff.blockingReasons.length > 0);
assert.match(manyStaff.blockingReasons.join(" "), /상시근로자/);
assert.equal(manyStaff.eligible.length, 0, "공통 요건에서 걸리면 조건 충족이 없다");

// 제조업은 10인 미만까지 소상공인
const factory = sc.runSelfCheck(profile({ businessTypeId: "manufacturing", employees: 7 }));
assert.equal(verdictOf(factory, "small-maker"), "eligible", "제조업 7인은 소공인특화자금 대상");
assert.equal(verdictOf(factory, "general-stability"), "eligible");

// ── 융자제외 업종 ────────────────────────────────────────────────
const realEstate = sc.runSelfCheck(profile({ businessTypeId: "realestate" }));
assert.match(realEstate.blockingReasons.join(" "), /부동산업/);
assert.equal(realEstate.eligible.length, 0);

// ── 청년·업력 3년 미만 ────────────────────────────────────────────
const young = sc.runSelfCheck(profile({ age: 30, years: 2 }));
assert.equal(verdictOf(young, "youth-hire"), "eligible", "청년 + 업력 3년 미만");

// 청년이지만 업력이 길고 청년 근로자 없음 → 확인 필요(사유 설명)
const youngOld = sc.runSelfCheck(profile({ age: 32, years: 5 }));
assert.equal(verdictOf(youngOld, "youth-hire"), "check");
assert.match(reasonsOf(youngOld, "youth-hire"), /업력/);

// ── 신용취약 + 교육 이수 → 조건 충족, 대환도 가능 ─────────────────
const weakCredit = sc.runSelfCheck(
  profile({ creditScore: 700 }, { creditEducation: true, hasHighRateLoan: true }),
);
assert.equal(verdictOf(weakCredit, "credit-weak"), "eligible");
assert.equal(verdictOf(weakCredit, "refinance"), "eligible");

// 신용점수가 높으면 취약·대환 모두 제외
const goodCredit = sc.runSelfCheck(profile({ creditScore: 950 }));
assert.equal(verdictOf(goodCredit, "credit-weak"), "excluded");
assert.equal(verdictOf(goodCredit, "refinance"), "excluded");

// ── 일시적경영애로(직접): 매출 1억 400만 미만 + 업력 7년 미만 ──────
assert.equal(verdictOf(base, "temp-hardship"), "check", "요건은 맞고 사유 확인 필요");
const bigRevenue = sc.runSelfCheck(profile({ annualRevenue: 300_000_000 }));
assert.equal(verdictOf(bigRevenue, "temp-hardship"), "excluded");
assert.match(reasonsOf(bigRevenue, "temp-hardship"), /연매출/);

// ── 특수 요건 상품은 확인서가 있어야 대상 ─────────────────────────
const certified = sc.runSelfCheck(
  profile({}, { hasDisability: true, hasDisasterCert: true, hasHomeplusDamage: true, hasGeojeDamage: true }),
);
assert.equal(verdictOf(certified, "disabled"), "eligible");
assert.equal(verdictOf(certified, "disaster"), "eligible");
assert.equal(verdictOf(certified, "homeplus"), "eligible");
assert.equal(verdictOf(certified, "geoje-agency"), "eligible");
// 2026-12-04: 재해·장애인 자금의 한도가 공고문(제2026-616호)에서 확인됐다 — 예상 한도 합계에 함께 잡힌다.
// 일반 7,000 + 장애인 10,000 + 재해 10,000 + 홈플러스 10,000 (지역 특수자금 2건은 한도 미확정)
assert.equal(certified.estimatedAnnualLimitManwon, 37000, "일반 7,000 + 장애인·재해·홈플러스 10,000씩");

// ── 체납·휴폐업은 전체 제외 ──────────────────────────────────────
const delinquent = sc.runSelfCheck(profile({}, { hasTaxDelinquency: true }));
assert.match(delinquent.blockingReasons.join(" "), /체납/);
assert.equal(delinquent.eligible.length, 0);

const closed = sc.runSelfCheck(profile({}, { isClosed: true }));
assert.match(closed.blockingReasons.join(" "), /휴·폐업/);

// ── 우대금리 예상: 비수도권 0.2 + 여성 0.1 ────────────────────────
assert.equal(sc.preferenceSum(profile({ region: "비수도권" }, { isWoman: true })), 0.3);
assert.equal(sc.preferenceSum(sc.EMPTY_PROFILE), 0);

// 우대를 반영한 금리가 상품 카드에 실린다
const discounted = sc.runSelfCheck(profile({ region: "비수도권" }));
const generalJudgement = discounted.judgements.find((j) => j.fund.id === "general-stability");
assert.equal(generalJudgement.rateAfterPreference, 4.52, "4.72 - 0.2 = 4.52");

// ── 업종 목록: 상시근로자 기준 ───────────────────────────────────
const byId = Object.fromEntries(sc.BUSINESS_TYPES.map((type) => [type.id, type]));
assert.equal(byId.manufacturing.employeeLimit, 10);
assert.equal(byId.construction.employeeLimit, 10);
assert.equal(byId.transport.employeeLimit, 10);
assert.equal(byId.mining.employeeLimit, 10);
assert.equal(byId.retail.employeeLimit, 5);
assert.equal(byId.realestate.excluded, true);

console.log("self-check.test.cjs 통과");
