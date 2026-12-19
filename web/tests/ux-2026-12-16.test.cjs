// 2026-12-16 4개 사이트 통합 점검 → 비즈모아 개선 PR
//
// 지키려는 것
//  1) 목록 화면·목록 API 가 **요청마다 DB 를 읽고 337행을 다시 다듬지 않는다** — 그 한 번이 실측 63ms 로
//     Workers 무료 플랜 CPU 10ms 를 넘겨 `/programs` 가 500, `/api/programs`·`/llms.txt` 가 503 이었다.
//  2) 브라우저로 넘기는 카드는 **첫 20장**뿐이고(HTML 569KB → 97KB), 나머지는 화면이 `/api/programs` 에서
//     받아 이어 붙인다. 첫 화면·색인 링크는 그대로다.
//  3) 첫 20장은 **마감되지 않은 공고**다 — 마감임박순 앞쪽이 이미 마감된 글이면 화면이 비어 버린다.
//  4) 엣지 캐시 worker 는 캐시 판단을 edge-cache-rules.mjs 에 맡기고, Durable Object 클래스를 직접 내보낸다.
//     (2026-12-19: 공개 RSC(프리페치)는 캐시한다 — 판단 규칙과 이유는 tests/cpu-1219.test.cjs)
//  5) 메타 설명은 문장 중간에서 끊기지 않고, 한도·마감이 스니펫에 남는다.
//  6) 첨부에 서식 파일이 없다고 "서식이 따로 없는 공고"라고 단정하지 않는다(별지 서식이 본문에 있다).
//  7) 기간 연장 공고는 숫자를 바꾸지 않고 "(기간 연장)"으로 표시한다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const list = load("program-list");
const filter = load("program-filter");
const site = load("site");

// ── 1) 목록 데이터는 시작할 때 한 번 ───────────────────────────────
assert.ok(list.CARD_ITEMS.length > 100, `카드 목록이 만들어진다 (${list.CARD_ITEMS.length}건)`);
assert.equal(list.CARD_ITEMS.length, filter.sortPrograms(list.CARD_ITEMS, filter.DEFAULT_SORT).length);

const counts = list.listCounts("2026-12-16");
assert.equal(counts.total, list.CARD_ITEMS.length, "전체 = 마감 + 신청 가능");
assert.equal(counts.live + counts.expired, counts.total);

const first = list.firstPage("2026-12-16", list.FIRST_PAGE);
assert.equal(first.length, Math.min(list.FIRST_PAGE, counts.live));
assert.ok(
  first.every((program) => !filter.isExpired(program, "2026-12-16")),
  "첫 화면 카드에 마감된 공고가 섞이지 않는다",
);
assert.deepEqual(
  first.map((p) => p.id),
  list.CARD_ITEMS.filter((p) => !filter.isExpired(p, "2026-12-16")).slice(0, list.FIRST_PAGE).map((p) => p.id),
);

// API 목록 — 마감 제외 목록의 offset 은 '신청 가능한 공고'의 순번이다
const page2 = list.apiItems(0, 5, false, "2026-12-16");
assert.deepEqual(page2.map((row) => row.id), first.slice(0, 5).map((p) => p.id), "API 첫 5건 = 화면 첫 5건");
assert.equal(list.apiTotal(false, "2026-12-16"), counts.live);
assert.equal(list.apiTotal(true, "2026-12-16"), counts.total);
const offset20 = list.apiItems(20, 3, false, "2026-12-16");
const liveList = list.CARD_ITEMS.filter((p) => !filter.isExpired(p, "2026-12-16"));
assert.deepEqual(offset20.map((row) => row.id), liveList.slice(20, 23).map((p) => p.id), "offset 은 걸러진 목록 기준");

// 카드 한 줄에 화면이 그리는 값이 다 있다 — 나머지 카드를 브라우저가 그릴 수 있어야 한다
const sample = page2[0];
for (const key of ["id", "name", "category", "region", "provider", "summary", "blurb", "applyStart", "applyEnd", "limitRaw", "hasDocuments"]) {
  assert.ok(key in sample, `API 응답에 ${key} 가 있다`);
}
assert.equal(sample.detailUrl, `https://mmooaa.com/programs/${encodeURIComponent(sample.id)}`.replace("https://mmooaa.com", sample.detailUrl.split("/programs/")[0]));

// 브라우저가 API 로 받은 카드가 서버가 그린 카드와 **같은 값**이어야 한다 — 다르면 목록이 눈에 보이게 바뀔다
const cardLib = load("card-item");
const sameId = first[0].id;
const apiRow = list.apiItems(0, list.CARD_ITEMS.length, true, "2026-12-16").find((row) => row.id === sameId);
assert.ok(apiRow, "서버가 그린 첫 카드가 API 목록에도 있다");
const fromApi = cardLib.cardFromApiItem(apiRow);
for (const key of ["blurb", "summary", "limit_text", "region", "provider", "apply_start", "apply_end", "views", "hasDocuments"]) {
  assert.deepEqual(fromApi[key], first[0][key], `${key} 가 서버 카드와 같다`);
}
assert.equal(Boolean(fromApi.needsCheck), Boolean(first[0].needsCheck));

// ── 2) 화면·API 는 요청 때 DB 를 읽지 않는다 ──────────────────────
const listPage = read("app/programs/page.tsx");
assert.ok(!listPage.includes("getPrograms("), "목록 화면이 요청마다 DB 를 읽지 않는다");
assert.match(listPage, /firstPage\(today, FIRST_PAGE\)/, "서버는 첫 20장만 그린다");
assert.match(listPage, /CARD_FACETS/, "분야·지역 칩도 미리 만든 값");

