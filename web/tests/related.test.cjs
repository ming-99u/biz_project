// 관련 공고 고르기 — 마감된 공고는 빼고, 모집 중인 것만 3~5건.
const assert = require("node:assert/strict");
const { load } = require("./_load.cjs");

const related = load("related");
const programs = load("programs");

(async () => {
  const all = await programs.getPrograms();
  const today = programs.todayKst();
  const picked = related.pickRelated(all, { category: "금융", keywords: ["정책자금"], limit: 4 });

  assert.ok(picked.length > 0, "모집 중인 공고가 하나도 없습니다");
  assert.ok(picked.length <= 4);
  assert.equal(new Set(picked.map((p) => p.id)).size, picked.length, "같은 공고가 두 번 나오면 안 된다");
  for (const program of picked) {
    const status = programs.statusOf(program, today);
    assert.ok(status === "open" || status === "soon", `${program.id}: 마감·기간 미상 공고는 넣지 않는다(${status})`);
  }

  // 제외 id 는 빠진다
  const first = picked[0].id;
  const without = related.pickRelated(all, { excludeId: first, limit: 5 });
  assert.ok(!without.some((program) => program.id === first), "지금 보고 있는 공고는 빠져야 한다");

  // limit 상한
  assert.ok(related.pickRelated(all, { limit: 100 }).length <= 8);
  assert.equal(related.pickRelated([], {}).length, 0);

  console.log("related.test 통과");
})();
