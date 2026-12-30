// 2026-12-15 통합 점검 → 비즈모아 개선 PR
//
// 지키려는 것
//  1) `/api/programs` 를 파라미터 없이 불러도 기본 20건이 나간다 — `?limit=0` 도 기본값(회귀 방지).
//     (2026-12-14 #52 로 `Number("") === 0` 이 하한 1로 깎여 206건 중 1건만 나갔다)
//  2) 마감임박(`soon`) 카드의 '신청 기간'에 시작일이 남는다 — `2026-12-08 ~ 2026-12-18 (D-3)`.
//  3) 목록 카드 소개문은 요약(또는 한 줄 해설)을 쓰고, 인사말 상투구·줄바꿈 없이 문장 경계에서 끝난다.
//  4) 자주 묻는 질문의 금액 문답에 **금액과 마감일 숫자**가 함께 들어간다(AI 답변 인용용).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ── 1) 목록 API 숫자 파라미터 ────────────────────────────────────
const { paramInt, DEFAULT_LIST_LIMIT } = load("api-params");

assert.equal(DEFAULT_LIST_LIMIT, 20);
assert.equal(paramInt(null, 20, 1, 100), 20, "값이 없으면 기본값 — 1건이 아니라 20건");
assert.equal(paramInt(undefined, 20, 1, 100), 20);
assert.equal(paramInt("", 20, 1, 100), 20, "빈 문자열은 '없음'이다");
assert.equal(paramInt("   ", 20, 1, 100), 20);
assert.equal(paramInt("0", 20, 1, 100), 20, "?limit=0 도 기본값(0건을 내려 주지 않는다)");
assert.equal(paramInt("-5", 20, 1, 100), 20);
assert.equal(paramInt("abc", 20, 1, 100), 20);
assert.equal(paramInt("5", 20, 1, 100), 5);
assert.equal(paramInt("5.9", 20, 1, 100), 5, "소수는 버린다");
assert.equal(paramInt("500", 20, 1, 100), 100, "상한 100");
assert.equal(paramInt(null, 0, 0, 2000), 0, "offset 기본값 0");
assert.equal(paramInt("50", 0, 0, 2000), 50);
assert.equal(paramInt("99999", 0, 0, 2000), 2000, "offset 상한 2,000");