const route = read("app/api/programs/route.ts");
assert.ok(!route.includes("getPrograms("), "목록 API 가 요청마다 DB 를 읽지 않는다");
assert.match(route, /apiItems\(offset, take, includeClosed, today\)/);
assert.match(route, /apiTotal\(includeClosed, today\)/);

const browser = read("components/ProgramsBrowser.tsx");
assert.match(browser, /\/api\/programs\?limit=\$\{FETCH_CHUNK\}&offset=\$\{offset\}&include_closed=1/, "나머지 카드는 화면이 받아 온다");
assert.match(browser, /cardFromApiItem/, "받은 값을 카드 모양으로 바꾼다");
assert.match(browser, /allRef/, "받는 중에도 첫 카드는 그대로 둔다");

// ── 3) 엣지 캐시 worker ─────────────────────────────────────────
const worker = read("worker.ts");
assert.match(worker, /export \{ DOQueueHandler \} from "\.\/\.open-next\/worker\.js"/, "DO 클래스를 직접 내보낸다");
assert.ok(!/export \* from/.test(worker), "export * 로는 wrangler 가 DO 클래스를 찾지 못한다(2026-12-16 배포 경고)");
assert.match(worker, /from "\.\/edge-cache-rules\.mjs"/, "캐시 판단은 테스트 가능한 규칙 모듈이 한다(2026-12-19)");
assert.match(worker, /cacheRule\(/, "worker 는 규칙에 물어 캐시한다");
assert.match(worker, /CF_VERSION_METADATA/, "캐시 키에 배포 판을 쓴다");
const wrangler = read("wrangler.jsonc");
assert.match(wrangler, /"version_metadata": \{ "binding": "CF_VERSION_METADATA" \}/);

// ── 4) llms.txt 경량화 ─────────────────────────────────────────
const llms = read("app/llms.txt/route.ts");
assert.match(llms, /import \{ CARD_ITEMS \} from "@\/lib\/program-list"/, "미리 만든 카드 목록을 쓴다");
assert.match(llms, /const TOP = 30/, "상위 30건만 자세히");
assert.ok(!llms.includes("plainTextForLlms"), "공고마다 원문 요약 160자를 붙이지 않는다(124KB → 52KB)");
assert.match(llms, /한도 \$\{amount\?\.text \?\? "공고 확인"\}/, "한도가 한 줄에 남는다");

// ── 5) 메타 설명 — 문장 경계 ─────────────────────────────────────
const long = "국방부는 군수품의 품질 개선 및 전투준비태세 향상을 위해 군 도입이 필요하다고 판단되는 상용품을 소량 구매하여 일부 부대에서 시범사용하는 제도를 운영하고 있습니다. 시범사용을 통해 평가합니다.";
const cut = site.metaDescription(long, 150);
assert.ok(cut.length <= 150, "150자를 넘지 않는다");
assert.ok(!cut.endsWith("하"), "말 중간에서 끊지 않는다");
assert.ok(/[.?!。…]$/.test(cut), `문장을 끝내거나 말줄임표로 끝난다: ${cut.slice(-12)}`);
assert.ok(!site.metaDescription("가".repeat(300), 150).includes(" "), "공백이 없으면 그냥 자른다");
assert.ok(site.metaDescription("가".repeat(300), 150).length <= 150);

const detail = read("app/programs/[id]/page.tsx");
assert.match(detail, /const facts = \[/, "메타 설명에 한도·마감을 자리로 잡는다");
assert.match(detail, /마감`/, "마감을 스니펫에 남긴다");
assert.match(detail, /RELATED_POOL/, "유사 공고도 요청마다 DB 를 읽지 않는다");

// ── 6) '서식이 따로 없는 공고' 단정 제거 ─────────────────────────
assert.ok(!detail.includes("서식이 따로 없는 공고예요. 공고문에서 자격·기간·제출서류를 먼저 확인하세요."), "사실과 다른 단정 문구를 쓰지 않는다");
assert.match(detail, /annexForms/, "공고문에 별지 서식이 있는지 본다");
assert.match(detail, /별지 서식이 붙어 있어요/);
assert.match(detail, /신청 서식 파일은 따로 첨부되어 있지 않아요/);

// ── 7) 기간 연장 표시 ───────────────────────────────────────────
assert.equal(filter.isExtendedNotice("2026년 진주시 단체관광객 유치 인센티브 지원계획 연장 공고"), true);
assert.equal(filter.isExtendedNotice("[경기] 화성시 2026년 음식점 주방 청소 비용 지원사업 대상업소 추가모집 기간연장 공고"), true);
assert.equal(filter.isExtendedNotice("2027년 제1회 신기술(NET)지정 신규신청 및 유효기간 연장신청 접수 공고"), false, "유효기간 연장신청은 공고 기간 연장이 아니다");
assert.equal(filter.isExtendedNotice("2026년 소상공인 정책자금 융자계획 공고"), false);
assert.equal(
  filter.periodText({ apply_start: "2026-09-28", apply_end: "2026-12-31", name: "… 신청기간 연장 공고" }),
  "2026-09-28 ~ 2026-12-31 (기간 연장)",
);
assert.equal(
  filter.periodText({ apply_start: "2026-09-28", apply_end: "2026-12-31", name: "2026년 융자계획 공고" }),
  "2026-09-28 ~ 2026-12-31",
);
assert.match(detail, /extended \?/, "상세에서도 연장 공고임을 설명한다");

console.log("ux-2026-12-16: ok");
