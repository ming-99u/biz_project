// 비즈모아 2027-01-02 점검에서 고친 것 (node tests/ux-2027-01-02.test.cjs)
//   · status=always·날짜 없음 공고(11건)가 배지 `상시 접수` 인데 마감 칸은 `기간 확인` 으로 보이던 모순 → 배지와 같은 말.
//   · applyNote 중복 `17:00 마감 · 17:00 마감` 40건(활성 31) — 카드·목록 API·기간 문구에서 같은 조각을 하나만.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const filter = load("program-filter");
const list = load("program-list");
const cardLib = load("card-item");
const programs = load("programs");
const read = (rel) => fs.readFileSync(path.join(__dirname, "..", rel), "utf8");

// ── 1) always·날짜 없음 — 배지와 마감 칸이 같은 `상시 접수` ─────────────────────
const always = {
  id: "bizinfo:PBLN_000000000128638",
  name: "[경북] 2027년 산불피해기업 재해시설자금 이차보전 지원 계획 공고",
  summary: "",
  region: "경북",
  category: "금융",
  provider: "경상북도",
  agency: "",
  hashtags: [],
  apply_start: null,
  apply_end: null,
  status: "always",
  apply_note: "상시 접수",
};
assert.equal(filter.statusOf(always, "2027-01-02"), "always");
assert.equal(filter.deadlineBadgeText("always", null), "상시 접수", "배지는 상시 접수");
assert.equal(filter.periodText(always, "always"), "상시 접수", "마감 칸도 상시 접수 — 기간 확인이 아니다");
assert.ok(!filter.periodText(always, "always").includes("기간 확인"));
assert.equal(filter.deadlineText(always, "always", null), "상시 접수");
assert.equal(filter.periodText(always), "상시 접수", "상태를 안 넘기는 화면도 같다");
assert.equal(
  filter.periodText({ apply_start: null, apply_end: null, status: "always", apply_note: null }, "always"),
  "상시 접수",
  "apply_note 가 없어도 상시 접수",
);
console.log("ux-2027-01-02: always 상시 접수 ok");

// 스냅샷의 실제 always·날짜 없음 공고 — 2027-01-02 라이브에서 모순이 보이던 5건 + 나머지
const alwaysCards = list.CARD_ITEMS.filter((item) => item.status === "always" && !item.apply_start && !item.apply_end);
for (const suffix of ["128638", "128634", "128620", "124273", "123669"]) {
  const card = alwaysCards.find((item) => item.id.endsWith(suffix));
  assert.ok(card, `스냅샷에 ${suffix} always 공고가 있다`);
  assert.equal(filter.periodText(card, filter.statusOf(card, "2027-01-02")), "상시 접수", `${suffix} 기간 문구가 상시 접수`);
}
assert.ok(alwaysCards.length >= 5, "스냅샷에 always·날짜 없음 공고가 남아 있다");
for (const card of alwaysCards) {
  assert.equal(filter.deadlineText(card, "always", null), "상시 접수", `${card.id} 마감 칸`);
}
const apiAlways = list.apiItems(0, list.CARD_ITEMS.length + 10, true, "2027-01-02").find((row) => row.id.endsWith("128638"));
assert.equal(apiAlways.status, "always");
console.log(`ux-2027-01-02: 스냅샷 always ${alwaysCards.length}건 ok`);

// 회귀 — 기간 확인은 그대로, 선착순·사업별 안내도 그대로
assert.equal(filter.periodText({ apply_start: null, apply_end: null, status: "unknown" }, "unknown"), "기간 확인");
assert.equal(
  filter.periodText({ apply_start: null, apply_end: null, status: "firstcome" }, "firstcome"),
  "예산 소진 시까지(선착순)",
);
assert.equal(
  filter.periodText({ apply_start: null, apply_end: null, status: "unknown", apply_note: "사업별 상이 — 개별 공고를 확인하세요" }),
  "사업별 상이 — 개별 공고를 확인하세요",
);
console.log("ux-2027-01-02: 기간 문구 회귀 없음");

