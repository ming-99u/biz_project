// 2026-12-14 통합 점검 → 비즈모아 개선 PR
//
// 지키려는 것
//  1) 이차보전·이자 지원율을 **대출금리**로 쓰지 않는다 — 상환 카드·계산기 프리필에서 빠진다(126643·126662).
//     정상 융자 공고(127399 '연 0.8% 고정')의 카드는 그대로 남는다.
//  2) '지원 대상'에 상담 분야 목록·연락처가 올라가지 않는다(127845). 같은 페이지가 두 가지 대상을 말하지 않는다(126643).
//  3) 상세에 FAQ 블록 + FAQPage 가 있고, 화면에 보이는 문답만 구조화한다(4개 사이트 공통 포맷).
//  4) 날짜는 한국 기준 — UTC ISO 를 그대로 자르지 않는다(최종 확인·사이트맵·RSS).
//  5) llms.txt 예시는 URL 인코딩되어 있고, robots.txt 가 읽기 전용 API 를 허용한다.
//  6) /api/programs?limit= 로 기계가 목록을 받아 갈 수 있다(상한·캐시 포함).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ── 1) 이차보전율 ≠ 대출금리 ──────────────────────────────────────
const preview = load("repay-preview");
const rules = load("calc-rules").DEFAULT_CALC_RULES.repay;

// 라이브 126643 부산 자금지원 — 본문은 "이차보전 4%(최초 1년), 이후 2%"
const busan = {
  name: "[부산] 2026년 10차 중소기업ㆍ소상공인 자금지원계획 변경 공고",
  category: "금융",
  summary: "부산 소재 소기업·소상공인에게 1%대 저리대출",
  rateText: "이차보전 4%(최초 1년), 이후 2%",
  limitText: "소상공인 3천만원",
};
assert.equal(preview.isSubsidyRateText(busan.rateText), true, "이차보전 문구는 지원 비율이다");
assert.equal(preview.rateFromText(busan.rateText), null, "지원율을 금리로 읽지 않는다");
assert.equal(preview.repayPreview(busan, rules, 4.12), null, "지원율 공고에는 월 상환액 카드를 만들지 않는다");
assert.equal(preview.subsidyRateText(busan), "이차보전 4%(최초 1년), 이후 2%", "안내 문구로는 그대로 쓴다");

// 라이브 126662 충주 — "연 3% 이자 지원"
const chungju = { name: "[충북] 충주시 2026년 2차 소상공인 이자비용 지원사업 공고", category: "금융", rateText: "연 3% 이자 지원" };
assert.equal(preview.rateFromText(chungju.rateText), null);
assert.equal(preview.repayPreview(chungju, rules, 4.12), null);

// 기존 정상 케이스 — 127399 서초구 융자는 상환 카드가 그대로다
const seocho = {
  name: "[서울] 서초구 2026년 하반기 중소기업육성기금 융자지원 공고",
  category: "금융",
  rateText: "연 0.8% 고정",
  limitText: "업체당 5천만원 이내",
};
const seochoPreview = preview.repayPreview(seocho, rules, 4.12);
assert.ok(seochoPreview, "대출금리가 있는 융자 공고는 카드를 만든다");
assert.equal(seochoPreview.rate, 0.8);
assert.match(preview.repayHref(seochoPreview), /rate=0\.8/, "계산기에는 실제 대출금리만 넘긴다");

// 금리 칸 라벨 — 지원 비율이면 '금리'라 부르지 않는다
const facts = load("fact-labels");
assert.equal(facts.rateFact("이차보전 연 4%").label, "지원 비율");
assert.equal(facts.rateFact("연 4% 고정").label, "금리");

// 화면은 카드 대신 안내를 그린다
const detail = read("app/programs/[id]/page.tsx");
assert.match(detail, /subsidyRateText/, "상세가 지원율을 따로 본다");
assert.match(detail, /<SubsidyRateNote text=\{subsidyText\}/, "지원율 공고에는 안내 블록");
assert.match(read("components/SubsidyRateNote.tsx"), /대출금리가 아니라/, "지원율이 금리가 아님을 적는다");

// ── 2) 지원 대상 오추출 ───────────────────────────────────────────
const target = load("target");
const consultation =
  "법률 부문 : 상가임대차 분쟁, 불공정 거래, 법률 계약서 검토 및 제반 법률 자문 등 소상공인 이메일 접수 (cabeceo@kfme.or.kr)";
