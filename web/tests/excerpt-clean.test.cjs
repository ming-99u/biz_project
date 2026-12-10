// 첨부 파싱 원문 노출 정리 (2026-12-05) — 발췌·해설 리스트·상시 접수 판정.
// 근거: documents/audit-2026-12-05/design.md 2·3장(비즈모아).
const assert = require("node:assert/strict");
const { load } = require("./_load.cjs");

const programs = load("programs");
const text = load("text");
const filter = load("program-filter");

// ── 발췌: 파일명 머리·표 행·제목 중복·짧은 줄을 뺀다 ─────────────
function withText(attachment_text, name = "2026년 김제시 수출사다리 지원사업 공고") {
  return {
    id: "bizinfo:PBLN_1",
    name,
    attachment_text,
    summary: "",
    target: "",
    apply_start: null,
    apply_end: "2026-12-31",
    status: "open",
    views: 0,
    updated_at: null,
    hashtags: [],
    category: "경영",
    region: "전국",
    provider: "",
    agency: "",
    contact: "",
    url: "",
  };
}

const dump = [
  "[[지방특화] 2026년 김제시 수출사다리 지원사업.pdf]",
  "2026년 김제시 수출사다리 지원사업 공고",
  "짧은 줄",
  "수출물류비 | 지원가능 | 500만원",
  "김제시 중소기업의 해외시장 진출을 위해 참가기업을 모집합니다.",
  "지원 한도는 기업당 연간 500만원이며 자부담 20% 가 있습니다.",
].join("\n");
const quotes = programs.excerpt(withText(dump), 4);
assert.ok(!quotes.some((q) => q.includes(".pdf")), "대괄호 두 겹 파일명은 발췌에서 빠진다");
assert.ok(!quotes.some((q) => q === "2026년 김제시 수출사다리 지원사업 공고"), "제목과 같은 줄은 빠진다");
assert.ok(!quotes.some((q) => q.includes("|")), "표 행은 문장이 아니라 뺀다");
assert.ok(!quotes.some((q) => q.length < 20), "20자 미만 조각은 뺀다");
assert.equal(quotes.length, 2, "남는 문장 두 줄");

// 남는 줄이 1개면 섹션을 숨긴다
assert.equal(programs.excerpt(withText("[[공고문]_2027년 마이데이터.pdf]\n아주 짧은 한 줄만 남습니다."), 4).length, 0);

// ── 발췌: HWP 표가 반복된 조각은 문장이 아니다 (2026-12-09 라이브 128291) ─────────
const repeated = [
  "서울특별시 노원구 공고 제 호2026-1971",
  "노원 청년가게 호점 및 호점 카페".repeat(10) + "2 16 < > ".repeat(10),
  "청년창업자 모집 공고".repeat(11),
  "노원구는 청년들의 창업 도전을 장려하고 청년일자리 창출을 위하여 노원 청년가게 2호점 및 16호점에서 창업할 청년을 모집합니다.",
  "공고일 현재 19세 ~ 39세 청년으로 신청일 기준 주민등록상 노원구에 거주하는 사람이어야 합니다.",
].join("\n");
const cleaned = programs.excerpt(withText(repeated, "노원 청년가게 창업자 모집 공고"), 4);
assert.ok(!cleaned.some((q) => q.includes("< >")), "꺾쇠·숫자 표 조각은 발췌에서 뺄다");
assert.ok(!cleaned.some((q) => q.includes("청년창업자 모집 공고청년창업자")), "같은 어구가 반복된 줄은 뺄다");
assert.ok(!cleaned.some((q) => q.includes("공고 제 호")), "게시 번호 머리줄은 뺄다");
assert.equal(cleaned.length, 2, "남는 문장 두 줄만 보여 준다");

