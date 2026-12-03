// 유사 공고 추천 — 4개 사이트 공통 점수제(2026-12-03): 같은 지역·분야·낱말, 마감임박 가점.
// 마감된 공고는 후보에서 빠지고, 모자라면 지금 신청 가능한 공고로 채워 최소 3건을 보장한다.
const assert = require("node:assert/strict");
const { load } = require("./_load.cjs");

const related = load("related");
const programs = load("programs");

const TODAY = "2026-12-03";

/** 테스트용 최소 공고 — 점수 계산에 쓰는 필드만 채운다 */
function make(id, overrides = {}) {
  return {
    id,
    name: `공고 ${id}`,
    summary: "",
    target: "",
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

function approx(actual, expected, label) {
  assert.equal(actual, expected, `${label}: ${actual} (기대 ${expected})`);
}

// ── 점수 가중치 ────────────────────────────────────────────────
const base = make("a", { region: "경기", category: "금융", apply_end: "2026-12-31" });
approx(related.scoreRelated(base, { region: "경기" }, TODAY), 3, "같은 지역 +3");
approx(related.scoreRelated(base, { region: "서울" }, TODAY), 0, "다른 지역은 가점 없음");
approx(related.scoreRelated(make("b", { region: "전국" }), { region: "서울" }, TODAY), 1, "전국 공통 사업 +1");
approx(related.scoreRelated(base, { category: "금융" }, TODAY), 2, "같은 분야 +2");
approx(
  related.scoreRelated(make("c", { name: "소상공인 대환대출 지원", summary: "고금리 대환" }), { keywords: ["대환", "고금리", "없는말"] }, TODAY),
  4,
  "겹치는 낱말마다 +2 (2개)",
);
approx(related.scoreRelated(make("d", { apply_end: "2026-12-05" }), {}, TODAY), 1, "마감임박(7일 안) +1");
approx(related.scoreRelated(make("e", { apply_end: "2026-12-20" }), {}, TODAY), 0, "8일 남으면 가점 없음");
approx(related.scoreRelated(make("f", { apply_end: null, apply_start: null }), {}, TODAY), 0, "상시는 마감임박 가점 없음");

// 합산 — 같은 지역(3) + 같은 분야(2) + 낱말 1개(2) + 마감임박(1)
const full = make("g", { region: "경기", category: "금융", name: "대환 지원", apply_end: "2026-12-05" });
approx(related.scoreRelated(full, { region: "경기", category: "금융", keywords: ["대환"] }, TODAY), 8, "가점 합산");

// ── 후보 필터 ─────────────────────────────────────────────────
const closed = make("closed", { name: "대환 마감", apply_end: "2026-11-30", status: "closed" });
const pastEnd = make("past", { name: "대환 지난 공고", apply_end: "2026-12-01", status: "open" });
const expiredStatus = make("expired", { name: "대환 내려간 공고", apply_end: "2026-12-31", status: "expired" });
const always = make("always", { name: "대환 상시", apply_end: null, apply_start: null });
const soon = make("soon", { name: "대환 임박", apply_end: "2026-12-05" });

const picked = related.pickRelated([closed, pastEnd, expiredStatus, always, soon], { keywords: ["대환"], today: TODAY });
assert.ok(!picked.some((p) => p.id === "closed"), "status=closed 는 후보에서 빠진다");
assert.ok(!picked.some((p) => p.id === "past"), "마감일이 지난 공고는 status 가 open 이어도 빠진다");
assert.ok(!picked.some((p) => p.id === "expired"), "status=expired 는 날짜와 상관없이 빠진다");
assert.ok(picked.some((p) => p.id === "always"), "상시(open) 공고는 후보에 들어간다");

// ── 최소 3건 보장 ─────────────────────────────────────────────
const fillPool = [
  make("x1", { apply_end: "2026-12-20", views: 10 }),
  make("x2", { apply_end: "2026-12-10", views: 5 }),
  make("x3", { apply_end: null, views: 100 }),
  make("x4", { apply_end: "2026-12-25", views: 0 }),
];
const filled = related.pickRelated(fillPool, { today: TODAY });
assert.equal(filled.length, 3, "점수가 0이어도 3건까지 채운다");
assert.deepEqual(
  filled.map((p) => p.id),
  ["x2", "x1", "x4"],
  "빈칸은 마감임박순(날짜 있는 것 먼저)으로 채운다",
);

// ── 동점 정렬: 마감 임박 → 인기 → 최신 ───────────────────────
const tie = [
  make("t1", { apply_end: "2026-12-15", views: 5 }),
  make("t2", { apply_end: "2026-12-10", views: 1 }),
  make("t3", { apply_end: "2026-12-10", views: 9 }),
  make("t4", { apply_end: null, views: 999 }),
];
const tied = related.pickRelated(tie, { today: TODAY, limit: 4 });
assert.deepEqual(tied.map((p) => p.id), ["t3", "t2", "t1", "t4"], "마감일 → 조회수 → 상시 뒤");

// ── 제외·상한 ─────────────────────────────────────────────────
const first = tied[0].id;
assert.ok(!related.pickRelated(tie, { excludeId: first, limit: 4, today: TODAY }).some((p) => p.id === first));
assert.ok(related.pickRelated(tie, { limit: 100, today: TODAY }).length <= 8);
assert.equal(related.pickRelated([], { today: TODAY }).length, 0);

// ── 실제 스냅샷 — 화면이 쓰는 데이터에서도 규칙이 지켜진다 ─────
(async () => {
  const all = await programs.getPrograms();
  const today = programs.todayKst();
  const live = related.pickRelated(all, { category: "금융", region: "서울", keywords: ["정책자금"], limit: 3 });
  assert.equal(live.length, 3, "실제 데이터에서도 최소 3건");
  assert.equal(new Set(live.map((p) => p.id)).size, live.length, "같은 공고가 두 번 나오면 안 된다");
  for (const program of live) {
    assert.ok(programs.isExpired(program, today) === false, `${program.id}: 마감 공고는 넣지 않는다`);
  }

  console.log("related.test 통과");
})();
