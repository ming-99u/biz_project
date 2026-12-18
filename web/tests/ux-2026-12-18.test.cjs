// 2026-12-18 통합 점검 — 화면 정리 함수가 금액·이메일·날짜를 망가뜨리던 것.
//
// 근거: _chk1218/report-2026-12-18.md 1-2 · reports/biz-2026-12-18-morning.md 3-①
//  web/lib/text.ts 의 collapseRepeats 가 되풀이 덩어리를 한글인지 보지 않고 접어서
//  `5,000,000원` → `5,000원`, `jwjwjw@kead.or.kr` → `jw@kead.or.kr`, `02-000-0000` → `02-00`,
//  `2026.11.11` → `2026.11` 로 만들어 라이브 화면에 잘못된 신청 주소가 나갔다.
//  파이프라인(normalize.py)은 2026-12-10 에 한글 가드를 넣었는데 화면 쪽만 빠져 있었다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const text = load("text");
const filter = load("program-filter");
const snapshot = require("../data/programs.json");

// ── 값은 값이다 — 숫자·기호만 되풀이된 덩어리는 접지 않는다 ──────────────
for (const value of [
  "임의부담금 5,000,000원",
  "1명당 1,000,000원",
  "지원금 1,000,000원",
  "jwjwjw@kead.or.kr",
  "jw3636@jbio.or.kr",
  "02-000-0000",
  "문의 02-000-0000 (평일)",
  "2026.11.11",
  "2026.11.11 까지",
  "사업자등록번호 111-11-11111",
  "1010번째 줄",
  "운송장(AWB/B/L)",
]) {
  assert.equal(text.collapseRepeats(value), value, `값이 깎이면 안 된다: ${value}`);
  assert.equal(text.cleanNoticeText(value), value, `화면 문장에서도 그대로여야 한다: ${value}`);
}

// ── 한글이 든 되풀이는 지금처럼 한 번만 남긴다 ────────────────────────────
assert.equal(text.collapseRepeats("공고공고공고"), "공고");
assert.equal(text.cleanNoticeText("2026년 공고공고공고 안내"), "2026년 공고 안내");
assert.equal(
  text.cleanNoticeText("참여기업 모집 공고(3차)참여기업 모집 공고(3차)"),
  "참여기업 모집 공고(3차)",
  "HWP 표가 되풀이된 줄은 한 번만",
);

// ── 파이프라인(normalize.collapse_repeats)과 같은 값을 낸다 ────────────────
// pipeline/tests/test_normalize.py 의 test_repeated_phrase_is_collapsed 와 같은 입력·기대값
const parity = [
  ["2026년 공고공고공고 안내", "2026년 공고 안내"],
  ["지원금 1,000,000원", "지원금 1,000,000원"],
  ["문의 02-000-0000 (평일)", "문의 02-000-0000 (평일)"],
  ["2026.11.11 까지", "2026.11.11 까지"],
  ["사업자등록번호 111-11-11111", "사업자등록번호 111-11-11111"],
  ["1010번째 줄", "1010번째 줄"],
];
for (const [input, expected] of parity) {
  assert.equal(text.collapseRepeats(input), expected, `파이프라인과 같은 값이어야 한다: ${input}`);
}

// ── 두 번 돌려도 결과가 같다(멱등) ─────────────────────────────────────────
for (const value of ["공고공고공고", "5,000,000원", "jwjwjw@kead.or.kr", "2026.11.11"]) {
  const once = text.collapseRepeats(value);
  assert.equal(text.collapseRepeats(once), once, `한 번 접은 값이 또 접히면 안 된다: ${value}`);
}

// ── 공개 스냅샷 전체 — 화면에 나가는 문장에서 이메일·금액이 사라지지 않는다 ──
/** 화면에 나가는 칸만 본다(이름·주소·기간은 cleanProgramText 가 건드리지 않는다) */
const FIELDS = ["summary", "target", "limit_text", "rate_text", "attachment_summary"];
const AMOUNT = /\d{1,3}(?:,\d{3})+원/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

let checked = 0;
for (const row of snapshot) {
  for (const field of FIELDS) {
    const raw = typeof row[field] === "string" ? row[field] : "";
    if (!raw) continue;
    const cleaned = text.cleanNoticeText(raw);
    checked += 1;
    for (const email of raw.match(EMAIL) ?? []) {
      assert.ok(cleaned.includes(email), `이메일이 잘렸다(${row.source_id}.${field}): ${email} → ${cleaned.match(EMAIL)?.[0] ?? "없음"}`);
    }
    for (const amount of raw.match(AMOUNT) ?? []) {
      assert.ok(cleaned.includes(amount), `금액이 잘렸다(${row.source_id}.${field}): ${amount}`);
    }
  }
  for (const field of ["documents", "exclusions", "pitfalls"]) {
    for (const item of row[field] ?? []) {
      if (typeof item !== "string" || !item) continue;
      const cleaned = text.collapseRepeats(item);
      checked += 1;
      for (const email of item.match(EMAIL) ?? []) {
        assert.ok(cleaned.includes(email), `이메일이 잘렸다(${row.source_id}.${field}): ${email}`);
      }
      for (const amount of item.match(AMOUNT) ?? []) {
        assert.ok(cleaned.includes(amount), `금액이 잘렸다(${row.source_id}.${field}): ${amount}`);
      }
    }
  }
}
assert.ok(checked > 300, `스냅샷 칸을 실제로 확인했는지(확인 ${checked}칸)`);

