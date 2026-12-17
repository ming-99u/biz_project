// 2026-12-17 4개 사이트 통합 점검 → 비즈모아 개선 PR
//
// 지키려는 것
//  1) 시작일이 아직 오지 않은 공고는 `접수중`이 아니라 **`접수 예정 D-n`** 이다
//     (128332 는 신청 기간 `2027-01-04 ~ 2027-02-26` 인데 화면이 `접수중`이었다).
//  2) 그 공고의 해설이 스냅샷에서 지워지지 않는다 — 파이프라인 쪽은 pipeline/tests 가 지킨다.
//  3) 검색(`?q=`)은 카드마다 소문자 검색 줄을 한 번만 만든다 — 요청마다 316장을 다시 붙이지 않는다.
//  4) 없는 상세 주소는 DB 를 보기 전에 404 로 끝난다.
//  5) 목록 카드의 긴 한도 배지가 390px 화면을 밀어내지 않는다(`grid-cols-1` + 줄바꿈 허용).
//  6) `/api/stats` 가 다른 세 사이트와 같은 모양으로 있다.
//  7) 검색 응답에 `detailUrl`, 비율형 한도(`60%`)에도 `limitText` 가 찬다.
//  8) `/rss.xml` 은 마감임박순이 아니라 **최신 공개순**이다.
//  9) 시군 농업 단독 공고(`청년창업농`·`원예특작`)는 목록·API 에서 빠진다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const filter = load("program-filter");
const list = load("program-list");
const stats = load("stats");

const TODAY = "2026-12-17";
const UPCOMING_ID = "bizinfo:PBLN_000000000128332"; // 2027-01-04 시작 (점검에서 '접수중'으로 보이던 공고)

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

// ── 1) 시작 전 공고 = 접수 예정 ───────────────────────────────────────
assert.equal(filter.statusOf(make("u", { apply_start: "2027-01-04", apply_end: "2027-02-26", status: "open" }), TODAY), "upcoming");
assert.equal(filter.statusOf(make("u2", { apply_start: "2027-01-04", apply_end: null }), TODAY), "upcoming", "마감일이 없어도 시작 전이면 접수 예정");
assert.equal(filter.statusOf(make("u3", { apply_start: "2026-12-20", apply_end: "2027-01-10" }), TODAY), "upcoming", "일주일 안에 시작해도 마감임박이 아니다");
assert.equal(filter.statusOf(make("today", { apply_start: TODAY, apply_end: "2026-12-31" }), TODAY), "open", "오늘 시작은 접수 중");
assert.equal(filter.statusOf(make("past", { apply_start: "2026-11-01", apply_end: "2026-12-31" }), TODAY), "open");
assert.equal(filter.statusOf(make("soon", { apply_start: "2026-11-01", apply_end: "2026-12-20" }), TODAY), "soon");
assert.equal(filter.statusOf(make("closed", { apply_start: "2026-11-01", apply_end: "2026-12-10" }), TODAY), "closed");
assert.equal(filter.isExpired(make("u", { apply_start: "2027-01-04", apply_end: "2027-02-26" }), TODAY), false, "접수 예정은 마감이 아니다");

// 배지 문구 — 시작까지 남은 날을 붙인다
assert.equal(filter.deadlineBadgeText("upcoming", 71, 18), "접수 예정 D-18");
assert.equal(filter.deadlineBadgeText("upcoming", 71, null), "접수 예정", "남은 날을 모르는 화면에서는 문구만");
assert.equal(filter.STATUS_LABEL.upcoming, "접수 예정");
assert.equal(filter.statusBadgeClass("upcoming"), "badge-accent", "접수 중(초록)과 색으로 구분한다");

// 상태 필터로도 고를 수 있다
const rows = [
  make("up", { apply_start: "2027-01-04", apply_end: "2027-02-26" }),
  make("open", { apply_end: "2026-12-31" }),
  make("closed", { apply_end: "2026-11-30" }),
];
assert.deepEqual(filter.filterPrograms(rows, { status: "upcoming" }, TODAY).map((p) => p.id), ["up"]);
assert.deepEqual(filter.filterPrograms(rows, {}, TODAY).map((p) => p.id), ["up", "open"], "기본 목록에는 접수 예정도 보인다");

// 실제 데이터에서도 128332 는 접수 예정이다
const card = list.CARD_ITEMS.find((p) => p.id === UPCOMING_ID);
assert.ok(card, "점검 대상 공고가 스냅샷에 있다");
assert.equal(filter.statusOf(card, TODAY), "upcoming", "128332 — 시작일 2027-01-04 는 접수 예정");

// ── 2) 검색 줄은 한 번만 만든다(같은 결과) ────────────────────────────
const bySearch = filter.filterPrograms(list.CARD_ITEMS, { q: "수출" }, TODAY).map((p) => p.id);
const naive = list.CARD_ITEMS
  .filter((p) => !filter.isOffTopic(p) && !filter.isExpired(p, TODAY))
  .filter((p) => `${p.name} ${p.summary} ${p.provider} ${p.agency} ${p.hashtags.join(" ")} ${p.region}`.toLowerCase().includes("수출"))
  .map((p) => p.id);
