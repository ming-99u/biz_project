// 2026-12-07 4개 사이트 통합 점검 → 비즈모아 통합 개선 PR
//
// 지키려는 것
//  1) 마감 표기 — 마감일 당일은 `오늘 마감`(D-0 아님), 배지 문구는 한 곳에서만 만든다
//  2) 캐시된 화면 보정 — 상세의 배지·마감 칸은 브라우저가 오늘 날짜로 다시 센다
//  3) `/latest` 404 → `/programs` 301, 상세 meta description 은 줄바꿈 없이 150자
//  4) 상세 JSON-LD 에 validThrough·dateModified
//  5) 핵심 요약과 '공고문에서 뽑은 핵심'이 같은 값(한도·금리)을 두 번 보여 주지 않는다
//  6) 융자 공고 상세 첫 화면의 상환액 미리보기 — 보조금 공고에는 붙이지 않는다
//  7) 지원 대상·서류 칸의 첨부 파일명·머리말·이중 번호·되풀이 말 정리
//  8) Public 저장소에 실명이 남지 않는다
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ── 1) 마감 표기 ────────────────────────────────────────────────
const filter = load("program-filter");
assert.equal(filter.deadlineBadgeText("soon", 0), "오늘 마감", "마감일 당일은 D-0 가 아니라 '오늘 마감'");
assert.equal(filter.deadlineBadgeText("soon", 3), "마감임박 D-3");
assert.equal(filter.deadlineBadgeText("open", 12), "접수중");
assert.equal(filter.deadlineBadgeText("closed", -1), "마감");
assert.equal(filter.deadlineBadgeText("always", null), "상시 접수");
assert.equal(
  filter.deadlineText({ apply_start: "2026-12-01", apply_end: "2026-12-07" }, "soon", 0),
  "2026-12-01 ~ 2026-12-07 (오늘 마감)",
  "마감 칸도 같은 규칙 — 라벨이 '신청 기간'이라 시작일도 함께 쓴다(2026-12-15)",
);
assert.equal(filter.deadlineText({ apply_start: "2026-12-01", apply_end: "2026-12-07" }, "closed", -1), "마감");

// 화면은 `D-${...}` 를 직접 쓰지 않는다 — 문구가 화면마다 달라지지 않게
const detail = read("app/programs/[id]/page.tsx");
assert.match(detail, /DeadlineBadge/, "상세 상단 배지는 브라우저에서 다시 세는 컴포넌트를 쓴다");
assert.match(detail, /DeadlineFact/, "신청 마감 칸도 같은 컴포넌트");
assert.ok(!/` D-\$\{/.test(detail), "상세에서 D-n 을 직접 만들지 않는다");
for (const file of ["components/ProgramsBrowser.tsx", "components/OpenHub.tsx", "components/RelatedPrograms.tsx", "app/page.tsx"]) {
  const source = read(file);
  assert.match(source, /deadlineBadgeText/, `${file}: 배지 문구는 deadlineBadgeText`);
  assert.ok(!/` D-\$\{/.test(source), `${file}: D-n 을 직접 만들지 않는다`);
}

// ── 2) 캐시된 화면 보정 ────────────────────────────────────────
const deadline = read("components/Deadline.tsx");
assert.match(deadline, /"use client"/);
assert.match(deadline, /todayKst\(\)/, "브라우저에서 오늘 날짜로 다시 센다");
assert.match(deadline, /ExpiredNotice/, "배포 뒤 마감된 공고를 알린다");

