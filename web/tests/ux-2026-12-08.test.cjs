// 2026-12-08 4개 사이트 통합 점검 → 비즈모아 통합 개선 PR
//
// 지키려는 것
//  1) 기간 표기에 `?` 를 남기지 않는다 — 시작만 `~ 상시 접수`, 끝만 `~ 2026-12-31`, 둘 다 없으면 '기간 확인'
//  2) `/open` 머리 요약의 세부 합계가 전체 건수와 맞는다('접수 중' 누락 금지)
//  3) 사이트맵에서 공고 상한(200건)을 걷었다 — 새 글이 조용히 빠지지 않게
//  4) 서식 다운로드의 '광고가 있습니다' 문구는 광고 단위가 설정된 배포에서만
//  5) 상세 SSR HTML 에 '후기를 불러오고 있어요…' 가 박혀 나가지 않는다
//  6) JSON-LD 설명문은 기업마당 원문보다 AI 해설, 계산기 링크에는 한도·금리 프리필
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ── 1) 기간 표기 ────────────────────────────────────────────────
const filter = load("program-filter");
assert.equal(filter.periodText({ apply_start: "2026-12-01", apply_end: "2026-12-31" }), "2026-12-01 ~ 2026-12-31");
assert.equal(
  filter.periodText({ apply_start: "2026-12-01", apply_end: null }),
  "2026-12-01 ~ 상시 접수",
  "시작일만 있으면 '?' 가 아니라 상시 접수",
);
assert.equal(filter.periodText({ apply_start: null, apply_end: "2026-12-31" }), "~ 2026-12-31", "끝만 있으면 시작 없이");
assert.match(filter.periodText({ apply_start: null, apply_end: null }), /기간 확인/, "둘 다 없을 때만 기간 확인");
for (const start of [null, "2026-12-01"]) {
  for (const end of [null, "2026-12-31"]) {
    assert.ok(!filter.periodText({ apply_start: start, apply_end: end }).includes("?"), "기간에 '?' 를 남기지 않는다");
  }
}

// ── 2) `/open` 머리 요약 ────────────────────────────────────────
const openHub = read("components/OpenHub.tsx");
assert.match(openHub, /접수 중 <strong className="figure-inline">\{groups\.open\.length\}<\/strong>건/, "머리 요약에 '접수 중' 건수");
for (const key of ["soon", "open", "always", "unknown"]) {
  assert.match(openHub, new RegExp(`groups\\.${key}\\.length`), `${key} 묶음 건수가 요약에 있어야 한다`);
}

// ── 3) 사이트맵 상한 ────────────────────────────────────────────
const sitemap = read("app/sitemap.ts");
assert.ok(!/slice\(0,\s*200\)/.test(sitemap), "사이트맵에서 200건 상한을 걷었다");
assert.match(sitemap, /isExpired/, "마감된 공고는 여전히 뺀다");

// ── 4) 서식 다운로드 광고 문구 ───────────────────────────────────
const adsConfig = load("ads-config");
assert.equal(adsConfig.adSlotConfigured("post-top"), false, "광고 단위가 없는 배포에서는 광고를 그리지 않는다");
assert.equal(adsConfig.adSlotId("post-top"), "");
// 광고 단위 ID 가 있으면 그린다 — 환경변수를 읽는 시점이 import 라 새 프로세스에서 확인한다
const { execFileSync } = require("node:child_process");
const probe = `const { load } = require(${JSON.stringify(path.join(__dirname, "_load.cjs"))}); const ads = load("ads-config"); process.stdout.write(ads.adSlotId("post-top") + ":" + ads.adSlotConfigured("post-top"));`;
const probeOut = execFileSync(process.execPath, ["-e", probe], {
  env: { ...process.env, NEXT_PUBLIC_ADSENSE_CLIENT: "ca-pub-1234567890123456", NEXT_PUBLIC_ADSENSE_SLOT_POST_TOP: "1234567890" },
  encoding: "utf8",
});
assert.equal(probeOut, "1234567890:true", "광고 단위가 설정되면 그 자리에 광고를 그린다");
const download = read("app/programs/[id]/download/page.tsx");
assert.match(download, /adSlotConfigured/, "광고 단위 설정을 확인한 뒤 문구를 붙인다");
assert.match(download, /showsAd \? " 이 페이지에는 광고가 있습니다\." : ""/, "문구는 조건부");
assert.ok(!/내려받습니다\. 이 페이지에는 광고가 있습니다\./.test(download), "문구가 무조건 박혀 있으면 안 된다");

// ── 5) 후기 칸 SSR ─────────────────────────────────────────────
const reviews = read("components/CommunityProgramReviews.tsx");
assert.match(reviews, /const \[mounted, setMounted\] = useState\(false\)/, "마운트 상태를 둔다");
assert.match(reviews, /setMounted\(true\)/);
const loadingBlock = reviews.slice(reviews.indexOf("if (!data)"), reviews.indexOf("// 웹 후기 글은 위"));
assert.match(loadingBlock, /mounted \? \(/, "로딩 문구는 마운트 뒤에만");
assert.ok(loadingBlock.includes("후기를 불러오고 있어요…"), "문구 자체는 남긴다(브라우저에서만)");
assert.ok(
  !/if \(!data\)[\s\S]*?<Text[^>]*>후기를 불러오고 있어요…<\/Text>[\s\S]*?\n  \}/.test(loadingBlock),
  "SSR 경로에 로딩 문구를 그대로 두지 않는다",
);

// ── 6) JSON-LD 설명문 · 계산기 프리필 ───────────────────────────
const detail = read("app/programs/[id]/page.tsx");
assert.match(detail, /description: jsonLdDescription/, "JSON-LD description 은 해설 우선 값");
assert.match(detail, /guide\?\.attachment_summary/, "AI 3줄 정리를 먼저 쓴다");
assert.match(detail, /guide\?\.headline/, "없으면 한 줄 해설");
assert.match(detail, /const repayCalcHref = preview \? repayHref\(preview\) : "\/calculator\/repay"/, "상환 계산기 프리필");
assert.match(detail, /refinanceCalcHref/, "대환 계산기도 같은 값으로 프리필");
assert.ok(!/href="\/calculator\/repay"/.test(detail), "맨 링크로 되돌리지 않는다");

console.log("ux-2026-12-08: 통과");
