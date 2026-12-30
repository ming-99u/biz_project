// 비즈모아 2026-12-30 점검에서 고친 것 (node tests/ux-2026-12-30.test.cjs)
//   · 검색 띄어쓰기 — `통합공고` ↔ `통합 공고`, `수출 성장 패키지` ↔ `수출성장패키지` 가 같은 결과
//   · 목록 API `?pageSize=` 별칭 (llms.txt 안내와 실제 동작이 달랐다 — 50을 줘도 20건)
//   · `/api/search?q=` → `/api/programs?q=` 별칭(에이전트가 추측하는 주소, 404 였다)
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

const filter = load("program-filter");

const TODAY = "2026-12-30";

function make(id, name, overrides = {}) {
  return {
    id,
    name,
    summary: "",
    provider: "",
    agency: "",
    category: "경영",
    region: "전국",
    apply_start: "2026-12-20",
    apply_end: "2027-01-30",
    status: "open",
    views: 0,
    updated_at: "2026-12-29",
    hashtags: [],
    ...overrides,
  };
}

const ROWS = [
  make("a", "2027년 소상공인 지원사업 통합공고", { summary: "7개 분야 25개 사업을 한 번에 정리" }),
  make("b", "2027년 수출성장패키지 참여기업 1차 모집", { category: "수출" }),
  make("c", "2027년 글로벌 강소기업 모집", { summary: "수출성장 패키지 연계 지원", category: "수출" }),
  make("d", "통합 공고 안내 — 소상공인 정책자금", { summary: "정책자금 통합 공고" }),
];

const ids = (list) => list.map((row) => row.id).sort();

// ── 1) 띄어쓰기를 가리지 않는다 ────────────────────────────────────
assert.deepEqual(
  ids(filter.filterPrograms(ROWS, { q: "통합공고" }, TODAY)),
  ids(filter.filterPrograms(ROWS, { q: "통합 공고" }, TODAY)),
  "띄어 쓴 검색어와 붙여 쓴 검색어가 같은 결과",
);
assert.deepEqual(ids(filter.filterPrograms(ROWS, { q: "통합공고" }, TODAY)), ["a", "d"], "두 공고 모두 찾는다");
assert.deepEqual(
  ids(filter.filterPrograms(ROWS, { q: "수출 성장 패키지" }, TODAY)),
  ids(filter.filterPrograms(ROWS, { q: "수출성장패키지" }, TODAY)),
  "예전에는 `수출 성장 패키지` 가 0건이었다",
);
assert.deepEqual(ids(filter.filterPrograms(ROWS, { q: "수출 성장 패키지" }, TODAY)), ["b", "c"], "요약에 띄어 쓴 공고도, 붙여 쓴 검색어로 찾는다");
assert.deepEqual(ids(filter.filterPrograms(ROWS, { q: "수출성장패키지" }, TODAY)), ["b", "c"], "제목에 붙여 쓴 공고도, 띄어 쓴 검색어로 찾는다");
// 가운데 공백이 여러 개여도, 앞뒤 공백이 있어도 같다
assert.deepEqual(ids(filter.filterPrograms(ROWS, { q: "  수출  성장   패키지 " }, TODAY)), ["b", "c"]);
// 검색어가 없으면 거르지 않는다
assert.equal(filter.filterPrograms(ROWS, {}, TODAY).length, ROWS.length);
assert.equal(filter.filterPrograms(ROWS, { q: "   " }, TODAY).length, ROWS.length);
// 없는 말은 여전히 0건 — 띄어쓰기를 지우는 것이 부분 일치를 흐리지 않는다
assert.deepEqual(filter.filterPrograms(ROWS, { q: "통합공고 없음" }, TODAY), []);

// 실제 스냅샷으로도 같은 결과 — 점검에서 `?q=통합공고` 2건 vs `?q=통합 공고` 6건이었다.
// 필드 사이를 눈에 안 보이는 글자로 막아 뒀으므로 무관 4건은 다시 섞이지 않는다.
const { CARD_ITEMS } = load("program-list");
const today = filter.todayKst();
const liveIds = (q) => filter.filterPrograms(CARD_ITEMS, { q }, today).map((row) => String(row.id)).sort();
const mixed = liveIds("통합 공고");
console.log(`스냅샷 ${CARD_ITEMS.length}건 · 오늘 ${today}`);
assert.ok(mixed.length > 0, "`통합 공고` 로 찾히는 공고가 있다");
assert.deepEqual(liveIds("통합공고"), mixed, "실제 스냅샷에서도 두 표기가 같은 결과");
assert.ok(
  mixed.some((id) => id.endsWith("128568")),
  "2027 소상공인 지원사업 통합 공고(128568)가 결과에 있다",
);
assert.ok(
  liveIds("통합공고").every((id) => {
    const row = CARD_ITEMS.find((item) => String(item.id) === id);
    const fields = [row.name, row.summary, row.provider, row.agency, row.region, ...(row.hashtags ?? [])];
    return fields.some((value) => String(value ?? "").replace(/\s+/g, "").includes("통합공고"));
  }),
  "남은 결과는 어느 칸이든 `통합공고` 를 담은 공고뿐 — 무관 공고가 다시 섞이지 않는다",
);

// ── 2) 목록 API 의 pageSize 별칭 ──────────────────────────────────
const route = read("app/api/programs/route.ts");
assert.match(
  route,
  /paramInt\(p\.get\("limit"\) \?\? p\.get\("pageSize"\),/,
  "목록 분기도 pageSize 를 limit 별칭으로 읽는다",
);
assert.match(route, /pageSize` 는 목록에서도 `limit` 의 별칭/, "왜 고쳤는지 주석으로 남긴다");

// ── 3) `/api/search` 별칭 ────────────────────────────────────────
assert.ok(exists("app/api/search/route.ts"), "/api/search 라우트가 있다");
const searchRoute = read("app/api/search/route.ts");
assert.match(searchRoute, /new URL\("\/api\/programs", req\.nextUrl\.origin\)/, "/api/programs 로 넘긴다");
assert.match(searchRoute, /target\.search = req\.nextUrl\.search/, "검색어·건수 파라미터를 그대로 넘긴다");
assert.match(searchRoute, /NextResponse\.redirect\(target, 307\)/, "307 — 영구로 굳히지 않는다");
assert.match(read("app/llms.txt/route.ts"), /\/api\/search\?q=/, "llms.txt 가 별칭을 알린다");
assert.match(read("app/llms.txt/route.ts"), /띄어쓰기는 가리지 않습니다/, "검색 규칙을 알린다");

console.log("2026-12-30 비즈모아 수정 — 검색 띄어쓰기 · pageSize 별칭 · /api/search 확인 완료");
