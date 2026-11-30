// 서식 다운로드 안내(lib/forms.ts) — 오픈 리다이렉트 방지·자리표시 이름 거르기·번호 해석.
// 웹 화면(/programs/[id]/download)과 2차 가공(pipeline normalize.parse_forms)이 같은 규칙을 쓴다.
const assert = require("node:assert/strict");
const { load } = require("./_load.cjs");

const forms = load("forms");

// ── 주소 검사: https 만, 자격증명·IP·로컬 주소는 버린다 ───────────────
assert.equal(forms.isFormUrl("https://www.bizinfo.go.kr/a.hwp"), true);
assert.equal(forms.isFormUrl("http://www.bizinfo.go.kr/a.hwp"), false, "http 는 받지 않는다");
assert.equal(forms.isFormUrl("javascript:alert(1)"), false);
assert.equal(forms.isFormUrl("/etc/passwd"), false, "상대 주소는 오픈 리다이렉트가 된다");
assert.equal(forms.isFormUrl("https://user:pw@evil.com/x"), false, "자격증명이 붙은 주소는 버린다");
assert.equal(forms.isFormUrl("https://127.0.0.1/x.hwp"), false);
assert.equal(forms.isFormUrl(""), false);

// ── 자리표시 이름 ────────────────────────────────────────────────
for (const name of ["첨부파일없음.hwp", "첨부파일 없음 (1).hwp", "없음.pdf", "N/A.hwp", "...hwp"]) {
  assert.equal(forms.isPlaceholderFormName(name), true, `${name} 은 서식이 아니다`);
}
for (const name of ["2026년 시설개선 신청서.hwp", "사업계획서 양식.hwpx", ""]) {
  assert.equal(forms.isPlaceholderFormName(name), false, `${name} 은 서식 이름`);
}

// ── parseForms: 버릴 것은 버리고 이름은 주소에서 보완 ───────────────
const parsed = forms.parseForms([
  { name: "신청서.hwp", url: "https://www.bizinfo.go.kr/a.hwp" },
  { name: "신청서 사본.hwp", url: "https://www.bizinfo.go.kr/a.hwp" }, // 같은 주소 → 중복 제거
  { name: "첨부파일없음.hwp", url: "https://www.bizinfo.go.kr/empty.hwp" }, // 자리표시 → 제거
  { name: "", url: "https://www.bizinfo.go.kr/biz_plan.hwpx" }, // 이름은 주소에서
  { name: "안전하지 않은", url: "http://www.bizinfo.go.kr/insecure.hwp" },
  "안내문 https://www.bizinfo.go.kr/notice.pdf", // 문자열 형태도 받는다
]);
assert.deepEqual(parsed.map((f) => f.url), [
  "https://www.bizinfo.go.kr/a.hwp",
  "https://www.bizinfo.go.kr/biz_plan.hwpx",
  "https://www.bizinfo.go.kr/notice.pdf",
]);
assert.equal(parsed[1].name, "biz_plan.hwpx", "이름이 비면 주소의 파일명을 쓴다");
assert.equal(parsed[2].name, "안내문");
assert.equal(forms.parseForms(null).length, 0);
assert.equal(forms.parseForms([]).length, 0);

// 8개를 넘지 않는다 — guide.forms 상한과 같다
const many = Array.from({ length: 12 }, (_, i) => ({ name: `서식${i}.hwp`, url: `https://www.bizinfo.go.kr/${i}.hwp` }));
assert.equal(forms.parseForms(many).length, 8);

// guide.forms 가 있으면 첨부보다 그것을 쓴다 (2차 가공 결과를 신뢰)
const fromGuide = forms.formsOf(
  { forms: [{ name: "가공된 서식.hwp", url: "https://www.bizinfo.go.kr/g.hwp" }] },
  [{ name: "원본 첨부.pdf", url: "https://www.bizinfo.go.kr/raw.pdf" }],
);
assert.deepEqual(fromGuide.map((f) => f.name), ["가공된 서식.hwp"]);
const withoutGuide = forms.formsOf(null, [{ name: "원본 첨부.pdf", url: "https://www.bizinfo.go.kr/raw.pdf" }]);
assert.deepEqual(withoutGuide.map((f) => f.name), ["원본 첨부.pdf"]);

// ── ?i= 해석 ────────────────────────────────────────────────────
assert.equal(forms.parseFormIndex(undefined), 0, "i 가 없으면 첫 서식");
assert.equal(forms.parseFormIndex(""), 0);
assert.equal(forms.parseFormIndex("3"), 3);
assert.equal(forms.parseFormIndex(["2", "5"]), 2, "여러 값이면 첫 값");
for (const bad of ["8", "9", "-1", "1.5", "1abc", " 1", "0x1"]) {
  assert.equal(forms.parseFormIndex(bad), null, `${JSON.stringify(bad)} 는 없는 서식 번호`);
}

// ── pickForm / otherForms ───────────────────────────────────────
const list = [
  { name: "신청서.hwp", url: "https://www.bizinfo.go.kr/a.hwp" },
  { name: "사업계획서.hwp", url: "https://www.bizinfo.go.kr/b.hwp" },
];
assert.equal(forms.pickForm(list, 1).name, "사업계획서.hwp");
assert.equal(forms.pickForm(list, 2), null);
assert.equal(forms.pickForm(undefined, 0), null);
assert.equal(forms.pickForm([{ name: "x", url: "http://x.com/a.hwp" }], 0), null, "주소가 https 가 아니면 열지 않는다");
assert.deepEqual(forms.otherForms(list, 0).map((o) => o.index), [1]);
assert.deepEqual(forms.otherForms(list, 1).map((o) => o.index), [0]);

// 다운로드 주소 — id 는 인코딩하고 번호는 그대로
assert.equal(
  forms.downloadPath("bizinfo:PBLN_000000000128155", 0),
  "/programs/bizinfo%3APBLN_000000000128155/download?i=0",
);

console.log("forms.test.cjs 통과");