// ── 2) applyNote 중복 제거 ────────────────────────────────────────────────
assert.equal(filter.cleanApplyNote("17:00 마감 · 17:00 마감"), "17:00 마감");
assert.equal(filter.cleanApplyNote("18:00 마감 · 18:00 마감 · 18:00마감"), "18:00 마감");
assert.equal(filter.cleanApplyNote(" 17:00 마감 "), "17:00 마감");
assert.equal(filter.cleanApplyNote(""), "");
assert.equal(filter.cleanApplyNote(null), "");
assert.equal(
  filter.cleanApplyNote("대리대출 1/4 · 직접대출 1/11 · 성장촉진자금 1/26 접수 개시"),
  "대리대출 1/4 · 직접대출 1/11 · 성장촉진자금 1/26 접수 개시",
  "다른 조각은 그대로 둔다",
);
// 같은 `17:00 마감` 이 둘이면 중복이 걷힌 뒤라 시간 메모로 읽혀 기간 칸에 나가지 않는다
assert.equal(
  filter.periodText({ apply_start: null, apply_end: null, status: "unknown", apply_note: "17:00 마감 · 17:00 마감" }),
  "기간 확인",
);
// 상세·FAQ 쪽 — guide.apply_note 도 같은 정리를 거친다
const cleanedGuide = programs.guideOf({
  id: "bizinfo:PBLN_000000000128539",
  source: "bizinfo",
  source_id: "PBLN_000000000128539",
  name: "공고",
  url: "",
  category: "금융",
  region: "서울",
  provider: "",
  agency: "",
  contact: "",
  target: "",
  summary: "",
  apply_method: "",
  apply_start: "2026-12-21",
  apply_end: "2027-01-03",
  status: "soon",
  views: 0,
  hashtags: [],
  attachments: [],
  updated_at: null,
  extra: {},
  content_hash: "",
  attachment_hash: "",
  limit_text: "",
  rate_text: "",
  attachment_summary: "",
  exclusions: [],
  documents: [],
  pitfalls: [],
  guide: { headline: "요약", apply_note: "17:00 마감 · 17:00 마감" },
});
assert.equal(cleanedGuide.apply_note, "17:00 마감", "guideOf 가 guide.apply_note 의 중복을 걷어 낸다");

// 스냅샷 — 중복 40건이 카드·API 에서 하나로
const dupCards = list.CARD_ITEMS.filter((item) => {
  const note = item.apply_note || "";
  const parts = note.split("·").map((part) => part.trim().replace(/\s+/g, "")).filter(Boolean);
  return new Set(parts).size < parts.length;
});
assert.equal(dupCards.length, 0, "카드 apply_note 에 중복 조각이 남지 않는다");
const card539 = list.CARD_ITEMS.find((item) => item.id.endsWith("128539"));
assert.ok(card539, "스냅샷에 128539 가 있다");
assert.equal(card539.apply_note, "17:00 마감", "128539 카드 apply_note");
const apiRow539 = list.apiItems(0, list.CARD_ITEMS.length + 10, true, "2027-01-02").find((row) => row.id.endsWith("128539"));
assert.equal(apiRow539.applyNote, "17:00 마감", "목록 API applyNote 에 중복이 없다");
assert.equal(cardLib.cardFromApiItem(apiRow539).apply_note, "17:00 마감");
console.log("ux-2027-01-02: applyNote 중복 제거 ok");

// ── 3) 코드 연결 확인 ────────────────────────────────────────────────────
const filterSrc = read("lib/program-filter.ts");
assert.match(filterSrc, /if \(state === "always"\) return STATUS_LABEL\.always;/, "periodBase 에 always 분기");
assert.match(read("lib/program-list.ts"), /cleanApplyNote\(guide\?\.apply_note\)/, "카드가 apply_note 를 정리한다");
assert.match(read("lib/programs.ts"), /cleanApplyNote\(guide\.apply_note\)/, "guideOf 가 apply_note 를 정리한다");
console.log("ux-2027-01-02.test 통과");
