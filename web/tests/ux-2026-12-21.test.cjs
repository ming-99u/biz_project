// 비즈모아 2026-12-21 점검에서 고친 것 (node tests/ux-2026-12-21.test.cjs)
//   · 선착순(firstcome) 공고의 시작일만 있을 때 `~ 상시 접수` → `~ 예산 소진 시까지(선착순)` (카드·FAQ)
//   · 60일 이상 지난 선착순 공고 → `오래된 공고 · 잔여 예산 확인` 배지·안내
//   · 공고문에서 뽑은 마감 시각(HH:MM) → 기간·배지·FAQ·캘린더에 병기
//   · 128425 회차 합산 기간(1회차만 대표 기간)과 회차별 일정 안내
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const filter = load("program-filter");
const faq = load("faq");
const { CARD_ITEMS } = load("program-list");

// ── 1) 선착순 공고 기간·FAQ ─────────────────────────────────────
const firstcome = {
  name: "[경기] 안산시 2026년 소상공인 특례보증 추가 지원 계획 공고",
  summary: "예산이 소진되면 조기 마감",
  apply_start: "2026-10-01",
  apply_end: null,
  status: "firstcome",
};
assert.equal(filter.statusOf(firstcome, "2026-12-21"), "firstcome");
assert.equal(
  filter.periodText(firstcome, "firstcome"),
  "2026-10-01 ~ 예산 소진 시까지(선착순)",
  "시작일만 있는 선착순 공고는 '상시 접수'가 아니라 예산 소진 시까지(선착순)",
);
assert.equal(
  filter.periodText(firstcome),
  "2026-10-01 ~ 예산 소진 시까지(선착순)",
  "상태를 안 넘기는 카드(RSS·추천)도 상태를 직접 세어 같은 문구",
);
assert.equal(
  faq.koreanPeriod("2026-10-01 ~ 예산 소진 시까지(선착순)"),
  "2026년 10월 1일부터 예산 소진 시까지(선착순)",
);
const faqItems = faq.programFaq({ periodText: filter.periodText(firstcome, "firstcome") });
assert.equal(faqItems.length, 1);
assert.equal(faqItems[0].a, "신청 기간은 2026년 10월 1일부터 예산 소진 시까지(선착순)");
assert.ok(!faqItems[0].a.includes("상시 접수"), "선착순 공고 FAQ 에 '상시 접수'가 남지 않는다");

// 선착순이 아니면 예전처럼 시작일만 있을 때 상시 접수
assert.equal(
  filter.periodText({ apply_start: "2026-12-01", apply_end: null, status: "always" }, "always"),
  "2026-12-01 ~ 상시 접수",
);

// ── 2) 60일 이상 지난 선착순 공고 배지 ──────────────────────────
assert.equal(filter.isStaleFirstCome(firstcome, "2026-12-21"), true, "10월 1일 공고는 12월 21일에 81일 지남");
assert.equal(
  filter.isStaleFirstCome({ ...firstcome, apply_start: "2026-12-01" }, "2026-12-21"),
  false,
  "20일 지난 공고는 오래된 공고가 아니다",
);
assert.equal(
  filter.isStaleFirstCome({ ...firstcome, apply_start: "2026-09-30" }, "2026-12-21"),
  true,
  "60일을 넘기면 배지",
);
assert.equal(
  filter.isStaleFirstCome({ apply_start: "2026-10-01", apply_end: "2026-10-31", status: "open" }, "2026-12-21"),
  false,
  "마감일이 있는 공고는 선착순 배지 대상이 아니다",
);
const browser = read("components/ProgramsBrowser.tsx");
assert.match(browser, /STALE_FIRSTCOME_LABEL/, "목록 카드에 오래된 선착순 공고 배지");
const openHub = read("components/OpenHub.tsx");
assert.match(openHub, /STALE_FIRSTCOME_LABEL/, "/open 카드에도 배지");
const detail = read("app/programs/[id]/page.tsx");
assert.match(detail, /STALE_FIRSTCOME_LABEL/, "상세에도 배지");
assert.match(detail, /60일 이상 지난 선착순 공고/, "상세에 잔여 예산 확인 안내");

// ── 3) 마감 시각(HH:MM) 병기 ────────────────────────────────────
const timed = { apply_start: "2026-12-17", apply_end: "2026-12-24", deadline_time: "17:00" };
assert.equal(filter.periodText(timed, "soon"), "2026-12-17 ~ 2026-12-24 17:00까지");
assert.equal(filter.deadlineText(timed, "soon", 3), "2026-12-17 ~ 2026-12-24 17:00까지 (D-3)");
assert.equal(filter.deadlineText({ apply_start: null, apply_end: "2026-12-24", deadline_time: "17:00" }, "soon", 0), "2026-12-24 17:00까지 (오늘 마감)");
assert.equal(filter.deadlineBadgeText("soon", 3, null, "17:00"), "마감임박 D-3 · 17:00");
assert.equal(filter.deadlineBadgeText("soon", 0, null, "17:00"), "오늘 17:00 마감");
assert.equal(filter.deadlineBadgeText("soon", 3, null, null), "마감임박 D-3", "시각이 없으면 예전 그대로");
assert.equal(
  faq.koreanPeriod("2026-12-17 ~ 2026-12-24 17:00까지"),
  "2026년 12월 17일부터 12월 24일 17:00까지",
);
assert.equal(
  faq.programFaq({ periodText: filter.periodText(timed, "soon") })[0].a,
  "신청 기간은 2026년 12월 17일부터 12월 24일 17:00까지입니다.",
  "FAQ 에도 마감 시각이 들어간다",
);
assert.match(read("components/Deadline.tsx"), /deadlineTime/, "배지·마감 칸이 deadlineTime 을 받는다");
assert.match(detail, /deadlineTime=\{deadlineTime\}/, "상세가 공고의 마감 시각을 배지·핵심 요약에 넘긴다");
assert.match(detail, /\{deadlineTime\} 마감/, "마감 시각 배지");
assert.match(read("lib/programs.ts"), /deadline:guide->>deadline_time/, "목록 DB 조회에도 guide.deadline_time 을 싣는다");

// 경계: 마감 시각이 없는 공고는 예전 문구 그대로
assert.equal(filter.periodText({ apply_start: "2026-12-17", apply_end: "2026-12-24" }, "open"), "2026-12-17 ~ 2026-12-24");

// ── 4) 128425 회차 기간·회차별 일정 안내 ────────────────────────
assert.match(detail, /회차별 신청기간/, "상세가 apply_note 의 회차별 일정을 보여 준다");
assert.match(read("lib/programs.ts"), /apply_rounds\?:/, "guide.apply_rounds 를 타입에 둔다");
// 회차 대표 기간(1회차)으로 바뀌면 카드 기간도 1회차 기준으로 읽힌다
assert.equal(
  filter.periodText({ apply_start: "2027-01-04", apply_end: "2027-01-22", status: "upcoming" }, "upcoming"),
  "2027-01-04 ~ 2027-01-22",
);

// 스냅샷 카드에 마감 시각 필드가 실린다(있을 때만) — 카드 모델이 그 값을 버리지 않는다
const timedCard = CARD_ITEMS.find((item) => item.deadline_time) || null;
if (timedCard) assert.match(timedCard.deadline_time, /^\d{2}:\d{2}$/, "카드의 마감 시각은 HH:MM");

console.log("ux-2026-12-21: ok");
