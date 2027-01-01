// 비즈모아 2027-01-01 점검에서 고친 것 (node tests/ux-2027-01-01.test.cjs)
//   · 128599: 끝 날짜 없이 apply_note 에 자금별 접수 일정이 있으면 `2027-01-04 ~ 상시 접수` 대신 그 일정을 보여 준다.
//   · 128625: 통합 공고가 사업별 일정 안내(apply_note)를 기간 문구로 쓰고, 선착순(firstcome)으로 읽히지 않게 한다.
//   · 카드·API·FAQ 가 같은 apply_note 문구를 쓴다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const filter = load("program-filter");
const faq = load("faq");
const list = load("program-list");
const cardLib = load("card-item");
const read = (rel) => fs.readFileSync(path.join(__dirname, "..", rel), "utf8");

// ── 1) 128599 — 자금별 접수일이 있는 시작일-only 공고 ─────────────────────────
const NOTE_128599 = "대리대출 1/4 · 직접대출 1/11 · 성장촉진자금 1/26 접수 개시";
const p599 = {
  id: "bizinfo:PBLN_000000000128599",
  name: "2027년 중소벤처기업부 소상공인 정책자금 융자사업 공고",
  summary: "",
  region: "전국",
  category: "금융",
  provider: "중소벤처기업부",
  agency: "소상공인시장진흥공단",
  hashtags: [],
  apply_start: "2027-01-04",
  apply_end: null,
  status: "upcoming",
  deadline_time: null,
  apply_note: NOTE_128599,
};
const period599 = filter.periodText(p599, filter.statusOf(p599, "2027-01-01"));
assert.equal(period599, `2027-01-04 ~ (${NOTE_128599})`, "끝 날짜가 없어도 자금별 일정을 괄호로 보여 준다");
assert.ok(!period599.includes("상시 접수"), "`~ 상시 접수` 를 쓰지 않는다");
assert.equal(filter.deadlineText(p599, "upcoming", null), period599, "상세 '신청 마감' 칸도 같은 문구");
// 전체 공고(Program) 모양 — guide.apply_note 만 있어도 같은 문구
assert.equal(
  filter.periodText({ ...p599, apply_note: undefined, guide: { apply_note: NOTE_128599 } }, "upcoming"),
  period599,
  "상세·RSS·다운로드 페이지는 guide.apply_note 를 본다",
);
// FAQ 말투
assert.equal(
  faq.koreanPeriod(period599),
  "2027년 1월 4일부터 접수해요. 대리대출 1월 4일 · 직접대출 1월 11일 · 성장촉진자금 1월 26일 일정이에요",
);
const faqItems = faq.programFaq({
  targets: ["소상공인"],
  amountText: "운전 5억원 이내(시설 포함 10억원 이내)",
  periodText: period599,
  documents: ["신청서"],
});
const periodQa = faqItems.find((item) => item.q.includes("언제까지"));
assert.ok(periodQa, "기간 문답이 있다");
assert.match(periodQa.a, /2027년 1월 4일부터 접수해요/, "FAQ 가 자금별 일정을 우리 말로 읽는다");
assert.ok(!periodQa.a.includes("상시 접수"), "FAQ 에도 `상시 접수` 가 나가지 않는다");
console.log("ux-2027-01-01: 128599 기간 문구 ok");

