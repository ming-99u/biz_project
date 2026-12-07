// 사이트 설정 — 도메인은 환경변수 하나를 따른다(코드에 박지 않는다). 애드센스도 마찬가지.
const assert = require("node:assert/strict");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { load } = require("./_load.cjs");

const site = load("site");

// 기본값 — 아직 도메인 구매 전이라 mmooaa.com 을 기본으로 둔다
assert.equal(site.SITE_URL, "https://mmooaa.com");
assert.ok(!site.SITE_URL.endsWith("/"), "SITE_URL 끝에 슬래시가 없어야 경로 조합이 깨지지 않는다");
assert.equal(site.SITE_NAME.length > 0, true);
assert.equal(site.TRUST_PAGES.length, 4, "정책 페이지 4종");
assert.deepEqual(site.TRUST_PAGES.map((p) => p.href), ["/about", "/contact", "/terms", "/privacy"]);
assert.equal(site.NAV_ITEMS.length, 8, "자금·상환·대환·진단·지금 신청·공고·비교·후기 8칸");
assert.equal(site.SITE_NAME, "비즈모아");
assert.equal(site.SITE_MARK, "비");
assert.equal(site.NAV_ITEMS.filter((i) => i.short).length, 8, "휴대폰 메뉴는 short 를 쓴다");
assert.ok(site.NAV_ITEMS.some((i) => i.href === "/open"), "지금 신청 가능한 공고 허브가 메뉴에 있다");
// 2026-12-07: 상세·계산기에서만 링크되던 비교 가이드를 상단 메뉴에 올렸다
assert.ok(site.NAV_ITEMS.some((i) => i.href === "/compare"), "비교 가이드가 상단 메뉴에 있다");

// 애드센스 — 값이 없으면 아무것도 켜지 않는다(승인 전 빈 광고칸 방지)
assert.equal(site.ADSENSE_CLIENT, "");
assert.equal(site.ADSENSE_PUB_ID, site.ADSENSE_PUB_ID_DEFAULT, "ads.txt 는 공통 게시자 ID 를 기본값으로 쓴다");
assert.match(site.ADSENSE_PUB_ID, /^pub-\d{16}$/, "ads.txt 는 pub- 형식");

// 환경변수를 넣으면 그 값을 따르고, 슬래시는 떼고, 애드센스 ID 는 pub- 로 뽑아낸다
const loader = path.join(__dirname, "_load.cjs");
const run = (env) =>
  execFileSync(
    process.execPath,
    ["-e", `const {load}=require(${JSON.stringify(loader)});const s=load('site');console.log(JSON.stringify({url:s.SITE_URL,client:s.ADSENSE_CLIENT,pub:s.ADSENSE_PUB_ID}))`],
    { env: { ...process.env, ...env }, encoding: "utf8" },
  ).trim();

const custom = JSON.parse(run({ NEXT_PUBLIC_SITE_URL: "https://biz.mmooaa.com/" }));
assert.equal(custom.url, "https://biz.mmooaa.com", "끝 슬래시를 뗀다");

const adsense = JSON.parse(run({ NEXT_PUBLIC_ADSENSE_CLIENT: "ca-pub-1234567890123456" }));
assert.equal(adsense.client, "ca-pub-1234567890123456");
assert.equal(adsense.pub, "pub-1234567890123456", "ads.txt 는 pub- 형식을 쓴다");

const explicit = JSON.parse(run({ NEXT_PUBLIC_ADSENSE_PUB_ID: "pub-9876543210987654" }));
assert.equal(explicit.pub, "pub-9876543210987654");

const garbage = JSON.parse(run({ NEXT_PUBLIC_ADSENSE_CLIENT: "not-a-client-id" }));
assert.equal(garbage.client, "", "형식이 틀린 값은 켜지 않는다");
assert.equal(garbage.pub, "pub-2593608823640786", "형식이 틀리면 기본 게시자 ID 로 돌아간다");

console.log("site.test.cjs 통과");
