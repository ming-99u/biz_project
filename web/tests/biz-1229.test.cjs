// 2026-12-29 점검 — 비즈모아 Analytics config 가드 밖으로 (GA4 page_type (not set) 대응)
// 4사 공통 컴포넌트(web/components/Analytics.tsx) — config(send_page_view:false) 를 if (!w.gtag) 밖에서 1회 호출.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("Analytics — config(send_page_view:false) 는 if (!w.gtag) 가드 밖에서 한 번 부른다", () => {
  const source = fs.readFileSync(path.join(__dirname, "../components/Analytics.tsx"), "utf8");
  const guard = /if \(!w\.gtag\) \{([\s\S]*?)\n    \}/.exec(source);
  assert.ok(guard, "if (!w.gtag) 블록을 찾지 못했다");
  assert.equal(/w\.gtag\("config"/.test(guard[1]), false, "config 가 가드 안에 있으면 gtag.js 가 먼저 로드될 때 건너뛴다");
  assert.match(source, /if \(configuredId !== gaId\) \{/);
  assert.match(source, /w\.gtag\("config", gaId, \{ send_page_view: false \}\);/);
});
