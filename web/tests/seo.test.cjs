// 검색·AI 크롤러 안내 — robots.txt 의 봇 목록과 sitemap·llms.txt 의 비교 글 반영.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const ROOT = path.join(__dirname, "..");
const seo = load("seo");
const indexnow = load("indexnow");

// 1) robots.txt 에 AI 크롤러가 하나씩 명시돼 있다
const REQUIRED = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "Claude-User",
  "PerplexityBot",
  "Perplexity-User",
  "Google-Extended",
  "Applebot-Extended",
];
for (const bot of REQUIRED) {
  assert.ok(seo.AI_CRAWLERS.includes(bot), `AI_CRAWLERS 에 ${bot} 이(가) 없습니다`);
}
const robotsSource = fs.readFileSync(path.join(ROOT, "app", "robots.ts"), "utf8");
assert.ok(robotsSource.includes("AI_CRAWLERS"), "robots.ts 가 AI_CRAWLERS 를 써야 한다");
assert.ok(robotsSource.includes("disallow"), "robots.ts 에 비공개 경로가 있어야 한다");

// 2) llms.txt·sitemap 이 비교 글을 싣는다
const llms = fs.readFileSync(path.join(ROOT, "app", "llms.txt", "route.ts"), "utf8");
for (const needle of ["COMPARE_SLUGS", "/calculator/repay?principal=", "/calculator/refinance?balance=", "&flags=", "INDEXNOW_KEY"]) {
  assert.ok(llms.includes(needle), `llms.txt 에 ${needle} 안내가 없습니다`);
}
const sitemap = fs.readFileSync(path.join(ROOT, "app", "sitemap.ts"), "utf8");
assert.ok(sitemap.includes("COMPARE_SLUGS"), "sitemap 이 비교 글을 실어야 한다");

// 3) IndexNow 키 파일 — 파일명이 키와 같고, 내용도 키
assert.match(indexnow.INDEXNOW_KEY, /^[0-9a-f]{8,128}$/);
assert.equal(indexnow.indexNowKeyPath(), `/${indexnow.INDEXNOW_KEY}.txt`);
const route = path.join(ROOT, "app", `${indexnow.INDEXNOW_KEY}.txt`, "route.ts");
assert.ok(fs.existsSync(route), "IndexNow 키 파일 라우트가 없습니다");

console.log("seo.test 통과");
