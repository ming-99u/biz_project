// 목록 규칙 — 마감 판정(이중 방어)·정렬 3종·주소 정렬값. 두 사이트가 같은 규칙을 쓴다(2026-12-03).
const assert = require("node:assert/strict");
const { load } = require("./_load.cjs");

const filter = load("program-filter");
const TODAY = "2026-12-03";

function make(id, overrides = {}) {
  return {
    id,
    name: `공고 ${id}`,
    summary: "",
    provider: "",
    agency: "",
    category: "경영",
    region: "전국",
    apply_start: "2026-11-01",
    apply_end: "2026-12-31",
    status: "open",
    views: 0,
    updated_at: "2026-11-30 10:00:00",
    hashtags: [],
    ...overrides,
  };
}

// ── 마감 판정: 날짜든 DB 상태든 하나만 걸려도 마감 ─────────────
assert.equal(filter.isExpired(make("a"), TODAY), false);
assert.equal(filter.isExpired(make("b", { apply_end: "2026-12-02" }), TODAY), true, "마감일이 지났다");
assert.equal(filter.isExpired(make("c", { apply_end: "2026-12-03" }), TODAY), false, "마감일 당일은 아직 접수 중");
assert.equal(filter.isExpired(make("d", { status: "closed" }), TODAY), true, "status=closed 는 날짜와 무관");
assert.equal(filter.isExpired(make("e", { status: "expired" }), TODAY), true, "status=expired 는 날짜와 무관");
assert.equal(filter.isExpired(make("f", { apply_end: null, apply_start: null }), TODAY), false, "상시는 마감이 아니다");

// ── 기본 목록에서 마감 공고는 빠지고, 마감 필터를 고르면 보인다 ─
const rows = [
  make("open", { apply_end: "2026-12-20" }),
  make("soon", { apply_end: "2026-12-06" }),
  make("closed-date", { apply_end: "2026-11-28" }),
  make("closed-status", { apply_end: "2026-12-30", status: "expired" }),
  make("always", { apply_end: null, apply_start: null }),
];
assert.deepEqual(
  filter.filterPrograms(rows, {}, TODAY).map((p) => p.id),
  ["open", "soon", "always"],
  "기본 목록 — 마감 공고는 어느 쪽도 나오지 않는다",
);
assert.deepEqual(
  filter.filterPrograms(rows, { status: "closed" }, TODAY).map((p) => p.id),
  ["closed-date", "closed-status"],
  "마감 필터 — 날짜·상태로 마감된 공고를 모은다",
);
assert.deepEqual(filter.filterPrograms(rows, { status: "open" }, TODAY).map((p) => p.id), ["open"]);
assert.deepEqual(filter.filterPrograms(rows, { status: "soon" }, TODAY).map((p) => p.id), ["soon"]);

// ── 정렬 3종 ──────────────────────────────────────────────────
const sortRows = [
  make("late", { apply_end: "2026-12-30", views: 5, updated_at: "2026-11-01" }),
  make("early", { apply_end: "2026-12-05", views: 1, updated_at: "2026-11-02" }),
  make("sameDay-new", { apply_end: "2026-12-10", views: 1, updated_at: "2026-11-20" }),
  make("sameDay-old", { apply_end: "2026-12-10", views: 1, updated_at: "2026-11-10" }),
  make("always", { apply_end: null, views: 999, updated_at: "2026-10-01" }),
  make("popular", { apply_end: "2026-12-28", views: 500, updated_at: "2026-11-25" }),
];

assert.deepEqual(
  filter.sortPrograms(sortRows, "deadline").map((p) => p.id),
  ["early", "sameDay-new", "sameDay-old", "popular", "late", "always"],
  "마감임박순 — 날짜 오름차순, 같은 날은 최신순, 상시는 맨 뒤",
);
assert.equal(filter.sortPrograms(sortRows).map((p) => p.id)[0], "early", "기본 정렬은 마감임박순");
assert.deepEqual(
  filter.sortPrograms(sortRows, "latest").map((p) => p.id),
  ["popular", "sameDay-new", "sameDay-old", "early", "late", "always"],
  "최신순 — 수정일 내림차순",
);
assert.deepEqual(
  filter.sortPrograms(sortRows, "views").map((p) => p.id).slice(0, 2),
  ["always", "popular"],
  "인기순 — 조회수 내림차순",
);