// ── 발췌: 공고문 머리말·깨진 글자 (2026-12-10 라이브 128274) ────────
const noisy = [
  "제 목 아랍에미리트 두바이 가구 판로확대 수출컨소시엄 한국관 참여기업 모집의 건 2027 「 」",
  "귀 사의 무궁한 발전을 기원합니다1. .",
  "2. 우리 연합회는 국내 가구 관련 중소기업의 해외 마케팅 활동을 지원하고자 한국관을 구성합니다.",
  "구 인 테리어 ß¶ 로 마감된 부스는 사전 협의가 필요합니다.",
  "「 」",
].join("\n");
const noiseCleaned = programs.excerpt(withText(noisy, "2027 두바이 가구 한국관 참여기업 모집"), 4);
assert.ok(!noiseCleaned.some((q) => q.startsWith("제 목")), "문서 머리표(제 목) 줄은 뺀다");
assert.ok(!noiseCleaned.some((q) => q.includes("기원합니다")), "인사말(기원합니다) 줄은 뺀다");
assert.ok(!noiseCleaned.some((q) => q.includes("ß¶")), "한글 인코딩이 깨진 줄은 뺀다");
assert.ok(!noiseCleaned.some((q) => /^[\s「」]+$/.test(q)), "빈 인용부호만 남은 줄은 뺀다");
assert.equal(noiseCleaned.length, 1, "남는 문장 한 줄");

// ── 해설 리스트: ž 로 나뉜 항목·머리 기호·빠진 번호 ───────────────
const exclusions = text.cleanGuideList([
  "ž 출발국이 한국이아닌해외국가간(해외→해외)운송일 경우 ž 운임청구서(INVOICE)상세내역이확인되지않는경우",
  "ㅇ 지원제외대상",
  "❍ 예산 소진 시 조기 마감",
]);
assert.deepEqual(
  exclusions,
  ["출발국이 한국이아닌해외국가간(해외→해외)운송일 경우", "운임청구서(INVOICE)상세내역이확인되지않는경우", "지원제외대상", "예산 소진 시 조기 마감"],
  "ž 로 이어진 조건은 나누고 머리 기호는 뗀다",
);

const documents = text.cleanGuideList(
  ["1. 참가신청서", "2. 개인정보 동의서", "3. 사업자등록증", "5. 통장사본"],
  { numbered: true },
);
assert.deepEqual(documents, ["1. 참가신청서", "2. 개인정보 동의서", "3. 사업자등록증", "4. 통장사본"], "빠진 번호를 다시 매긴다");

assert.ok(!text.usableListItem("민간에이전트를통해참가할경우발생하는수수료"), "붙여쓴 덩어리는 화면에서 뺀다");
assert.ok(text.usableListItem("사업자등록증 사본 1부"));

// ── 상시 접수 판정 ───────────────────────────────────────────
const alwaysOpen = { name: "2026년 바이오글로벌 기업지원사업 상시 공고", summary: "", apply_start: null, apply_end: null };
assert.equal(filter.statusOf(alwaysOpen, "2026-12-05"), "always");
assert.equal(filter.STATUS_LABEL.always, "상시 접수");
assert.equal(filter.statusBadgeClass("always"), "badge-ok", "상시 접수도 접수 중과 같은 색");
// 상시근로자·상시고용 문구는 상시 접수가 아니다
assert.equal(
  filter.statusOf({ name: "소상공인 지원", summary: "상시근로자 5인 미만 사업장", apply_start: null, apply_end: null }, "2026-12-05"),
  "unknown",
);
// 기간이 적혀 있으면 날짜가 이긴다
assert.equal(filter.statusOf({ name: "상시 모집 공고", apply_start: null, apply_end: "2026-12-20" }, "2026-12-05"), "open");

// ── '확인 필요' 판정 (2026-12-10 127845·127749) ─────────────────
assert.equal(
  programs.needsNoticeCheck({ limit_text: "", apply_start: null, apply_end: null }),
  true,
  "금액·기간·서류가 다 비면 공고문을 봐야 하는 공고다",
);
assert.equal(
  programs.needsNoticeCheck({ limit_text: "", apply_start: "2026-12-04", apply_end: "2026-12-18" }),
  false,
  "기간이 있으면 확인 필요가 아니다",
);
assert.equal(
  programs.needsNoticeCheck({ limit_text: "1,000만원", apply_start: null, apply_end: null }),
  false,
  "금액이 있으면 확인 필요가 아니다",
);
// 재수집에서 첨부가 채워져 해설이 생기면 자동으로 사라진다(B1-c)
assert.equal(
  programs.needsNoticeCheck({ limit_text: "", apply_start: null, apply_end: null, guide: { documents: ["사업자등록증"] } }),
  false,
  "서류가 뽑히면 확인 필요가 아니다",
);

console.log("excerpt-clean.test 통과");
