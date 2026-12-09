// 2026-12-09 통합 점검(비즈모아) — 확인일·구조화 날짜·사이트맵 lastmod.
// 재작성한 글의 날짜가 옛날로 남거나, 사이트맵 234건이 모두 같은 날짜로 나가던 문제를 고정한다.
const assert = require("node:assert/strict");
const { load } = require("./_load.cjs");

const programs = load("programs");

// ── updatedOn: 원문 수정일과 해설 생성일 중 더 최근 ─────────────────
assert.equal(
  programs.updatedOn({ updated_at: "2026-11-20 10:00:00" }, { generated_at: "2026-12-08T01:00:00Z" }),
  "2026-12-08",
  "해설을 다시 쓴 글이 원문 수정일(11-20)로 남으면 안 된다",
);
assert.equal(
  programs.updatedOn({ updated_at: "2026-12-05" }, { generated_at: "2026-11-30" }),
  "2026-12-05",
  "원문이 더 최근이면 원문 수정일",
);
assert.equal(programs.updatedOn({ updated_at: null }, null), null);
assert.equal(programs.updatedOn({ updated_at: "" }, { generated_at: "언젠가" }), null, "날짜가 아닌 값은 쓰지 않는다");

// 사이트맵 lastmod 는 서울 날짜로 비교한다(UTC 로 자르면 하루 앞당겨진다)
const kstDay = (value) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(value),
  );

(async () => {
  // ── 사이트맵: 글마다 다른 lastmod ────────────────────────────────
  const sitemap = load("../app/sitemap").default;
  const entries = await sitemap();
  const details = entries.filter((entry) => entry.url.includes("/programs/") && !entry.url.endsWith("/programs"));
  assert.ok(details.length >= 1, "공고 상세가 사이트맵에 들어간다");

  const all = await programs.getPrograms();
  const stamps = new Set(details.map((entry) => kstDay(entry.lastModified)));
  const programStamps = new Set(all.map((program) => programs.updatedOn(program, program.guide)).filter(Boolean));
  if (programStamps.size > 1) {
    assert.ok(stamps.size > 1, `사이트맵 lastmod 가 한 날짜(${[...stamps]})로 뭉치면 검색이 갱신 글을 못 가른다`);
  }
  for (const entry of details) {
    const id = decodeURIComponent(entry.url.split("/programs/")[1]);
    const program = all.find((row) => row.id === id);
    if (!program) continue;
    const expected = programs.updatedOn(program, program.guide);
    if (expected) {
      assert.equal(kstDay(entry.lastModified), expected, `${id}: lastmod 는 글의 갱신일`);
    }
  }

  console.log("ux-2026-12-09: ok");
})();