// ── 라이브에서 잘못 나갔던 문장 — 원래 주소가 남는다 ──────────────────────
assert.equal(
  text.cleanNoticeText("신청은 이메일(jwjwjw@kead.or.kr)로만 받아요"),
  "신청은 이메일(jwjwjw@kead.or.kr)로만 받아요",
  "128033 함정 문구의 신청 이메일(2026-12-18 라이브에서 jw@ 로 잘려 나갔다)",
);

console.log(`OK 텍스트 정리(되풀이 접기) — 스냅샷 ${checked}칸 검사`);

// ── '공식 정부 사이트 아님' 고지 — 광고 지면에는 본문 위에 보인다 (2026-12-18) ──────────────
const adPolicy = load("ad-policy");
for (const pathname of ["/", "/programs", "/programs/bizinfo%3APBLN_000000000128033", "/open", "/funds"]) {
  assert.equal(adPolicy.showsNotOfficialNotice(pathname), true, `고지가 보여야 하는 화면: ${pathname}`);
}
for (const pathname of ["/about", "/terms", "/privacy", "/me", "/auth/login", "/community", "/admin"]) {
  assert.equal(adPolicy.showsNotOfficialNotice(pathname), false, `고지를 두지 않는 화면(광고 없음): ${pathname}`);
}
// 레이아웃이 실제로 그리는지 — 컴포넌트를 잠그지 않고 쓰는지만 본다(없으면 빈 화면이 된다)
const layout = fs.readFileSync(path.join(__dirname, "..", "app", "layout.tsx"), "utf8");
assert.ok(/<NotOfficialNotice\s*\/>/.test(layout), "app/layout.tsx 가 NotOfficialNotice 를 그려야 한다");

// ── RSS '새 공개순' — 공개(해설 생성) 날짜를 먼저 보고, 없으면 원문 수정일 ──────────────────
const published = load("programs").publishedOn;
assert.equal(
  published({ updated_at: "2026-11-23", guide: { generated_at: "2026-12-18T00:10:00+00:00" } }),
  "2026-12-18",
  "오늘 공개한 글은 원문 수정일(11-23)이 아니라 공개일로 잡힌다",
);
assert.equal(published({ updated_at: "2026-12-09", guide: null }), "2026-12-09", "해설이 없으면 원문 수정일");
assert.equal(published({ updated_at: null, guide: null }), null);

// ── 소상공인 무관 공고 목록 — 수집(python)과 화면(ts)이 같은 낱말을 쓴다 ──────────────────
//   (`reports/biz-2026-12-18-morning.md` ③ — '수산물·농가' 같은 넓은 낱말과 SMALL_BIZ_HINTS 가 상충하지 않는지)
const selection = fs.readFileSync(
  path.join(__dirname, "..", "..", "pipeline", "src", "biz_data", "selection.py"),
  "utf8",
);
const pyBlock = selection.match(/OUT_OF_SCOPE_KEYWORDS\s*=\s*\(([\s\S]*?)\n\)/);
assert.ok(pyBlock, "selection.py 의 OUT_OF_SCOPE_KEYWORDS 를 찾지 못했다");
const pyWords = [...pyBlock[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
const tsSource = fs.readFileSync(path.join(__dirname, "..", "lib", "program-filter.ts"), "utf8");
const tsBlock = tsSource.match(/const OUT_OF_SCOPE_WORDS\s*=\s*\[([\s\S]*?)\];/);
assert.ok(tsBlock, "program-filter.ts 의 OUT_OF_SCOPE_WORDS 를 찾지 못했다");
const tsWords = [...tsBlock[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
assert.deepEqual([...tsWords].sort(), [...pyWords].sort(), "두 목록이 어긋나면 수집한 글이 화면에서 사라진다");

// 넓은 낱말은 소상공인 낱말이 함께 있을 때만 남긴다 — '수산대전'(유통·소상공인 행사)은 보인다
assert.equal(filter.isOffTopic({ name: "2027년 대한민국 수산대전 참여 유통업체 모집", hashtags: [] }), false);
assert.equal(filter.isOffTopic({ name: "[부산] 서구 2027년 수산자원보호 직불제 사업", hashtags: [] }), true);
assert.equal(
  filter.isOffTopic({ name: "수산물 판매 소상공인 지원사업", hashtags: [] }),
  false,
  "소상공인 낱말이 있으면 넓은 낱말보다 우선한다",
);

console.log("OK 고지·RSS 정렬·무관 공고 목록(수집↔화면 같은 낱말)");