const route = read("app/api/programs/route.ts");
assert.match(route, /paramInt\(p\.get\("limit"\)(?: \?\? p\.get\("pageSize"\))?, DEFAULT_LIST_LIMIT/, "목록 API 가 기본값 20 으로 읽는다");
assert.match(route, /paramInt\(p\.get\("offset"\)/, "offset 도 같은 규칙");
assert.doesNotMatch(route, /Number\(value \?\? ""\)/, "예전 clampNumber(빈 값을 0 으로 읽던 곳)가 남아 있지 않다");

// ── 2) 마감임박 카드의 신청 기간 ─────────────────────────────────
const filter = load("program-filter");

const soonRange = filter.deadlineText(
  { apply_start: "2026-12-08", apply_end: "2026-12-18" },
  "soon",
  3,
);
assert.equal(soonRange, "2026-12-08 ~ 2026-12-18 (D-3)", "시작일이 사라지지 않는다");

const soonNoStart = filter.deadlineText({ apply_start: null, apply_end: "2026-12-18" }, "soon", 3);
assert.equal(soonNoStart, "2026-12-18 (D-3)", "시작일이 없으면 마감일만");

const todayLast = filter.deadlineText({ apply_start: "2026-12-01", apply_end: "2026-12-15" }, "soon", 0);
assert.equal(todayLast, "2026-12-01 ~ 2026-12-15 (오늘 마감)", "오늘이 마감이어도 표기는 그대로");

const opened = filter.deadlineText({ apply_start: "2026-12-08", apply_end: "2026-12-30" }, "open", 15);
assert.equal(opened, "2026-12-08 ~ 2026-12-30", "여유 있는 공고는 기간 전체");
assert.equal(filter.deadlineText({ apply_start: "2026-12-08", apply_end: "2026-12-18" }, "closed", -3), "마감");

// ── 3) 목록 카드 소개문 ──────────────────────────────────────────
const { listBlurb, BLURB_MAX } = load("blurb");

// 라이브 128289 — 한 줄 해설이 있으면 그것을 쓴다(원문 요약의 상투구 대신)
const gwangjin = listBlurb({
  name: "2026년도 서울특별시 광진구 식품진흥기금 융자지원 계획 공고",
  summary: "2026년도 서울특별시 광진구 식품진흥기금 융자지원 계획을 공고합니다.\n광진구에서 1년이상 식품관련 영업을 운영 중인 자",
  headline: "광진구 식품진흥기금 — 시설개선 1억~2억원, 연 2% 융자",
});
assert.equal(gwangjin, "광진구 식품진흥기금 — 시설개선 1억~2억원, 연 2% 융자");

// 라이브 128354 — 원문 요약 첫 문단이 인사말 상투구다. 그 문장은 빼고 다음 줄부터 쓴다.
const anchor = listBlurb({
  name: "2027년 앵커사업 기술사업화 바우처 지원 공고",
  summary:
    "「지역성장인재양성체계(앵커)사업」의 일환으로 기술사업화 바우처(BIZ-UP)지원사업을 다음과 같이 공고하오니, 관심 있는 기업의 많은 참여 바랍니다.\n"
    + "강원대학교 앵커사업단의 특성화 산업 분야 연계 지자체에 소재하는 기업\n"
    + "Track① 기업진단·성장전략, Track② 사업화·투자유치, Track③ R&D 기획 지원",
});
assert.doesNotMatch(anchor, /바랍니다|공고하오니/, "인사말 상투구는 카드에 쓰지 않는다");
assert.match(anchor, /^강원대학교/, "첫 내용 문장부터 쓴다");
assert.doesNotMatch(anchor, /\n/, "줄바꿈은 한 칸으로 뭉친다");
assert.ok(anchor.length <= BLURB_MAX, "카드 두 줄 길이 안");

// 공고문에서 뽑은 요약(attachment_summary)의 항목 기호·번호를 떼고 쓴다
const jeonnam = listBlurb({
  name: "[전남] 2026년 중소기업 경영안정자금 지원 공고",
  summary: "원문 요약",
  attachmentSummary:
    "· 전남 사업장을 둔 중소기업에 경영안정자금 3억원(우대 6억원)을 융자로 지원해요.\n"
    + "· 은행 대출이자 가운데 1.1~2.5%p를 도가 대신 내주고, 연속 이용 제한도 없앴어요.",
});
assert.match(jeonnam, /^전남 사업장을 둔 중소기업/, "머리 기호 없이 시작한다");
assert.doesNotMatch(jeonnam, /^\s*[·•]/, "머리 기호가 남지 않는다");
assert.ok(jeonnam.length <= BLURB_MAX);

// 다른 칸 값(대상·기간만 적은 줄)은 문장 뒤에 붙이지 않는다
const chungnam = listBlurb({
  name: "2026년 문화산수 충청유람 관광 상품 운영 인센티브 지원계획 공고",
  summary:
    "충청남도 유교문화 관광 자원 활성화를 위한 관광 상품 운영 인센티브 지원계획을 공고합니다.\n"
    + "관광진흥법 제4조 및 동법 시행령 제2조의 규정에 따른 여행업 등록업체\n"
    + "관광객 유치 인센티브 지원",
});
assert.match(chungnam, /공고합니다\.$/, "문장으로 끝나는 줄까지만 쓴다");
assert.doesNotMatch(chungnam, /여행업 등록업체/, "대상 칸은 소개문에 붙이지 않는다");

// 값이 없으면 빈 문자열 — 카드가 요약 줄을 그리지 않는다
assert.equal(listBlurb({}), "");
assert.equal(listBlurb({ summary: "" }), "");
// 긴 문장은 문장 경계에서 자르고 말줄임표를 붙인다
const long = listBlurb({
  summary:
    "평창군이 관내 소상공인의 세무사·회계사 이용 수수료를 실비로 최대 10만원까지 지원하는 사업입니다. "
    + "세무 상담은 1인당 연 2회까지 받을 수 있고, 회계 상담은 별도로 신청해야 합니다.",
});
assert.ok(long.length <= BLURB_MAX + 1, "상한을 넘지 않는다");
assert.match(long, /(?:\.|…)$/, "문장 끝이나 말줄임표로 끝난다");

// 카드 두 곳(목록·허브)이 같은 값을 그린다
const browser = read("components/ProgramsBrowser.tsx");
const openHub = read("components/OpenHub.tsx");
assert.match(browser, /program\.blurb \|\| program\.summary/);
assert.match(openHub, /program\.blurb \|\| program\.summary/);
// 2026-12-16: 목록 화면의 소개문은 lib/program-list.ts 가 만든다(카드 목록을 시작할 때 한 번만)
assert.match(read("lib/program-list.ts"), /blurb: listBlurb\(/, "목록 화면이 소개문을 만든다");
assert.match(read("app/open/page.tsx"), /blurb: listBlurb\(|const blurb = listBlurb\(/, "허브 화면도 같은 함수");

// ── 4) FAQ — 금액과 마감일이 한 문답에 ───────────────────────────
const faq = load("faq");
const amountAndPeriod = faq.programFaq({
  targets: ["서초구에 주사무소를 둔 중소기업"],
  amountText: "업체당 5천만원 이내",
  periodText: "2026-12-08 ~ 2026-12-18",
  applyMethod: "서초구청 기업지원과로 신청서 제출",
});
const money = amountAndPeriod.find((item) => /얼마/.test(item.q));
assert.ok(money, "금액을 묻는 문답이 있다");
assert.match(money.q, /언제까지/, "질문에 기간도 함께");
assert.match(money.a, /5천만원/, "답에 금액 숫자가 들어간다");
assert.match(money.a, /2026년 12월 8일부터 12월 18일까지/, "답에 마감일 숫자가 들어간다");

// 금액만 있으면 금액만 묻는다
const onlyAmount = faq.programFaq({ amountText: "최대 3,000만원" });
assert.equal(onlyAmount[0].q, "지원 금액은 얼마인가요?");
assert.match(onlyAmount[0].a, /3,000만원/);

// 기간만 있으면 기간만 — '기간 확인'은 묻지 않는다
const onlyPeriod = faq.programFaq({ periodText: "2026-12-18" });
assert.equal(onlyPeriod[0].q, "신청 기간은 언제까지인가요?");
assert.match(onlyPeriod[0].a, /12월 18일까지/);
assert.deepEqual(faq.programFaq({ periodText: "기간 확인" }), []);

// FAQPage 구조화 데이터에도 같은 답이 실린다
const ld = faq.faqJsonLd(amountAndPeriod);
assert.ok(ld);
const answers = ld.mainEntity.map((entry) => entry.acceptedAnswer.text).join(" ");
assert.match(answers, /5천만원/);
assert.match(answers, /12월 18일까지/);
