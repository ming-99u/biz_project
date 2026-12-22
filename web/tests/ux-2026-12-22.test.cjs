// 비즈모아 2026-12-22 점검에서 고친 것 (node tests/ux-2026-12-22.test.cjs)
//   · 128389 선착순 + 시작일 미래(upcoming) — 기간 문구가 `~ 상시 접수` 대신 `~ 예산 소진 시까지(선착순)`
//   · 128431 수정 공고 확인일 — guide.refined_at 을 스냅샷에 남기고 updatedOn 후보에 추가
//   · /api/programs 검색 — total·hasMore·pageSize 와 limit 별칭, llms.txt 안내
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const filter = load("program-filter");
const faq = load("faq");
const programs = load("programs");
const { CARD_ITEMS } = load("program-list");

// ── 1) 선착순 + 시작일이 미래인 공고 (128389) ─────────────────────────
const notice128389 = {
  name: "2027년 한국식품산업클러스터진흥원 대체포장재 시험ㆍ실증검증 지원사업 공고",
  summary: "지원금 소진 시까지 접수합니다.",
  apply_start: "2027-01-04",
  apply_end: null,
  status: "firstcome",
};
assert.equal(filter.statusOf(notice128389, "2026-12-22"), "upcoming", "배지 상태는 그대로 접수 예정");
assert.equal(
  filter.periodText(notice128389, "upcoming"),
  "2027-01-04 ~ 예산 소진 시까지(선착순)",
  "시작일이 미래인 선착순 공고는 '상시 접수'가 아니라 예산 소진 시까지(선착순)",
);
assert.equal(
  filter.periodText(notice128389),
  "2027-01-04 ~ 예산 소진 시까지(선착순)",
  "상태를 안 넘기는 화면(카드·RSS·llms)도 저장 상태를 보고 같은 문구",
);
assert.equal(filter.deadlineBadgeText("upcoming", null, 13), "접수 예정 D-13", "배지는 접수 예정 그대로");
assert.equal(
  faq.koreanPeriod("2027-01-04 ~ 예산 소진 시까지(선착순)"),
  "2027년 1월 4일부터 예산 소진 시까지(선착순)",
);
const faqItems = faq.programFaq({ periodText: filter.periodText(notice128389, "upcoming") });
assert.equal(faqItems[0].a, "신청 기간은 2027년 1월 4일부터 예산 소진 시까지(선착순)");
assert.ok(!faqItems[0].a.includes("상시 접수"), "FAQ 에 '상시 접수'가 남지 않는다");

// 저장 상태가 firstcome 이 아니어도 본문에 선착순·소진 문구가 있으면 같은 문구
assert.equal(
  filter.periodText(
    { name: "공고", summary: "예산이 소진되면 조기 마감", apply_start: "2027-01-04", apply_end: null, status: "open" },
    "upcoming",
  ),
  "2027-01-04 ~ 예산 소진 시까지(선착순)",
);

// 선착순이 아닌 upcoming 공고는 예전 문구 그대로
assert.equal(
  filter.periodText({ apply_start: "2027-01-04", apply_end: null, status: "unknown" }, "upcoming"),
  "2027-01-04 ~ 상시 접수",
);

// 스냅샷 카드에 128389 가 있으면 그 카드도 같은 문구로 읽힌다
const card128389 = CARD_ITEMS.find((item) => item.id.endsWith("128389"));
if (card128389) {
  assert.equal(
    filter.periodText(card128389, filter.statusOf(card128389, "2026-12-22")),
    "2027-01-04 ~ 예산 소진 시까지(선착순)",
    "128389 카드 기간 문구",
  );
}

// ── 2) 수정 공고 확인일 — guide.refined_at 을 updatedOn 이 본다 ────────
assert.equal(
  programs.updatedOn(
    { updated_at: "2026-12-16T00:00:00+00:00" },
    { generated_at: "2026-12-19T00:00:00+00:00", refined_at: "2026-12-22T08:28:00+09:00" },
  ),
  "2026-12-22",
  "AI 가 해설을 다시 쓴 날이 최종 확인일이 된다",
);
assert.equal(
  programs.publishedOn({
    updated_at: "2026-12-16T00:00:00+00:00",
    guide: { generated_at: "2026-12-19T00:00:00+00:00", refined_at: "2026-12-22T08:28:00+09:00" },
  }),
  "2026-12-19",
  "RSS 공개일은 기존대로 generated_at 우선",
);
const programsSrc = read("lib/programs.ts");
assert.match(programsSrc, /refined_at\?: string/);
assert.match(programsSrc, /doc_refined_at:guide->>refined_at/, "목록 DB 조회에도 guide.refined_at 을 싣는다");
assert.match(programsSrc, /kstDate\(guide\?\.refined_at\)/, "updatedOn 후보에 refined_at");

// ── 3) 검색 API — 잘린 목록만 주지 않는다 ─────────────────────────────
const route = read("app/api/programs/route.ts");
assert.match(route, /const all = filterPrograms\(CARD_ITEMS, \{ q \}\);/);
assert.match(route, /total: all\.length, hasMore: all\.length > picked\.length, pageSize/);
assert.match(route, /p\.get\("pageSize"\) \?\? p\.get\("limit"\)/, "limit 을 pageSize 별칭으로 받는다");
const llms = read("app/llms.txt/route.ts");
assert.match(llms, /total, hasMore, pageSize/, "llms.txt 검색 응답 안내");
assert.match(llms, /기본 8건/, "기본 8건·최대 20건 안내");
assert.match(llms, /검색 범위/, "검색 범위 안내");

console.log("ux-2026-12-22: ok");
