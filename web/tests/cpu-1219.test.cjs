// 비즈모아 2026-12-19 점검 — ① 엣지 캐시(공개 RSC·download) ② 스냅샷 예산 ③ /admin 집계·금리표·수집 기록
// ④ 검색 API 칸 ⑤ 커뮤니티 빈 상태.
//
// 12-19 점검(Cloudflare 24h): CPU 초과 196건·503 192건, 실패 상위가 모두 `/programs/…/download` 였고
// 원인은 (a) biz Worker 가 공개 RSC(프리페치)를 캐시에서 빼 둔 것 (b) download 화면을 120건만 미리 그린 것.
// /admin 은 소상공인 무관 44건을 빼지 않아 목록(322)과 숫자가 어긋났고, '최근 수집'은 함수만 있고 호출이
// 없어 늘 비었으며, 금리표는 아무도 채우지 않는 biz_funds 를 봤다. 검색 API 는 6칸뿐이었다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { load } = require("./_load.cjs");

const web = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(web, p), "utf8");
/** 주석을 뺀 코드만 본다 — "예전에는 이렇게 했다" 설명에 걸리지 않게 */
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

/** fetch Request 와 같은 headers 인터페이스만 있으면 된다 */
function req(method = "GET", headers = {}) {
  const map = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    method,
    headers: {
      get: (name) => map.get(String(name).toLowerCase()) ?? null,
      has: (name) => map.has(String(name).toLowerCase()),
    },
  };
}
const url = (raw) => new URL(raw, "https://biz.mmooaa.com");