assert.deepEqual(bySearch, naive, "미리 만들어 둔 검색 줄이 예전 계산과 같은 결과를 낸다");
assert.deepEqual(filter.filterPrograms(list.CARD_ITEMS, { q: "수출" }, TODAY).map((p) => p.id), bySearch, "두 번째 검색도 같다");
assert.ok(bySearch.length > 0);

// ── 3) 없는 상세 주소는 빨리 404 ──────────────────────────────────────
assert.ok(list.KNOWN_IDS.has(UPCOMING_ID));
assert.equal(list.KNOWN_IDS.has("bizinfo:PBLN_000000000999999"), false);
assert.ok(list.KNOWN_IDS.size >= list.CARD_ITEMS.length, "마감·무관 공고까지 포함한 스냅샷 id 를 안다");
const detailSource = read("app/programs/[id]/page.tsx");
assert.match(detailSource, /PROGRAM_ID_SHAPE/, "id 모양 검사를 한다");
assert.match(detailSource, /if \(definitelyMissing\(programId\)\) notFound\(\);/, "DB 를 읽기 전에 404 로 끝낸다");
assert.ok(
  detailSource.indexOf("definitelyMissing(programId)") < detailSource.indexOf("await getProgram(programId)"),
  "404 판정이 조회보다 먼저다",
);

// ── 4) 목록 카드가 390px 를 밀어내지 않는다 ──────────────────────────
const browserSource = read("components/ProgramsBrowser.tsx");
assert.match(browserSource, /className="mt-3 grid grid-cols-1 gap-2\.5"/, "그리드 칸을 화면 폭에 맞춘다");
assert.match(browserSource, /badge badge-muted max-w-full whitespace-normal break-keep/, "긴 한도 배지는 줄을 바꾼다");
assert.match(browserSource, /<li className="min-w-0">/, "카드가 칸을 밀어내지 않는다");

// ── 5) /api/stats ────────────────────────────────────────────────────
const day = "2026-12-17";
const st = stats.programStats(day);
assert.equal(st.total + st.closed, list.CARD_ITEMS.length, "신청 가능 + 마감 = 전체");
assert.equal(st.asOf, day);
const statusSum = Object.values(st.byStatus).reduce((sum, n) => sum + n, 0);
assert.equal(statusSum, st.total, "상태별 합 = 신청 가능 공고 수");
assert.ok(st.byStatus.upcoming >= 1, `접수 예정 공고가 센다 (${st.byStatus.upcoming}건)`);
assert.ok(Object.keys(st.byCategory).length > 0);
assert.ok(Object.keys(st.byRegion).length > 0);
for (const key of ["total", "byCategory", "byRegion", "byRegionByCategory"]) {
  assert.ok(key in st, `다른 세 사이트와 같은 키: ${key}`);
}

// ── 6) 검색 응답 detailUrl · 비율형 한도 ─────────────────────────────
const searchRoute = read("app/api/programs/route.ts");
assert.match(searchRoute, /detailUrl: `\$\{SITE_URL\}\/programs\/\$\{encodeURIComponent\(program\.id\)\}`/, "검색 응답에 상세 주소");

const ratio = list.CARD_ITEMS.find((p) => /%/.test(p.limit_text) && !/\d[\d,]*\s*(?:억원|억|만원|만|원)/.test(p.limit_text));
assert.ok(ratio, "비율형 한도 공고가 데이터에 있다");
const ratioRow = list.apiItems(0, 400, true, day).find((row) => row.id === ratio.id);
assert.ok(ratioRow, "API 목록에 그 공고가 있다");
assert.ok(ratioRow.limitText, `비율형 한도도 limitText 가 찬다 (${ratioRow.limitText})`);
assert.equal(ratioRow.limitKind, "rate");

// ── 7) RSS 는 최신 공개순 ────────────────────────────────────────────
const latest = filter.sortPrograms(
  list.CARD_ITEMS.filter((p) => !filter.isExpired(p, day)),
  "latest",
);
const dates = latest.map((p) => (p.updated_at ?? "").slice(0, 10));
assert.deepEqual([...dates].sort((a, b) => b.localeCompare(a)), dates, "최신순 정렬");
const rssSource = read("app/rss.xml/route.ts");
assert.match(rssSource, /sortPrograms\(programs\.filter\(\(p\) => !isExpired\(p, today\)\), "latest"\)/, "RSS 는 최신순으로 30건");

// ── 8) 시군 농업 단독 공고는 목록에서 빠진다 ─────────────────────────
for (const name of [
  "[경남] 산청군 2027년 청년창업농 맞춤형 지원사업 신청 공고",
  "[전남광주] 2027년 원예특작분야 사업신청ㆍ접수 공고",
  "[경남] 함안군 2027년 과수 고품질 시설현대화사업 신청 공고",
]) {
  assert.equal(filter.isOffTopic({ name, hashtags: [] }), true, name);
}
assert.equal(filter.isOffTopic({ name: "소상공인 점포환경 개선 지원 (청년창업농 연계)", hashtags: [] }), false, "소상공인 공고는 남긴다");

console.log("ux-2026-12-17: ok");
