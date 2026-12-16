// 2026-12-10 통합 점검(비즈모아) — 빈 금액 칸·'신청 마감' 라벨·휴대폰 하단 메뉴.
// 근거: /workspace/_audit1210/REPORT.md 1-4장 (127845·127749·128274, biz-m-open.png).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const programs = load("programs");
const filter = load("program-filter");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ── '신청 기간' 과 '신청 마감' 을 값에 맞게 쓴다 (B3) ─────────────
// 128274 는 `2026-12-04 ~ 2026-12-18`(기간), 다른 글은 `2026-12-11 (D-1)`(마감일) 이었다.
const detail = read("app/programs/[id]/page.tsx");
assert.ok(detail.includes("const periodLabel ="), "상세는 기간/마감 라벨을 값으로 정한다");
assert.ok(
  detail.includes('? "신청 기간" : "신청 마감"'),
  "시작·끝이 다르면 '신청 기간', 아니면 '신청 마감'",
);
assert.ok(detail.includes("{periodLabel}"), "핵심 요약이 그 라벨을 쓴다");

// 기간 표시 자체는 두 날짜를 그대로 보여 준다
assert.equal(
  filter.periodText({ apply_start: "2026-12-04", apply_end: "2026-12-18" }),
  "2026-12-04 ~ 2026-12-18",
);
assert.equal(filter.deadlineText({ apply_start: "2026-12-04", apply_end: "2026-12-11" }, "soon", 1), "2026-12-04 ~ 2026-12-11 (D-1)");

// ── 금액을 못 뽑은 공고는 칸을 숨기고 안내로 바꾼다 (B1-a) ─────────
assert.ok(detail.includes("const hasAmount ="), "금액이 있는지 먼저 본다");
assert.ok(detail.includes("{hasAmount ? ("), "금액 칸은 값이 있을 때만 그린다");
assert.ok(detail.includes("const needsNotice = !hasAmount && !hasPeriod;"), "금액·기간이 다 비면 안내를 띄운다");
assert.ok(
  detail.includes("지원 금액과 신청 기간을 첨부 공고문에서 확인해야 합니다"),
  "빈 칸 대신 무엇을 봐야 하는지 알려 준다",
);
assert.ok(!detail.includes('{filled(guide?.limit_text, program.limit_text) || "공고 확인"}'), "문자 그대로 '공고 확인'을 쓰지 않는다");

// ── 목록 카드의 '확인 필요' 배지 (B1-b) ────────────────────────────
assert.equal(programs.needsNoticeCheck({ limit_text: "", apply_start: null, apply_end: null }), true);
assert.equal(programs.needsNoticeCheck({ limit_text: "", apply_start: null, apply_end: null, guide: { documents: ["x"] } }), false);
for (const rel of ["components/OpenHub.tsx", "components/ProgramsBrowser.tsx"]) {
  const source = read(rel);
  assert.ok(source.includes("needsCheck"), `${rel}: 확인 필요 값을 받는다`);
  assert.ok(source.includes("확인 필요"), `${rel}: 확인 필요 배지를 그린다`);
}
// 2026-12-16: `/programs` 는 카드 목록을 lib/program-list.ts 에서 만든다(요청마다 DB 를 읽지 않게)
for (const rel of ["app/open/page.tsx", "lib/program-list.ts"]) {
  assert.ok(read(rel).includes("needsCheck: needsNoticeCheck(program)"), `${rel}: 확인 필요를 실어 보낸다`);
}

// ── 휴대폰 하단 메뉴: 4칸 + 더보기 (B5) ───────────────────────────
const nav = read("components/NavBar.tsx");
assert.ok(nav.includes('const MOBILE_TABS = ["/funds", "/open", "/programs", "/compare"];'), "하단 메뉴는 네 칸만");
assert.ok(nav.includes("더보기"), "나머지는 '더보기'로 접는다");
assert.ok(nav.includes("mobile-more"), "더보기 패널이 있다");
const css = read("app/globals.css");
assert.ok(css.includes(".mobile-more"), "더보기 패널 스타일이 있다");
assert.ok(css.includes(".mobile-nav button"), "더보기 버튼도 하단 메뉴 칸으로 그린다");

console.log("ux-2026-12-10.test 통과");
