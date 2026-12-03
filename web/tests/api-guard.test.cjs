// 공개 API 방어 — CORS 출처 제한과 연속 조회 가드가 정한 대로 동작하는지 지킨다.
//
//  - 모르는 오리진에는 Access-Control-Allow-Origin 을 붙이지 않는다(브라우저가 읽지 못한다)
//  - 사이트 자체 도메인·개발 중 로컬 주소에는 요청한 출처를 그대로 돌려준다
//  - 같은 IP 가 1분에 100번 넘게 지원사업 검색을 부르면 429
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const guard = load("api-guard");
const web = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(web, p), "utf8");

const req = (headers = {}) => ({
  headers: { get: (name) => headers[String(name).toLowerCase()] ?? null },
});

guard.resetApiGuardForTests();

// 1) 자사 도메인 — 요청한 출처를 그대로 돌려주고 Vary: Origin 을 붙인다
const own = guard.corsHeaders(req({ origin: "https://biz.mmooaa.com" }));
assert.equal(own["Access-Control-Allow-Origin"], "https://biz.mmooaa.com", "자사 도메인은 허용");
assert.equal(own.Vary, "Origin", "캐시가 출처별로 갈리게 Vary: Origin");

// 2) 모르는 오리진 — 헤더를 붙이지 않는다 (`*` 를 두지 않는 것이 이 사이트의 기준)
for (const origin of ["https://evil.example", "https://biz.mmooaa.com.evil.example", "http://biz.mmooaa.com"]) {
  const headers = guard.corsHeaders(req({ origin }));
  assert.equal(headers["Access-Control-Allow-Origin"], undefined, `허용하지 않아야 한다: ${origin}`);
  assert.equal(headers.Vary, "Origin", "막은 응답에도 Vary 는 붙는다");
}
assert.equal(guard.corsHeaders(req())["Access-Control-Allow-Origin"], undefined, "Origin 없는 요청에는 붙이지 않는다");

// 3) 개발 중 로컬 주소 — NODE_ENV 가 production 이 아니면 허용, 배포 빌드에서는 막는다
const prodBefore = process.env.NODE_ENV;
process.env.NODE_ENV = "development";
guard.resetApiGuardForTests();
assert.equal(guard.isAllowedOrigin("http://localhost:3002"), true, "개발 중 localhost 허용");
assert.equal(guard.isAllowedOrigin("http://127.0.0.1:3002"), true, "개발 중 127.0.0.1 허용");
process.env.NODE_ENV = "production";
guard.resetApiGuardForTests();
assert.equal(guard.isAllowedOrigin("http://localhost:3002"), false, "배포 빌드에서는 localhost 불가");
process.env.NODE_ENV = prodBefore;
guard.resetApiGuardForTests();

// 4) 같은 IP 는 1분에 100번까지 — 101번째에 429 (Retry-After 1~60초)
const ip = { "cf-connecting-ip": "203.0.113.7" };
const now = 10_000;
for (let i = 1; i <= 100; i += 1) {
  const result = guard.guardRequestBurst(req(ip), undefined, now);
  assert.equal(result.ok, true, `${i}번째 요청은 통과`);
}
const blocked = guard.guardRequestBurst(req(ip), undefined, now);
assert.equal(blocked.ok, false, "101번째 요청은 막는다");
assert.ok(blocked.retryAfter >= 1 && blocked.retryAfter <= 60, "Retry-After 는 1~60초");

// 5) 1분이 지나면 다시 통과 — 창이 미끄러진다
assert.equal(guard.guardRequestBurst(req(ip), undefined, now + 60_001).ok, true, "1분 뒤에는 다시 통과");

// 6) IP 마다 따로 센다
guard.resetApiGuardForTests();
for (let i = 0; i < 100; i += 1) guard.guardRequestBurst(req(ip), undefined, now);
assert.equal(guard.guardRequestBurst(req({ "cf-connecting-ip": "198.51.100.9" }), undefined, now).ok, true, "다른 IP 는 따로");

// 7) 요청자 IP — Cloudflare 헤더를 먼저 보고, 없으면 X-Forwarded-For 첫 값
assert.equal(guard.clientIp(req({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "10.0.0.1" })), "203.0.113.7");
assert.equal(guard.clientIp(req({ "x-forwarded-for": "10.0.0.1, 70.41.3.18" })), "10.0.0.1");
assert.equal(guard.clientIp(req()), "unknown");

// 8) 회귀 방지 — 설정이 `*` 로 열지 않았는지, 목록 라우트가 가드를 거는지
const nextConfig = read("next.config.js");
assert.doesNotMatch(nextConfig, /Access-Control-Allow-Origin[\s\S]{0,40}"\*"/, "next.config.js 에 ACAO * 를 두면 안 된다");
assert.match(nextConfig, /publicCors/, "공개 API 프리플라이트 안내를 둔다");

const programs = read("app/api/programs/route.ts");
assert.match(programs, /guardRequestBurst/, "/api/programs 는 연속 조회 가드를 건다");
assert.match(programs, /corsHeaders/, "/api/programs 응답은 corsHeaders 를 쓴다");
assert.match(programs, /RATE_LIMITED/, "막을 때는 code=RATE_LIMITED 로 알려 준다");
assert.match(programs, /Retry-After/, "429 응답에 Retry-After 를 붙인다");

process.stdout.write("api-guard: CORS 자사 도메인 제한·연속 조회 429 확인 완료\n");
