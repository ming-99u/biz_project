// 비즈모아 2026-12-31 점검에서 고친 것 (node tests/ux-2026-12-31.test.cjs)
//   · 128589 PDF 목차 점선(`····`) 줄이 발췌 첫 화면을 채우지 않게 뺀다 (pipeline display_lines 와 같은 규칙)
//   · `/open` 머리 숫자 "지금 신청할 수 있는 262건" 이 접수 예정 19건을 빼고 센 값임을 문구로 밝힌다
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const programs = load("programs");
const read = (rel) => fs.readFileSync(path.join(__dirname, "..", rel), "utf8");

// ── 1) 128589 목차 점선 ─────────────────────────────────────────────────────
const NOTICE_128589 = [
  "[(공고문) 2027년도 치매의료기술연구개발사업 1차 신규과제 공모.pdf]",
  "년도 치매의료기술연구개발사업 차 신규과제 공모2027 1",
  "과학기술정보통신부가 추진하는 「치매의료기술연구개발사업」의 신규과제를",
  "아래와 같이 공모하오니 관심 있는 연구자들의 많은 참여 바랍니다.",
  "목 차",
  "사업개요1. ······································································ 1",
  "지원내용2. ······································································ 2",
  "신청자격 및 신청제한3. ·············································· 3",
  "신청방법 및 제출서류4. ·············································· 8",
  "신청기간 및 신청 시 유의사항5. ···························· 10",
  "선정평가6. ···································································· 13",
  "기타사항7. ···································································· 17",
  "- 1 -",
  "치매 분야 핵심기술의 단절 없는 지속적 육성을 통해 기전규명예측진단예방· ·",
  "치료 전주기에 대한 치매 극복 생태계 조성",
].join("\n");

const excerpt = programs.excerpt(
  { id: "bizinfo:PBLN_000000000128589", name: "2027년도 치매의료기술연구개발사업 1차 신규과제 공모", attachment_text: NOTICE_128589 },
  6,
);
assert.ok(excerpt.some((line) => line.includes("신규과제를")), "본문 첫 줄이 발췌에 나온다");
assert.ok(
  excerpt.every((line) => !/[·ㆍ]{3,}/.test(line)),
  `목차 점선 줄은 발췌에서 뺀다: ${JSON.stringify(excerpt)}`,
);
assert.ok(
  excerpt.some((line) => line.includes("기전규명예측진단예방· ·")),
  "낱개 가운뎃점(· ·)이 있는 본문 줄은 살린다",
);

// ── 2) `/open` 머리 숫자 — 접수 예정 제외를 문구로 밝힌다 ───────────────────
const openHub = read("components/OpenHub.tsx");
assert.match(openHub, /total: live\.length - upcoming\.length/, "총계는 접수 예정을 뺀 수 그대로다");
assert.match(
  openHub,
  /지금 신청할 수 있는 공고 <strong className="figure-inline">\{groups\.total\}<\/strong>건[\s\S]{0,200}접수 예정 \{groups\.upcoming\.length\}건은 빼고 셈/,
  "총계 옆에 '접수 예정 N건은 빼고 셈' 을 밝힌다",
);
// 첫 문단에 접수 예정을 목록처럼 이어 붙여 262+19=281 로 읽히던 자리를 걷어 냈다
const headerPara = openHub.slice(openHub.indexOf("지금 신청할 수 있는 공고 <strong"), openHub.indexOf("<Group"));
assert.ok(!/\{" · "\}접수 예정/.test(headerPara), "첫 줄 목록에 접수 예정을 합산처럼 나열하지 않는다");
assert.match(headerPara, /접수 예정 <strong[^>]*>\{groups\.upcoming\.length\}<\/strong>건은 시작일이 아직 오지 않아/, "접수 예정은 따로 설명한다");

console.log("ux-2026-12-31.test 통과");