// ── 2) 128625 — 통합 공고는 사업별 상이 안내를 쓰고 선착순으로 읽히지 않는다 ──
const NOTE_625 = "사업별 상이 — 개별 공고를 확인하세요";
const p625 = {
  id: "bizinfo:PBLN_000000000128625",
  name: "2027년 지역특화 프로젝트 레전드 50+ 지원사업 통합 공고",
  summary: "지역특화 프로젝트 레전드 50+ 지원사업을 공고합니다.",
  region: "전국",
  category: "경영",
  provider: "중소벤처기업부",
  agency: "중소벤처기업진흥공단",
  hashtags: [],
  apply_start: null,
  apply_end: null,
  status: "unknown",
  apply_note: NOTE_625,
};
assert.equal(filter.statusOf(p625, "2027-01-01"), "unknown", "사업별 일정이 갈리는 통합 공고는 선착순이 아니다");
assert.equal(filter.periodText(p625, "unknown"), NOTE_625, "카드 기간 문구에 공고문 안내가 그대로 보인다");
assert.ok(!filter.periodText(p625, "unknown").includes("선착순"));
assert.equal(faq.koreanPeriod(NOTE_625), NOTE_625, "FAQ 에서도 안내 문구를 그대로 쓴다");
// 상태를 안 넘기는 화면(추천 카드·RSS)도 같다
assert.equal(filter.periodText(p625), NOTE_625);
// 선착순 공고는 예전 그대로
assert.equal(filter.periodText({ apply_start: null, apply_end: null, status: "firstcome" }, "firstcome"), "예산 소진 시까지(선착순)");
console.log("ux-2027-01-01: 128625 통합 공고 문구 ok");

// ── 3) 상태 문구뿐인 apply_note 는 기간 문구를 바꾸지 않는다 ────────────────
assert.equal(
  filter.periodText({ apply_start: "2026-10-21", apply_end: null, status: "always", apply_note: "예산 소진 시까지" }),
  "2026-10-21 ~ 상시 접수",
  "`예산 소진 시까지` 메모만으로 기존 `~ 상시 접수` 문구를 덮지 않는다",
);
assert.equal(
  filter.periodText({ apply_start: "2027-01-04", apply_end: null, status: "upcoming", apply_note: "상시 접수" }),
  "2027-01-04 ~ 상시 접수",
);
assert.equal(
  filter.periodText({ apply_start: null, apply_end: null, status: "unknown", apply_note: "17:00 마감" }),
  "기간 확인",
  "시작일·끝일·일정 안내가 없는 공고의 기간 확인은 그대로 둔다",
);
console.log("ux-2027-01-01: 기존 기간 문구 회귀 없음");

// ── 4) 카드·API·FAQ 가 apply_note 를 나른다 ────────────────────────────────
const card599 = list.CARD_ITEMS.find((item) => item.id.endsWith("128599"));
assert.ok(card599, "스냅샷에 128599 가 있다");
assert.equal(card599.apply_note, NOTE_128599, "목록 카드가 guide.apply_note 를 들고 온다");
assert.equal(filter.periodText(card599, filter.statusOf(card599, "2027-01-01")), period599);
const apiRow = list.apiItems(0, list.CARD_ITEMS.length + 10, true, "2027-01-01").find((row) => row.id.endsWith("128599"));
assert.equal(apiRow.applyNote, NOTE_128599, "목록 API 응답에 applyNote 가 있다");
assert.equal(cardLib.cardFromApiItem(apiRow).apply_note, NOTE_128599, "API 응답 카드에도 apply_note 가 붙는다");
console.log("ux-2027-01-01: apply_note 카드·API ok");

// ── 5) 상세 '신청 마감' 칸·llms.txt 도 apply_note 를 본다 ────────────────────
const deadline = read("components/Deadline.tsx");
assert.match(deadline, /applyNote\?: string \| null;/, "DeadlineFact 가 applyNote 를 받는다");
assert.match(deadline, /apply_note: applyNote/, "기간 문구 함수로 apply_note 를 넘긴다");
const detail = read("app/programs/[id]/page.tsx");
assert.match(detail, /<DeadlineFact[\s\S]{0,240}applyNote=\{guide\?\.apply_note \?\? null\}/, "상세가 guide.apply_note 를 넘긴다");
const llms = read("app/llms.txt/route.ts");
assert.match(llms, /program\.apply_note\s*\?\s*periodText\(program, state\)/, "llms.txt 상단 목록도 apply_note 기간 문구를 쓴다");

console.log("ux-2027-01-01.test 통과");
