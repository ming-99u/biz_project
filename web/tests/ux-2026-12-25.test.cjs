// 비즈모아 2026-12-25 점검에서 고친 것 (node tests/ux-2026-12-25.test.cjs)
//   · 128504 PDF 뒤섞인 발췌 4줄 — looksScrambled 패턴 보강 + 문서 전체 뒤섞임이면 발췌 숨김
//   · 128470 점 없는 목차 한 줄(`< 목 차 > 1. 사업개요 …`) — 발췌에서 제외
//   · 128512 소상공인 지원 제외 공고 — 상세 '지원 제외 대상' 아래 소진공 소상공인 정책자금(/funds) 안내 한 줄
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const programs = load("programs");
const read = (rel) => fs.readFileSync(path.join(__dirname, "..", rel), "utf8");

const withText = (attachment_text, name = "2026년 베트남 호치민ㆍ하노이 K-뷰티 상담회 수출컨소시엄 참여기업 모집 공고") => ({
  id: "bizinfo:PBLN_000000000128504",
  name,
  attachment_text,
});

// ── 1) 128504 라이브 발췌 4줄 ───────────────────────────────────────────
const scrambled504 = [
  "베트남 호치민 하노이 뷰티 상담회2026 · K-",
  "관리기관 중소기업중앙회 : (KBIZ)❍",
  "지원대상 ❍ : 중소기업기본법 제 조에 따른 전국 중소기업2「 」",
  "모집규모 ❍ : 개사 정도 10 예산 범위 내 지원*",
];
const clean = [
  "지원 서비스를 자유롭게 선택하여 이용함으로써 수출시장 다변화",
  "이 사업은 수출기업의 통상 애로 해소를 지원합니다.",
  "대응바우처 차 참여기업 모집 계획을 다음과 같이 공고합니다",
];
const q504 = programs.excerpt(withText([...clean, ...scrambled504].join("\n")), 6);
for (const bad of scrambled504) assert.ok(!q504.includes(bad), `뒤섞인 줄은 뺀다: ${bad}`);
assert.ok(q504.some((line) => line.includes("수출시장 다변화")), "깨끗한 문장은 남는다");
assert.ok(q504.every((line) => !line.includes("❍") && !/상담회2026/.test(line)));

// 문서 전체에 뒤섞임이 퍼진 PDF(128504: 105줄 중 38줄) — 발췌를 아예 보여 주지 않는다
const docText = [...clean, ...scrambled504, ...scrambled504, ...scrambled504].join("\n");
assert.equal(programs.looksScrambledDocument(docText), true);
assert.deepEqual(programs.excerpt(withText(docText), 4), []);
assert.equal(programs.looksScrambledDocument(clean.join("\n")), false, "정상 공고문은 그대로 보여 준다");

// ── 2) 128470 점 없는 목차 한 줄 ─────────────────────────────────────────
const toc470 =
  "< 목 차 > 1. 사업개요 1-1. 사업목적 1-2. 지원대상분야 1-3. 사업비 지원 규모 및 기간 " +
  "2. 사업추진체계 3. 과제 연구개발비 지원기준 및 기술료 징수기준 4. 지원내용 5. 단계별 수행결과물 " +
  "6. 신청방법 및 평가기준 7. 근거법령 및 준용규정 8. 추진일정 9. 유의사항 10. 문의처 [별첨1] 청년인력 고용 지원제도 세부 안내자료";
const q470 = programs.excerpt(
  withText([toc470, ...clean].join("\n"), "2027년 스케일업 기술사업화 프로그램 사업 2단계(R&D지원) 선정 공고"),
  6,
);
assert.ok(!q470.some((line) => line.includes("< 목 차 >") || line.includes("1-1. 사업목적")), "목차 한 줄은 뺀다");
assert.ok(q470.some((line) => line.includes("수출시장 다변화")), "본문은 남는다");
// 목차 표제만 있는 줄 다음의 목차 항목도 거른다
const qToc = programs.excerpt(withText(["목 차", "1. 사업개요", ...clean].join("\n"), "공고"), 6);
assert.ok(!qToc.includes("1. 사업개요"));
// 본문의 번호 절 하나는 목차가 아니다
const qBody = programs.excerpt(
  withText(["□ 1. 사업개요 2. 사업추진체계 안내 문장이 이어집니다", ...clean].join("\n"), "공고"),
  6,
);
assert.ok(qBody.some((line) => line.includes("사업추진체계")));

// ── 3) 소상공인 지원 제외 공고 → 소진공 소상공인 정책자금(/funds) 안내 ───
const guide512 = {
  exclusions: [
    "「소상공인기본법 시행령」에 따른 소상공인(제조업·혁신성장·초격차·신산업 분야, 중점지원분야, 수출기업융자 등 예외)",
    "운전자금 누적 지원금액이 25억원을 초과하는 기업은 운전자금 지원 제외",
  ],
  pitfalls: [
    "2027년 1월 4일부터 온라인 접수하고 예산이 소진되면 마감돼요.",
    "소상공인은 원칙적으로 제외돼요. 제조업·혁신성장·초격차·신산업 분야나 중점지원분야 소상공인은 청년전용창업자금, 소상공인은 수출기업융자를 신청할 수 있어요.",
  ],
};
assert.equal(programs.excludesSmallBusiness(guide512), true, "128512 는 소상공인 제외 공고");
assert.equal(
  programs.excludesSmallBusiness({ exclusions: ["휴·폐업 중이거나 국세·지방세를 체납 중인 기업"], pitfalls: ["예산 소진 시 마감"] }),
  false,
  "일반 공고에는 붙이지 않는다",
);
assert.equal(programs.excludesSmallBusiness(null), false);

const detail = read("app/programs/[id]/page.tsx");
assert.match(detail, /excludesSmallBusiness\(guide\)/, "상세가 제외 여부를 본다");
assert.ok(detail.includes("소상공인은 이 공고 대상에서 원칙적으로 빠져요"));
assert.ok(detail.includes("중소벤처기업진흥공단(중진공)의 중소기업 정책자금"), "중진공·소진공 구분 문구");
assert.ok(detail.includes('href="/funds"') && detail.includes("소상공인 정책자금 금리 비교"));
assert.ok(detail.includes("소상공인시장진흥공단(소진공)"));

console.log("ux-2026-12-25.test 통과");
