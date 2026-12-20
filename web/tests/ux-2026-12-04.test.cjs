// 2026-12-04 이용자 체험 보고서에서 나온 비즈모아 수정 사항 (node tests/ux-2026-12-04.test.cjs)
//
// 지키려는 것
//  1) 하단 탭바 — 글자 기호(₩ ↺ ⇄ ✓ ✓ ☰ ✎)가 아니라 선 아이콘(SVG). '진단'과 '신청'이 같은 모양이 아니다
//  2) 긴 목록 — 146건을 한 번에 다 그리지 않고 20건씩 '더 보기'. 휴대폰은 필터를 접어 둔다
//  3) 상세 — '기업마당 원문/신청' 링크가 서식 카드보다 위(첫 화면)에도 있다
//  4) 계산기 — 입력 그리드가 390px 에서 1열로 떨어지고 폼이 화면 폭을 밀지 않는다
//  5) 건수 — 소개 문단의 전체 건수와 목록 건수가 '마감 N건 제외'로 설명된다
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ── 1) 하단 탭바 아이콘 ───────────────────────────────────────
const { load } = require("./_load.cjs");
const site = load("site");
const glyphs = ["₩", "↺", "⇄", "✓", "☰", "✎"];
for (const item of site.NAV_ITEMS) {
  assert.ok(item.icon.startsWith("M"), `${item.label} 아이콘은 SVG path 여야 한다`);
  assert.ok(!glyphs.includes(item.icon), `${item.label} 에 글자 기호를 쓰지 않는다`);
}
const icons = site.NAV_ITEMS.map((item) => item.icon);
assert.equal(new Set(icons).size, icons.length, "메뉴마다 아이콘이 달라야 한다(진단·신청이 같은 ✓ 였다)");

const navBar = read("components/NavBar.tsx");
assert.match(navBar, /<svg[\s\S]{0,400}<path d=\{item\.icon\}/, "휴대폰 메뉴가 SVG 로 아이콘을 그린다");

// ── 2) 긴 목록 ────────────────────────────────────────────────
const browser = read("components/ProgramsBrowser.tsx");
assert.match(browser, /const LIST_PAGE = 20/, "20건씩 그린다");
assert.match(browser, /filtered\.slice\(0, shown\)/, "처음에는 일부만 그린다");
assert.match(browser, /공고 더 보기/, "'더 보기' 버튼이 있다");
assert.match(browser, /aria-controls="program-filters"/, "휴대폰 필터는 접었다 펼 수 있다");

const openHub = read("components/OpenHub.tsx");
// 2026-12-20: 15 → 6장 — /open 서버 HTML 이 459KB(카드 78장)였다
assert.match(openHub, /const GROUP_PAGE = 6/);
assert.match(openHub, /rows\.slice\(0, shown\)/, "/open 도 묶음마다 일부만 그린다");

// ── 3) 상세 상단 원문·신청 ─────────────────────────────────────
const detail = read("app/programs/[id]/page.tsx");
const topLink = detail.indexOf("원문·신청 바로가기");
const formCard = detail.indexOf("신청 서식 ${applicationForms.length}개");
assert.ok(topLink > 0, "상단에 원문·신청 바로가기가 있다");
assert.ok(topLink < formCard, "서식 카드보다 위에 둔다(휴대폰 첫 화면)");

// ── 4) 계산기 폭 ─────────────────────────────────────────────
for (const file of ["components/RepayCalculator.tsx", "components/RefinanceCalculator.tsx"]) {
  const source = read(file);
  assert.match(source, /grid-cols-1 gap-6 lg:grid-cols-\[380px_minmax\(0,1fr\)\]/, `${file}: 휴대폰은 1열`);
  assert.match(source, /card w-full min-w-0/, `${file}: 입력 카드가 화면 폭을 밀지 않는다`);
  assert.match(source, /grid-cols-1 gap-3 sm:grid-cols-2/, `${file}: 거치·상환 입력은 휴대폰 1열`);
}

const css = read("app/globals.css");
assert.match(css, /\.input, \.select \{[\s\S]{0,120}max-width: 100%; min-width: 0;/, "입력칸은 부모 폭을 넘지 않는다");
assert.match(css, /\.mobile-nav a > svg/, "하단 메뉴 SVG 크기");

// ── 5) 건수 ───────────────────────────────────────────────────
const programsPage = read("app/programs/page.tsx");
assert.match(programsPage, /마감된 \{expired\}건을 빼고 \{live\}건/, "전체·마감·표시 건수를 함께 적는다");
assert.match(browser, /마감 \$\{expired\}건 제외/, "목록에서도 왜 전체와 다른지 밝힌다");

console.log("ux-2026-12-04: ok");
