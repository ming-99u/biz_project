// 2026-12-16 배포 뒤 회귀 — `/programs` 가 화면이 붙은 직후 0건이 되던 문제
//
// 무엇이 일어났나 (라이브 실측)
//   · 서버 HTML 은 정상이었다 — 첫 20장(신청 가능한 공고) + 97KB.
//   · 화면이 붙은 뒤 `/api/programs?include_closed=1` 의 첫 청크를 받았는데, 그 100건이 **전부 이미 마감**이었다
//     (카드 순서 = 마감임박순이라 지난 공고가 앞에 온다). 두 번째 청크를 받지 못하자 화면은 그 100건으로
//     목록을 통째로 갈아 끼웠고, 기본 필터가 마감을 숨겨 "0건 · 마감 100건 제외" 가 됐다.
//
// 지키려는 것
//  1) `include_closed=1` 응답은 **신청 가능한 공고 → 마감된 공고** 순서다. 어떤 청크를 받아도 앞쪽은 신청 가능.
//  2) 화면은 서버가 그린 첫 20장을 **버리지 않는다** — 부분 청크·실패가 있어도 목록이 비지 않는다(병합·중복 제거).
//  3) 한 청크가 실패해도 그 자리에서 포기하지 않는다(한 번 더 시도).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const list = load("program-list");
const filter = load("program-filter");
const TODAY = "2026-12-16";

const counts = list.listCounts(TODAY);
assert.ok(counts.live > 100, `신청 가능한 공고가 100건 넘는다 (${counts.live}건)`);

// ── 1) include_closed=1 목록은 신청 가능한 공고부터 ─────────────────────
const firstChunk = list.apiItems(0, 100, true, TODAY);
assert.equal(firstChunk.length, 100);
assert.ok(
  firstChunk.every((row) => !filter.isExpired(row, TODAY)),
  "include_closed=1 의 첫 청크에 마감된 공고가 섞이지 않는다",
);

const allRows = list.apiItems(0, list.CARD_ITEMS.length + 10, true, TODAY);
assert.equal(allRows.length, counts.total, "전체 목록은 마감 포함 총계와 같다");
assert.equal(new Set(allRows.map((row) => row.id)).size, allRows.length, "중복 없이 한 번씩");
const firstExpiredIndex = allRows.findIndex((row) => filter.isExpired(row, TODAY));
assert.equal(firstExpiredIndex, counts.live, "마감된 공고는 신청 가능한 공고(counts.live) 다음부터 시작한다");
assert.ok(
  allRows.slice(0, counts.live).every((row) => !filter.isExpired(row, TODAY)),
  "앞쪽 counts.live 건은 모두 신청 가능",
);

// offset 페이지가 이어 붙여도 빠지거나 겹치지 않는다 (화면이 100건씩 받는 방식)
const paged = [];
for (let offset = 0; offset < counts.total; offset += 100) {
  paged.push(...list.apiItems(offset, 100, true, TODAY));
}
assert.deepEqual(paged.map((row) => row.id), allRows.slice(0, paged.length).map((row) => row.id), "청크 이어붙이기 = 전체 목록");

// 마감 제외 목록(기본)은 예전 의미 그대로 — offset 은 신청 가능한 공고의 순번
const liveList = list.CARD_ITEMS.filter((program) => !filter.isExpired(program, TODAY));
assert.deepEqual(
  list.apiItems(20, 3, false, TODAY).map((row) => row.id),
  liveList.slice(20, 23).map((program) => program.id),
);

// ── 2) 화면은 서버가 그린 첫 20장을 버리지 않는다 ──────────────────────
const browser = read("components/ProgramsBrowser.tsx");
assert.match(browser, /const byId = new Map<string, ProgramCardItem>\(allRef\.current\.map/, "받은 카드는 기존 목록(SSR 20장)에 병합한다");
assert.match(browser, /byId\.set\(row\.id, cardFromApiItem\(row\)\)/, "id 로 중복을 제거하며 더한다");
assert.ok(!/const collected: ProgramCardItem\[\] = \[\]/.test(browser), "빈 배열에서 시작해 통째로 갈아 끼우지 않는다");
assert.match(browser, /attempt < 2/, "한 청크가 실패하면 한 번 더 시도한다");
assert.match(browser, /allRef\.current\.length >= total/, "받은 총량으로 멈춘다(중복 제거 뒤에도 정확)");

// 실패해도 가진 목록을 유지한다 — 빈 배열로 덮어쓰는 곳이 없다
assert.ok(!/setAll\(\[\]\)/.test(browser), "실패 시 목록을 비우지 않는다");

// ── 3) 화면이 합쳐진 카드로 목록을 그린다 ─────────────────────────────
//   서버 첫 20장 + API 첫 청크(마감 포함)를 병합했을 때, 기본 필터에서 20건이 남는지 실제 값으로 확인한다
const seed = list.firstPage(TODAY, list.FIRST_PAGE);
const merged = new Map(seed.map((item) => [item.id, item]));
const cardLib = load("card-item");
for (const row of firstChunk) merged.set(row.id, cardLib.cardFromApiItem(row));
const visible = filter.filterPrograms([...merged.values()], {}, TODAY);
assert.ok(visible.length >= seed.length, `병합한 목록에서도 첫 카드가 남는다 (${visible.length}건)`);
assert.ok(
  seed.every((item) => visible.some((program) => program.id === item.id)),
  "서버가 그린 카드가 화면 목록에 그대로 남는다",
);
