// 2026-12-27 4개 사이트 통합 점검 → 비즈모아 개선 PR
//
// 지키려는 것
//  1) 시군 농업·에너지 단독 공고(여수시 농업기술보급·진주시 농산물 유통분야·AI 기반 분산에너지 특화지역)는
//     목록·API 에서 빠진다 — 수집 필터(selection.py OUT_OF_SCOPE_KEYWORDS)와 같은 목록.
//  2) `공동영농` 은 넣지 않는다 — 공개 중인 128370(2027년 공동영농 확산지원)까지 같이 빠지기 때문.
//  3) 너무 넓은 문구(`농산물 유통`·`분산에너지`)는 거르지 않는다 — 공개 공고를 지우지 않게.
const assert = require("node:assert/strict");
const { load } = require("./_load.cjs");

const filter = load("program-filter");

for (const name of [
  "[전남광주] 여수시 2027년 농업기술보급 시범사업 신청 공고",
  "[경남] 진주시 2027년 농산물 유통분야 지원사업 추진계획 공고",
  "2026년 3차 AI 기반 분산에너지 특화지역 지원 사업 공고",
]) {
  assert.equal(filter.isOffTopic({ name, hashtags: [] }), true, name);
}

assert.equal(filter.isOffTopic({ name: "[충남] 2027년 공동영농 확산지원 사업 공고", hashtags: [] }), false, "공동영농은 남긴다");
assert.equal(
  filter.isOffTopic({ name: "[충남] 공주시 농산물 유통시설 현대화 지원 공고", hashtags: [] }),
  false,
  "넓은 문구 `농산물 유통` 은 거르지 않는다",
);
assert.equal(
  filter.isOffTopic({ name: "분산에너지 활성화 특별법 시행 안내", hashtags: [] }),
  false,
  "넓은 문구 `분산에너지` 는 거르지 않는다",
);
assert.equal(
  filter.isOffTopic({ name: "소상공인 농산물 유통분야 판로 지원", hashtags: [] }),
  false,
  "소상공인 공고는 남긴다",
);

console.log("ux-2026-12-27: ok");
