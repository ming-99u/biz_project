// 비즈모아 2026-12-23 점검에서 고친 것 (node tests/ux-2026-12-23.test.cjs)
//   · 128485 FAQ: 한도 문구가 괄호로 끝나면 다음 문장이 붙던 것 — clause() 가 "입니다." 를 붙인다
//   · 128485·128484 PDF 발췌: 글자 순서가 뒤섞인 줄(`…모집공고2027`, `바우처( ( ) )`, `차( 1 )`)은 발췌에서 뺀다
const assert = require("node:assert/strict");
const { load } = require("./_load.cjs");

const faq = load("faq");
const programs = load("programs");

// ── 1) FAQ 한도 문구 + 다음 문장 (128485) ───────────────────────────
const items = faq.programFaq({
  targets: ["「중소기업기본법」상 중소·중견기업"],
  amountText: "최대 2억원(첨단제조·기후에너지 확장단계)",
  periodText: "2026-12-21 ~ 2027-01-08",
});
const money = items.find((item) => /얼마/.test(item.q));
assert.ok(money, "금액 문답이 있다");
assert.equal(
  money.a,
  "지원 금액은 최대 2억원(첨단제조·기후에너지 확장단계)입니다. 신청 기간은 2026년 12월 21일부터 2027년 1월 8일까지입니다.",
  "괄호로 끝나는 한도 문구 뒤에 마침표·서술어가 붙어 다음 문장과 이어지지 않는다",
);
assert.ok(!money.a.includes("단계) 신청"), "') 신청' 으로 붙지 않는다");

// 괄호 안이 이미 서술어로 끝나면 예전처럼 그대로 — "입니다." 를 붙이지 않는다
const target = faq.programFaq({ targets: ["부산시에 사업장을 둔 소기업·소상공인(세부 자금마다 조건이 달라요)"] });
assert.equal(target[0].a, "지원 대상은 부산시에 사업장을 둔 소기업·소상공인(세부 자금마다 조건이 달라요)");

// 괄호로 끝나지 않는 값은 예전처럼 "입니다."
const plain = faq.programFaq({ amountText: "업체당 5천만원 이내" });
assert.equal(plain[0].a, "지원 금액은 업체당 5천만원 이내입니다.");

// ── 2) PDF 발췌 뒤섞인 줄 거르기 (128485 · 128484) ───────────────────
function withText(attachment_text, name) {
  return { id: "bizinfo:PBLN_1", name, attachment_text };
}
const raw128485 = [
  "산업통상부 공고 제 호2026-757",
  "년도 수출지원기반활용사업 참여기업 모집공고2027",
  "산업통상부 소관 산업 패키지 바우처( ( ) )",
  "중소 중견기업의 해외진출 경쟁력 강화를 위한",
  "소 중견 기업이 자사의 업종 수출역량 애로 상황에 맞춰 수출",
  "지원 서비스를 자유롭게 선택하여 이용함으로써 수출시장 다변화",
  "및 수출 경쟁력을 강화하고 통상 애로를 극복할 수 있도록 지원",
].join("\n");
const q485 = programs.excerpt(withText(raw128485, "2027년 수출지원기반활용사업 참여기업 모집 공고(산업 패키지 바우처)"), 4);
assert.ok(!q485.some((line) => /공고2027/.test(line)), "해가 낱말 끝에 붙은 줄은 뺀다");
assert.ok(!q485.some((line) => line.includes("( ( ) )")), "빈 괄호가 겹친 줄은 뺀다");
assert.ok(!q485.some((line) => line.startsWith("소 중견")), "낱말 중간에서 잘린 한 글자로 시작하는 줄은 뺀다");
assert.ok(q485.some((line) => line.includes("수출시장 다변화")), "깨끗한 문장은 남는다");
assert.ok(q485.length >= 2, "깨끗한 줄이 둘 이상이면 발췌 블록을 그대로 보여 준다");
assert.ok(q485.every((line) => !/[가-힣]\d{4}\s*$/.test(line) && !/\(\s*\)/.test(line)));

const raw128484 = [
  "산업통상부 소관 긴급대응바우처 차( 1 )",
  "중소 중견기업의 통상 애로 해소 지원을 위한 산업통상부 긴급",
  "대응바우처 차 참여기업 모집 계획을 다음과 같이 공고합니다",
].join("\n");
const q484 = programs.excerpt(withText(raw128484, "2027년 수출지원기반활용사업 참여기업 모집 공고(긴급대응바우처 1차)"), 4);
assert.ok(!q484.some((line) => line.includes("( 1 )")), "안쪽이 공백으로 뜬 괄호 줄은 뺀다");
assert.equal(q484[0], "중소 중견기업의 통상 애로 해소 지원을 위한 산업통상부 긴급");
assert.ok(q484.some((line) => line.includes("참여기업 모집 계획을 다음과 같이 공고합니다")));

console.log("ux-2026-12-23.test 통과");