// ── 주소의 ?sort= 값 ─────────────────────────────────────────
assert.equal(filter.parseSort("deadline"), "deadline");
assert.equal(filter.parseSort("views"), "views");
assert.equal(filter.parseSort("latest"), "latest");
assert.equal(filter.parseSort(null), "deadline", "값이 없으면 기본");
assert.equal(filter.parseSort("name"), "deadline", "모르는 값은 기본으로");
assert.deepEqual(
  filter.SORT_OPTIONS.map((o) => o.label),
  ["마감임박순", "최신순", "인기순(조회순)"],
  "정렬 UI 3종",
);

console.log("program-filter.test 통과");

// ── 공고문에서 읽은 '상시 접수'(status=always) — 시작일만 있어도 '접수 중'이 아니라 '상시 접수'(2026-12-06)
assert.equal(
  filter.statusOf({ apply_start: "2026-10-21", apply_end: null, status: "always" }, TODAY),
  "always",
  "자금 소진 시까지 공고는 상시 접수로 보여 준다",
);
assert.equal(filter.statusOf({ apply_start: "2026-10-21", apply_end: null, status: "unknown" }, TODAY), "open");
console.log("program-filter: always status ok");

// ── 선착순·예산 소진 시까지 (2026-12-11) ─────────────────────────
// 127733 전남광주 수산 수출: 공고문이 "선착순 모집이라 예산이 소진되면 조기 마감"인데
// 마감일이 없어 '기간 확인' 배지가 달렸다 → 마감 압박이 사라져 우선순위에서 밀렸다.
const firstCome = {
  name: "[전남광주] 2026년 2차 프로젝트형 수산 수출기업 육성사업 참여기업 모집 연장 공고",
  summary: "수출 초보기업 6개사를 선착순으로 모집합니다. 선착순 모집이라 예산이 소진되면 조기 마감될 수 있습니다.",
  apply_start: null,
  apply_end: null,
};
assert.equal(filter.statusOf(firstCome, "2026-12-11"), "firstcome");
assert.equal(filter.deadlineBadgeText("firstcome", null), "예산 소진 시까지(선착순)");
assert.equal(filter.periodText(firstCome, "firstcome"), "예산 소진 시까지(선착순)");
assert.equal(filter.statusBadgeClass("firstcome"), "badge-warn", "지금 접수 중이지만 서두르라고 색으로도 알린다");

// DB 에 상태값이 들어 있으면 그 값을 따른다(파이프라인이 공고문에서 읽은 값)
assert.equal(filter.statusOf({ ...firstCome, summary: "", status: "firstcome" }, "2026-12-11"), "firstcome");
// 선착순이 아닌 글은 예전처럼 '기간 확인'
assert.equal(filter.statusOf({ name: "기간 미상 공고", summary: "공고문 확인", apply_start: null, apply_end: null }, "2026-12-11"), "unknown");
assert.equal(filter.periodText({ apply_start: null, apply_end: null }, "unknown"), "기간 확인");
// 상태를 안 넘기는 화면(추천 카드·RSS)도 상태를 직접 세서 같은 말을 쓴다 (2026-12-12)
assert.equal(filter.periodText(firstCome), "예산 소진 시까지(선착순)", "추천 카드도 선착순은 선착순으로 읽힌다");
assert.equal(
  filter.periodText({ name: "기간 미상 공고", summary: "공고문 확인", apply_start: null, apply_end: null }),
  "기간 확인",
  "선착순이 아닌 글은 `예산 소진 시까지`로 읽히지 않는다",
);
// 날짜가 있으면 선착순 표기를 덮지 않는다
assert.equal(filter.statusOf({ ...firstCome, apply_end: "2026-12-20" }, "2026-12-11"), "open");
console.log("program-filter: firstcome ok");
