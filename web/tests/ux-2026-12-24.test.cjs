// 비즈모아 2026-12-24 점검에서 고친 것 (node tests/ux-2026-12-24.test.cjs)
//   · 128414 토막 오탐 — looksFragmentedText 기준 0.04 → 0.06
//   · 128490 배포용 HWP 부분 추출 — partialExtraction 이 '부분 추출'·'배포용'·'암호화' 경고도 잡는다
//   · 128388 발췌 첫 줄 조각('위한 맞춤형…') — 가운뎃점(·) 줄을 지우던 잡음 규칙을 좁히고, 줄바꿈으로 끊긴 문장을 잇는다
//   · 128493 FAQ 신청 방법 오타 '중소기업기수개발사업' → '중소기업기술개발사업'
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const programs = load("programs");
const faq = load("faq");
const text = load("text");

// ── 1) looksFragmentedText 임계치 0.06 (128414 vs 128438) ─────────────
// 128414 HWPX: 175줄 중 □·○ 만 있는 줄 9개(5.14%) — 정상 공고문
const f414 = [
  ...["□", "○", "□", "○", "□", "○", "□", "○", "○"],
  ...Array.from({ length: 166 }, (_, i) => `○ 지원대상 및 신청방법 안내 문장 ${i}번째 줄입니다 — 포스코 연계 비즈니스 밋업`),
].join("\n");
assert.equal(programs.looksFragmentedText(f414), false, "128414(5.1%)는 정상 공고문 — 토막 오탐을 해제한다");

// 128438 PDF: 25줄 중 ❍ 만 있는 줄 8개(32%) — 그대로 토막
const f438 = [
  "인천 피지컬 실증센터AI 「 」",
  "년 인천 피지컬 모사 가상환경 실증 지원사업 2026 AI ·",
  "참여기업 모집 공고",
  "1 사업개요",
  ...Array(8).fill(" ❍ "),
  "중복지원 가능※",
  "가상환경 실증 지원",
  "기업 맞춤형 가상 실증환경 구축 0 ❍",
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
assert.equal(programs.looksFragmentedText(f438), true, "128438 은 그대로 토막으로 본다");
assert.equal(programs.partialExtraction({ attachment_text: f414 }), false);
assert.equal(programs.partialExtraction({ attachment_text: f438 }), true);

// ── 2) partialExtraction — '부분 추출'·'배포용'·'암호화' 경고 (128490) ──
assert.equal(
  programs.partialExtraction({
    attachment_text: "정상처럼 보이는 본문",
    attachment_meta: [{ warnings: ["HWP 본문을 레코드 단위로 읽지 못해 글자 조각만 긁었습니다(부분 추출)."] }],
  }),
  true,
  "128490 '부분 추출' 경고를 배지로 잡는다",
);
assert.equal(
  programs.partialExtraction({
    attachment_text: "정상처럼 보이는 본문",
    attachment_meta: [{ warnings: ["배포용(보안) HWP 입니다 — ViewText 본문은 암호화되어 일부만 읽힙니다."] }],
  }),
  true,
  "배포용(보안) HWP 경고를 배지로 잡는다",
);
assert.equal(
  programs.partialExtraction({
    attachment_text: "정상 공고문 문장입니다.",
    attachment_meta: [{ warnings: ["표 3개를 행 단위로 펼쳐 읽었습니다."] }],
  }),
  false,
  "정상 표 경고는 배지가 아니다",
);

// ── 3) 128388 발췌 — 가운뎃점 줄 유지 + '위한 …' 앞 줄과 잇기 ─────────
const raw388 = [
  "[2027년전북첨단바이오부스트업플랫폼기업지원서비스공고문(스타트업_실증스케일업).pdf]",
  "- 1 -",
  "전북테크노파크공고 제2026- 호",
  "1 지원개요",
  " □ 사업목적",
  " ㅇ 전북특별자치도 내 첨단바이오기업의 단계별·기술별 육성을 ",
  "위한 맞춤형 기업지원서비스를 통해 기업 보유 기술 역량의 ",
  "밸류업 지원으로 기술고도화, 제품상용화 및 글로벌 역량 강화 실현",
  " □ 사업내용",
  "사 업 명 • 국가전략기술 지역혁신엔진 ‘전북 첨단바이오 부스트업 플랫폼’",
  "사업내용원 • 지역 내 첨단바이오 기업 육성을 위한 R&D 및 연계기술지원",
  "지원규모 • 6개 과제(총 6.6억원, 1.1억원/과제당) 내외",
].join("\n");
const q388 = programs.excerpt(
  { id: "bizinfo:PBLN_000000000128388", name: "2027년 전략기술지역혁신엔진 첨단바이오 부스트업 플랫폼 구축 기업지원 바우처 서비스 공고", attachment_text: raw388 },
  4,
);
assert.match(q388[0], /^ㅇ 전북특별자치도 내 첨단바이오기업의 단계별·기술별 육성을 위한 맞춤형/, "가운뎃점(·)이 있는 첫 줄이 남고 '위한' 줄과 이어진다");
assert.ok(!q388.some((line) => line.startsWith("위한")), "'위한 맞춤형…' 조각이 첫 줄로 남지 않는다");
assert.ok(q388.some((line) => line.includes("밸류업 지원으로")), "다음 문장은 그대로 보인다");

// 128490 발췌 — 정상 문장 줄들
const raw490 = [
  "[공고문(재공고).hwpx]",
  "서울특별시 노원구 공고 제2026-2091호 노원 청년가게 2호점 및 16호점",
  "청년창업자 모집 재PrvText",
  "노원구는 청년들의 창업 도전을 장려하고 청년일자리 창출을 위하여 노원 청년가게 2호점 및 16호점에서 창업할 청년을 다음과 같이 모집하오니 역량있는 청년들의 많은 참여 바랍니다.",
  "2026년 12월 16일 서울특별시 노원구청장",
].join("\n");
const q490 = programs.excerpt({ id: "bizinfo:PBLN_000000000128490", name: "[서울] 노원구 청년가게 2호점 및 16호점 카페 청년창업자 모집 재공고", attachment_text: raw490 }, 4);
assert.ok(q490.some((line) => line.includes("노원구는 청년들의 창업 도전을 장려하고")), "128490 정상 문장은 남는다");

// ── 4) 128493 FAQ 신청 방법 오타 ──────────────────────────────────────
const items = faq.programFaq({ applyMethod: "온라인 접수(중소기업기수개발사업 종합관리시스템)" });
const method = items.find((item) => /어떻게 신청/.test(item.q));
assert.ok(method);
assert.equal(method.a, "온라인 접수(중소기업기술개발사업 종합관리시스템)");
assert.equal(text.fixSourceTypos("온라인 접수(중소기업기수개발사업 종합관리시스템)"), "온라인 접수(중소기업기술개발사업 종합관리시스템)");
assert.equal(text.fixSourceTypos("온라인 접수(종합관리시스템)"), "온라인 접수(종합관리시스템)");

// 상세 프로그램 정리 경로(cleanProgramText)도 apply_method 오타를 고친다
const src = fs.readFileSync(path.join(__dirname, "..", "lib", "programs.ts"), "utf8");
assert.match(src, /apply_method:\s*fixSourceTypos\(program\.apply_method\)/);

console.log("ux-2026-12-24: ok");
