// 비즈모아 2026-12-20 점검에서 고친 것 (node tests/ux-2026-12-20.test.cjs)
//   · 금액 없는 지정·포상 공고 카드 배지 '지정·포상(금액 없음)'
//   · PDF 추출이 깨진 공고 상세 '일부 내용만 확인됨' 판정
//   · /llms.txt 검색 응답 11칸 설명
//   · /admin 이 목록과 같은 기준(summary·비공개 제외)으로 세게
//   · /community 빈 상태 안내
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ── 1) 지정·포상 배지 ─────────────────────────────────────────
const { isDesignationOrAward } = load("fact-labels");
assert.equal(
  isDesignationOrAward({ name: "2027년 벤처나라제품 지정 신청 공고", hashtags: ["지정신청"], headline: "" }),
  true,
  "128463 벤처나라 지정"
);
assert.equal(
  isDesignationOrAward({
    name: "2026년 하반기 창업보육센터 신규 사업자 모집 공고",
    hashtags: ["창업보육센터"],
    headline: "2026년 하반기 창업보육센터(BI) 신규 사업자 모집 — 기존 1인·중장년 센터 BI 전환",
    summary: "본 공고는 기존 ‘1인 창조기업 지원센터’ 및 ‘중장년 기술창업센터’의 BI 전환(지정)을 위한 것으로",
  }),
  true,
  "128454 BI 지정 (요약의 (지정))"
);
assert.equal(isDesignationOrAward({ name: "2027년 자동차ㆍ조선산업 발전 유공(자동차산업) 포상 공고" }), true, "127806 포상");
// 오탐을 막는다 — '지정학적'·'지정받은 동력어선'·'지정 신규마을기업'
assert.equal(isDesignationOrAward({ name: "[충남] 2027년 충남 중국(상하이) 시장개척단 참가기업 모집 공고", headline: "글로벌 지정학적 변화" }), false);
assert.equal(
  isDesignationOrAward({ name: "[전남광주] 함평군 어업용 면세유 보조금", summary: "수산업법에 따라 관리선으로 지정받은 동력 어선" }),
  false
);
assert.equal(
  isDesignationOrAward({ name: "[전북] 마을기업 사무장 지원사업 참여 사업장 모집 공고", summary: "'26년 지정 신규마을기업" }),
  false
);

const { CARD_ITEMS } = load("program-list");
const card = (suffix) => CARD_ITEMS.find((item) => item.id.endsWith(suffix));
for (const suffix of ["128463", "128454", "127806"]) {
  const c = card(suffix);
  assert.ok(c, `${suffix} 카드가 스냅샷에 있다`);
  assert.equal(c.awardOnly, true, `${suffix} 카드에 '지정·포상(금액 없음)' 배지가 붙는다`);
  assert.equal(c.limit_text, "", `${suffix} 는 한도 문구가 비어 있다`);
}
for (const suffix of ["128438"]) {
  const c = card(suffix);
  assert.ok(c);
  assert.notEqual(c.awardOnly, true, `${suffix} 는 지정·포상 공고가 아니다`);
}
const browser = read("components/ProgramsBrowser.tsx");
assert.match(browser, /지정·포상\(금액 없음\)/, "목록 카드에 배지 문구");
assert.match(read("components/OpenHub.tsx"), /지정·포상\(금액 없음\)/, "/open 카드에도 배지 문구");

// ── 2) PDF 추출 깨짐 → '일부 내용만 확인됨' ──────────────────────
const programs = load("programs");
const fragmented = [
  "인천 피지컬 실증센터AI 「 」",
  "년 인천 피지컬 모사 가상환경 실증 지원사업 2026 AI ·",
  "참여기업 모집 공고",
  "1 사업개요",
  " ❍ ",
  " ❍ ",
  " ❍ ",
  " ❍ ",
  " ❍ ",
  " ❍ ",
  " ❍ ",
  "중복지원 가능※",
  "가상환경 실증 지원",
  "기업 맞춤형 가상 실증환경 구축 ❍",
  " ❍ ",
  "지원절차",
  "사업공고 지원기업 모집 공고 지원 내용",
  "신청접수",
  "(12/16 ~ 12/31)",
  "지원신청서 등",
  "온라인 접수",
  "사전검토",
  "발표평가",
  "지원사항 협의",
].join("\n");
assert.equal(programs.looksFragmentedText(fragmented), true, "토막난 PDF 추출을 잡는다 (128438)");
assert.equal(programs.partialExtraction({ attachment_text: fragmented }), true);
assert.equal(programs.partialExtraction({ attachment_text: "정상 공고문", attachment_meta: [{ garbled: true }] }), true);
assert.equal(programs.partialExtraction({ attachment_text: "정상 공고문", attachment_meta: [{ partial: true }] }), true);
const normalText = [
  "2026년 소상공인 정책자금 융자사업 공고",
  "사업개요",
  "○ 신청기간: 2026. 12. 1. ~ 12. 20.",
  ...Array.from({ length: 25 }, (_, i) => `○ 지원내용 문장 ${i}번째 줄입니다 — 업체당 5,000만원, 금리 연 2.5% 고정`),
  "□ 제출서류: 사업자등록증명서, 시설개선 견적서",
].join("\n");
assert.equal(programs.looksFragmentedText(normalText), false, "정상 공고문은 아니다");
assert.equal(programs.partialExtraction({ attachment_text: normalText }), false);
const detail = read("app/programs/[id]/page.tsx");
assert.match(detail, /partialExtraction\(program\)/, "상세가 판정 결과를 쓴다");
assert.match(detail, /일부 내용만 확인됨/, "상세에 배지 문구");

// ── 3) /llms.txt 검색 응답 11칸 ─────────────────────────────────
const llms = read("app/llms.txt/route.ts");
for (const field of ["detailUrl", "limitText", "applyStart", "applyEnd", "status", "hasDocuments"]) {
  assert.ok(
    new RegExp(`검색:[^\\n]*${field}`).test(llms),
    `/llms.txt 검색 응답 설명에 ${field} 가 있다`
  );
}
assert.ok(!/검색:[^\n]*items: \[\{ id, name, category, region, provider \}\]/.test(llms), "옛 6칸 설명이 남지 않았다");

// ── 4) /admin — 목록과 같은 기준 ────────────────────────────────
const adminOverview = read("lib/admin-overview.ts");
assert.match(adminOverview, /hashtags,summary"/, "PROGRAM_COLUMNS 에 summary 를 넣는다");
assert.match(adminOverview, /not\("status", "in", "\(pending,skipped\)"\)/, "비공개 글은 목록처럼 빼고 센다");

// ── 5) /community 빈 상태 안내 ──────────────────────────────────
const board = read("components/CommunityBoard.tsx");
assert.match(board, /회원 게시판을 준비하고 있어요/);
assert.match(board, /문의·오류 신고/, "빈 상태에서 갈 곳을 알려 준다");

console.log("ux-2026-12-20: ok");
