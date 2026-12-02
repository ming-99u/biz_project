// 계산기 페이지의 구조화 데이터 — 모든 계산기가 WebApplication + FAQPage 를 내야 한다
// node tests/calc-seo.test.cjs
//
// 2026-12-02 라이브 점검: /calculator/repay 에는 FAQ·FAQPage 가 있는데 /calculator/refinance 에는
// 없다(WebApplication 만). 같은 계산기 묶음에서 하나만 빠지면 검색·AI 답변에서 인용될 때
// 문답이 사라지므로, 화면에 FAQ 를 그리고 같은 배열로 JSON-LD 를 만드는지 소스로 확인한다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const CALCULATORS = ["repay", "refinance"];

for (const slug of CALCULATORS) {
  const src = read(`app/calculator/${slug}/page.tsx`);

  // 1) 화면·구조화 데이터가 같은 FAQ 배열을 쓴다
  assert.match(src, /const FAQ = \[/, `${slug}: FAQ 배열이 있어야 한다`);
  assert.match(src, /"@type": "FAQPage"/, `${slug}: FAQPage 구조화 데이터가 있어야 한다`);
  assert.match(src, /"@type": "WebApplication"/, `${slug}: WebApplication 구조화 데이터가 있어야 한다`);
  assert.match(src, /mainEntity: FAQ\.map/, `${slug}: FAQPage 는 화면과 같은 FAQ 배열로 만든다`);
  assert.match(src, /\{FAQ\.map\(/, `${slug}: 화면에도 같은 FAQ 를 그린다`);

  // 2) 문항이 2개 이상이고 답이 비지 않았다
  const block = src.slice(src.indexOf("const FAQ = ["), src.indexOf("];", src.indexOf("const FAQ = [")));
  const questions = block.match(/q: "/g) || [];
  assert.ok(questions.length >= 2, `${slug}: FAQ 문항이 2개 이상이어야 한다 (지금 ${questions.length}개)`);
  assert.ok(!/a: ""/.test(block), `${slug}: 빈 답변이 있으면 안 된다`);
}

console.log("calc SEO checks passed");