(async () => {
  const rules = await import(pathToFileURL(path.join(web, "edge-cache-rules.mjs")).href);

  // ── ① 엣지 캐시 규칙 ─────────────────────────────────────────
  {
    const rsc = rules.cacheRule(req("GET", { RSC: "1", "Next-Router-Prefetch": "1", "Next-Router-State-Tree": "abc" }), url("/programs"));
    assert.ok(rsc, "공개 화면의 RSC(프리페치) 요청은 캐시 대상이다");
    assert.equal(rsc.kind, "rsc");
    assert.match(rsc.variant, /^p:/, "프리페치 여부를 키 변형에 넣는다");

    const html = rules.cacheRule(req("GET", { Accept: "text/html" }), url("/programs/bizinfo%3APBLN_1/download"));
    assert.equal(html.kind, "html", "download 화면 HTML 도 캐시한다(옛 공고 503 의 자리)");

    assert.equal(rules.cacheRule(req("GET", { Accept: "text/html" }), url("/admin")), null, "/admin 은 절대 캐시하지 않는다");
    assert.equal(rules.cacheRule(req("GET", { RSC: "1" }), url("/admin")), null, "/admin RSC 도 캐시하지 않는다");
    assert.equal(rules.cacheRule(req("GET", { Accept: "text/html" }), url("/api/programs")), null, "API 는 자기 캐시 규칙을 쓴다");
    assert.equal(rules.cacheRule(req("GET", { Accept: "text/html" }), url("/programs?category=%EA%B8%88%EC%9C%B5")), null, "조건별 주소 HTML 은 캐시하지 않는다");
    assert.equal(rules.cacheRule(req("POST"), url("/programs")), null, "GET 만");
    assert.equal(rules.cacheRule(req("GET", { Origin: "https://evil.test" }), url("/programs")), null, "CORS 요청은 출처별로 다르다");
    assert.equal(rules.cacheRule(req("GET", { "Cache-Control": "no-cache" }), url("/programs")), null, "새로 고침은 담지 않는다");

    const key = rules.cacheKey(url("/programs?_rsc=xyz"), { kind: "rsc", ttl: 3600, variant: "p:1234" }, "v9");
    assert.match(key, /\/v9\/programs#p:1234$/, "_rsc 값은 키에서 빼고 변형을 붙인다");

    assert.equal(rules.duplicateQueryHeader(url("/programs?q=%EC%88%98%EC%82%B0")), "noindex, follow", "검색 주소는 색인에서 뺀다");
    assert.equal(rules.duplicateQueryHeader(url("/programs?category=%EA%B8%88%EC%9C%B5")), "noindex, follow");
    assert.equal(rules.duplicateQueryHeader(url("/programs")), null, "조건 없는 목록은 색인 대상");
  }

  // ── worker.ts 가 규칙을 쓰고 noindex 를 붙인다 ────────────────
  {
    const worker = code(read("worker.ts"));
    assert.match(worker, /from "\.\/edge-cache-rules\.mjs"/, "판단 규칙은 테스트 가능한 모듈에서 가져온다");
    assert.match(worker, /duplicateQueryHeader/, "필터 주소에 noindex 머리표를 붙인다");
    assert.match(worker, /X-Robots-Tag/, "머리표 이름");
    assert.doesNotMatch(worker, /Next-Router-Prefetch"\)\s*\|\|\s*url\.searchParams\.has\("_rsc"\)\s*\)\s*\{\s*return false/, "RSC 를 캐시에서 빼지 않는다");
  }

  // ── download 미리 그리기 상한 ────────────────────────────────
  {
    const page = code(read("app/programs/[id]/download/page.tsx"));
    const limit = Number((page.match(/\.slice\(0, (\d+)\)/) || [])[1]);
    assert.ok(limit >= 400, `download 화면은 400건 이상 미리 그린다(지금 ${limit})`);
  }

  // ── ③ /admin 집계 — 소상공인 무관 제외 ───────────────────────
  {
    const { summarizePrograms } = load("admin-stats");
    const row = (over) => ({
      id: over.id,
      name: over.name,
      category: "금융",
      apply_start: null,
      apply_end: over.apply_end ?? "2026-12-31",
      status: null,
      hashtags: over.hashtags ?? [],
      views: 0,
      attachments: [],
      attachment_summary: "",
      limit_text: "",
      refined_at: null,
      updated_at: null,
    });
    const stats = summarizePrograms(
      [
        row({ id: "a", name: "소상공인 운전자금 지원" }),
        row({ id: "b", name: "청년농업인 영농자금 지원" }), // 소상공인 무관
        row({ id: "c", name: "데이터센터 구축 지원" }), // 소상공인 무관
        row({ id: "d", name: "소상공인 스마트상점", hashtags: ["농가"] }), // 소상공인 낱말이 있으면 남는다
      ],
      "2026-12-19"
    );
    assert.equal(stats.total, 2, "목록과 같은 기준으로 소상공인 무관 공고를 뺀다");
    assert.equal(stats.offTopic, 2, "뺀 수는 따로 센다");
    assert.equal(stats.total + stats.offTopic, 4);
  }

  // ── ③ 금리표·수집 기록 ───────────────────────────────────────
  {
    const overview = code(read("lib/admin-overview.ts"));
    assert.doesNotMatch(overview, /from\("biz_funds"\)/, "아무도 채우지 않는 biz_funds 를 보지 않는다");
    assert.match(overview, /biz_calc_rules"\)\.select\("slug,effective_from,verified_at,updated_at,note,payload"\)/, "금리표는 biz_calc_rules 의 funds 행");
    assert.match(overview, /quarterLabel/, "funds payload 의 분기 라벨을 읽는다");

    const pipeline = code(fs.readFileSync(path.join(web, "..", "pipeline/src/biz_data/cli.py"), "utf8"));
    assert.match(pipeline, /_log_run\(/, "수집·적재 끝에 실행 기록을 남긴다");
    assert.match(pipeline, /biz_collect_runs|def log_run/, "실행 기록 표(biz_collect_runs)로 간다");
  }

  // ── ④ 검색 API 응답 칸 ──────────────────────────────────────
  {
    const route = code(read("app/api/programs/route.ts"));
    for (const field of ["limitText", "status", "applyEnd", "hasDocuments"]) {
      assert.ok(route.includes(`${field}:`), `검색 응답에 ${field} 가 있어야 한다(에이전트가 한 번에 읽게)`);
    }
  }

  // ── ⑤ 커뮤니티 빈 상태 ──────────────────────────────────────
  {
    const board = read("components/CommunityBoard.tsx");
    assert.match(board, /첫 글은 로그인한 뒤/, "빈 화면에 무엇을 올리면 되는지 안내를 둔다");
  }

  console.log("cpu-1219.test 통과");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