// ── 3) /latest 301 · meta description ─────────────────────────
const nextConfig = read("next.config.js");
assert.match(nextConfig, /source: "\/latest"/, "/latest 리다이렉트");
assert.match(nextConfig, /destination: "\/programs"/);
assert.match(nextConfig, /statusCode: 301/, "301(영구 이동)");
assert.match(detail, /metaDescription\(program\.summary/, "meta description 은 줄바꿈·마크다운을 걷어낸다");

const site = load("site");
assert.ok(!site.metaDescription("첫 줄입니다.\n둘째 줄입니다.", 150).includes("\n"), "개행이 남지 않는다");
assert.ok(site.metaDescription("가".repeat(200), 150).length <= 150, "150자 제한");

// ── 4) JSON-LD validThrough · dateModified ────────────────────
assert.match(detail, /validThrough/, "신청 마감을 구조화 데이터에 넣는다");
assert.match(detail, /dateModified/, "원문 수정일을 넣는다");

// ── 5) 핵심 요약 중복 제거 ────────────────────────────────────
assert.match(detail, /extraTargets/, "요약에 이미 나온 대상 문장은 목록에서 뺀다");
assert.match(detail, /hasKeyDetail/, "남는 게 없으면 '공고문에서 뽑은 핵심' 구획을 접는다");
assert.ok(!/지원 한도<\/dt>\s*<dd[^>]*>\{filled\(guide\.limit_text/.test(detail), "'공고문에서 뽑은 핵심'의 한도 카드는 요약과 같은 값이라 두지 않는다");

// ── 6) 상환액 미리보기 ────────────────────────────────────────
const preview = load("repay-preview");
const rules = load("calc-rules").DEFAULT_CALC_RULES.repay;
const fund = {
  name: "2026년 중소기업 시설자금 융자지원 계획",
  category: "금융",
  rateText: "연 4.12%",
  limitText: "5억원",
};
const value = preview.repayPreview(fund, rules, 4.12);
assert.ok(value, "융자 공고는 미리보기를 만든다");
assert.equal(value.rate, 4.12, "공고문에서 읽은 금리를 쓴다");
assert.equal(value.principal, 30_000_000, "한도가 커도 예시는 3,000만원");
assert.ok(value.gracePayment > 0, "거치 동안 이자만 내는 금액");
assert.ok(value.firstPrincipalPayment > value.gracePayment, "원금이 섞이는 달은 이자만 내는 달보다 크다");
assert.equal(value.firstPrincipalMonth, 27, "5년(거치 2년) 구조에서 원금은 3개월마다 — 27개월차에 처음 섞인다");
assert.ok(value.peakPayment >= value.firstPrincipalPayment);
assert.match(preview.repayHref(value), /^\/calculator\/repay\?principal=30000000&rate=4\.12&grace=2&term=3&method=split70$/);

const grant = { name: "2026년 소상공인 온라인 홍보 지원사업", category: "내수", summary: "광고비 보조금 지원" };
assert.equal(preview.repayPreview(grant, rules, 4.12), null, "보조금 공고에는 월 상환액을 붙이지 않는다");
const smallLimit = preview.repayPreview({ ...fund, limitText: "50만원" }, rules, 4.12);
assert.equal(smallLimit.principal, 30_000_000, "한도가 예시보다 작아도 대출 한도로 쓰지 않는다(최소 100만원 미만은 무시)");
assert.match(detail, /RepayPreviewCard/);

// ── 7) 글 정리 ────────────────────────────────────────────────
const text = load("text");
assert.equal(text.cleanGuideList(["1. 1 공고문 및 사업계획서"], { numbered: true })[0], "1. 공고문 및 사업계획서");
assert.equal(text.cleanGuideList(["1. ૦ 사업자등록증 사본"], { numbered: true })[0], "1. 사업자등록증 사본");
assert.deepEqual(
  text.cleanGuideList(["[[공고문 및 서식]2026년 12월 구미시 시설자금 융자지원 계획.hwpx] 2026년 구미시 계획"], {}),
  [],
  "지원 대상 칸의 첨부 파일명은 뺀다",
);
assert.deepEqual(text.cleanGuideList(["구비서류 — 1. 확인서 1부"], { fieldLabels: true }), [], "다른 칸 라벨이 붙은 줄은 뺀다");
assert.deepEqual(text.cleanGuideList(["구비서류", "제출서류(각 1부)"], { documents: true }), [], "서류 머리말은 항목이 아니다");
assert.deepEqual(
  text.cleanGuideList(["융자일로부터 1년 이내에 사업을 완료하고 완료일로부터 1월 이내 사업 완료보고서 제출"], { documents: true }),
  [],
  "조건·절차 문장은 서류 항목이 아니다",
);
assert.deepEqual(
  text.cleanGuideList(["정보 이용 동의서 — 1부 · *.pdf"], { documents: true }),
  ["정보 이용 동의서 — 1부· *.pdf"],
  "확장자만 적은 안내는 파일명이 아니다",
);
assert.equal(text.cleanNoticeText("2026년 공고공고공고 안내"), "2026년 공고 안내", "되풀이된 말은 한 번만");
assert.equal(
  text.cleanNoticeText("신청 대상 — [[공고문 및 서식]2026년 계획.hwpx] 2026년 계획"),
  "신청 대상 — 2026년 계획",
  "문장 안에 섞인 첨부 파일명도 지운다",
);
assert.equal(text.cleanNoticeText("참여기업 모집 공고(3차)참여기업 모집 공고(3차)"), "참여기업 모집 공고(3차)");

// ── 8) Public 저장소에 실명이 없다 ────────────────────────────
for (const file of ["../CLAUDE.md", "lib/community-rules.ts", "tests/community-rules.test.cjs"]) {
  assert.ok(!read(file).includes("강민구"), `${file}: 실명이 남아 있으면 안 된다`);
}
assert.equal(load("community-rules").maskAuthor("홍길동"), "홍○○", "작성자 가리기 규칙은 그대로");

console.log("ux-2026-12-07: ok");