assert.equal(target.isTargetText(consultation), false, "상담 분야 목록은 대상이 아니다");
assert.equal(target.isTargetText("부산시에 사업장을 둔 소기업·소상공인(세부 자금마다 조건이 달라요)"), true);
assert.equal(target.isTargetText("중소기업"), true);
assert.deepEqual(
  target.cleanTargets([consultation, "소상공인", "소상공인", ""]),
  ["소상공인"],
  "쓸 수 있는 값만, 중복 없이 남긴다"
);
assert.equal(
  target.firstUsableText(consultation, "부산 소재 소기업·소상공인에게 1%대 저리대출"),
  "부산 소재 소기업·소상공인에게 1%대 저리대출",
  "설명문도 연락처·목록이 섞인 값은 건너뛴다"
);
assert.match(detail, /const guideTargets = cleanTargets\(list\(guide\?\.targets\)\)/, "상세가 해설 대상을 걸러 쓴다");
assert.match(detail, /\{keyTarget \|\| "공고문 확인"\}/, "핵심 요약은 걸러 낸 대상을 쓴다");
assert.match(detail, /const longTarget =/, "아래 '지원 대상'은 긴 원문만 펼친다");
assert.ok(!/\{program\.target && squashed\(program\.target\)/.test(detail), "한 단어 원문 대상으로 자기모순을 만들지 않는다");
assert.match(detail, /firstUsableText\(guide\?\.attachment_summary/, "구조화 데이터 설명도 대상 목록을 피한다");

// ── 3) FAQ + FAQPage ─────────────────────────────────────────────
const faq = load("faq");
const full = faq.programFaq({
  targets: ["서초구에 주사무소를 둔 중소기업"],
  amountText: "업체당 5천만원 이내",
  rateText: "연 0.8% 고정",
  periodText: "12월 20일까지",
  applyMethod: "서초구청 기업지원과로 신청서 제출",
  documents: ["사업자등록증명원", "납세증명서"],
  exclusions: ["휴·폐업 중인 기업"],
  pitfalls: ["융자일로부터 1년 이내 사업 완료"],
  contact: "서초구청 기업지원과 02-000-0000",
});
assert.ok(full.length >= 4 && full.length <= faq.FAQ_MAX, "값이 있는 만큼만 묻고 최대 5개");
assert.equal(full[0].q, "지원 대상은 누구인가요?");
assert.match(full[0].a, /서초구에 주사무소를 둔 중소기업/);
// 2026-12-15: 금액과 마감일을 한 문답에 담는다 — 질문 문구가 바뀌어 여기서 함께 맞춘다
const moneyFaq = full.find((item) => /얼마/.test(item.q));
assert.ok(moneyFaq, "금액을 묻는 문답이 있다");
assert.match(moneyFaq.a, /5천만원/, "답에 금액이 들어간다");
assert.match(moneyFaq.a, /12월 20일/, "답에 마감일이 들어간다");
assert.ok(full.some((item) => item.a.includes("사업자등록증명원")), "서류는 공고문에 적힌 것만");

// 없는 내용은 만들지 않는다 — 값이 없으면 문답도 없다
assert.deepEqual(faq.programFaq({}), []);
assert.equal(faq.faqJsonLd([{ q: "하나?", a: "답" }]), null, "문답이 1개면 구조화 데이터도 없다");

// 해설에 AI 가 쓴 문답이 있으면 그것을 먼저 쓴다
const written = faq.programFaq({ guideFaq: [{ q: "원문 질문?", a: "원문 답." }, { q: "두번째?", a: "답." }] });
assert.equal(written.length, 2);
assert.equal(written[0].q, "원문 질문?");

const ld = faq.faqJsonLd(full);
assert.equal(ld["@type"], "FAQPage");
assert.equal(ld.mainEntity[0]["@type"], "Question");
assert.ok(ld.mainEntity[0].acceptedAnswer.text);

assert.match(read("lib/faq.ts"), /이 파일은 import 가 없다/, "테스트가 그대로 불러 쓸 수 있어야 한다");
assert.match(detail, /const faqItems = programFaq\(\{/, "상세가 FAQ 를 만든다");
assert.match(detail, /const faqLd = faqJsonLd\(faqItems\)/, "같은 문답으로 구조화 데이터");
assert.match(detail, /\.\.\.\(faqLd \? \[faqLd\] : \[\]\)/, "FAQPage 를 @graph 에 넣는다");
assert.match(detail, /id="faq"/, "화면에 FAQ 블록이 보인다");
assert.match(detail, /faqItems\.length >= FAQ_MIN/, "문답이 2개 미만이면 그리지 않는다");

// ── 4) 날짜는 한국 기준 ───────────────────────────────────────────
const programs = load("programs");
assert.equal(programs.kstDate("2026-12-13T16:00:00+00:00"), "2026-12-14", "KST 01시 갱신은 다음 날이다");
assert.equal(programs.kstDate("2026-12-13T23:30:00+00:00"), "2026-12-14");
assert.equal(programs.kstDate("2026-12-13"), "2026-12-13", "날짜만 있는 값은 그대로");
assert.equal(programs.kstDate(""), null);
assert.equal(programs.kstDate(null), null);
assert.equal(
  programs.updatedOn({ updated_at: "2026-11-12T16:31:54+00:00" }, { generated_at: "2026-12-13T22:08:12+00:00" }),
  "2026-12-14",
  "원문 수정일과 해설 생성일 중 최근 날짜를 한국 기준으로"
);
assert.ok(!/\(value \?\? ""\)\.slice\(0, 10\)/.test(read("lib/programs.ts")), "UTC 문자열을 그대로 자르지 않는다");
assert.match(read("app/rss.xml/route.ts"), /kstDate\(p\.updated_at\)/, "RSS 발행일도 같은 기준");
assert.match(detail, /원문 수정: \{kstDate\(program\.updated_at\)/, "확인 정보의 원문 수정일도 날짜로");

// ── 5) llms.txt · robots.txt ────────────────────────────────────
const llms = read("app/llms.txt/route.ts");
assert.ok(!/[?&]region=수도권/.test(llms), "한글을 그대로 실은 예시 URL 을 두지 않는다");
assert.ok(!/[?&]channel=대리대출/.test(llms), "채널도 인코딩한다");
assert.ok(!/[?&]q=청년/.test(llms), "검색어도 인코딩한다");
assert.match(llms, /encodeURIComponent\("수도권"\)/, "예시는 코드가 인코딩해 만든다");
assert.match(llms, /URL 인코딩/, "인코딩 규칙을 한 줄 적는다");
assert.match(llms, /## 기계용 API/, "기계용 API 안내 절이 있다");
assert.match(llms, /\/api\/programs\?limit=50/, "목록 API 주소를 안내한다");

const seo = load("seo");
assert.ok(seo.ALLOW_API_PATHS.includes("/api/programs"), "읽기 전용 API 를 연다");
assert.ok(seo.DISALLOW_PATTERNS.includes("/api/"), "나머지 API 는 계속 막는다");
const robots = read("app/robots.ts");
assert.match(robots, /const allow = \["\/", \.\.\.ALLOW_API_PATHS\]/, "robots 가 허용 목록을 함께 쓴다");
assert.match(read("lib/seo.ts"), /더 구체적인\(긴\) 규칙이 이긴다/, "왜 되는지 적어 둔다");

// ── 6) 기계용 목록 API ──────────────────────────────────────────
const api = read("app/api/programs/route.ts");
assert.match(api, /const MAX_LIMIT = 100/, "한 번에 100건까지만");
assert.match(api, /const MAX_OFFSET = 2_000/, "시작 위치도 상한이 있다");
assert.match(api, /paramInt\(p\.get\("limit"\)(?: \?\? p\.get\("pageSize"\))?, DEFAULT_LIST_LIMIT, 1, MAX_LIMIT\)/, "limit 기본값·상한 적용(2026-12-15 빈 값을 0으로 읽던 clampNumber 교체)");
assert.match(api, /s-maxage=3600/, "캐시 헤더를 둔다");
// 2026-12-16: 응답 한 건의 모양은 lib/program-list.ts 가 만든다(요청마다 DB 를 읽지 않게 옮겼다)
const apiRows = read("lib/program-list.ts");
assert.match(apiRows, /detailUrl: `\$\{SITE_URL\}\/programs\//, "상세 주소를 함께 준다");
assert.match(apiRows, /rateKind/, "금리/지원율을 구분해 준다");
assert.match(api, /if \(q\.length >= 2\)/, "기존 검색(게시판 글쓰기)은 그대로");

console.log("ux-2026-12-14: ok");
