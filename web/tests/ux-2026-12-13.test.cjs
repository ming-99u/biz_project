// 2026-12-13 4개 사이트 통합 점검 → 비즈모아 통합 개선 PR
//
// 지키려는 것
//  1) 보조금·바우처 공고에 대출 상환 카드·비교 블록을 붙이지 않는다 — 128349 수출바우처(보조 80%)에
//     '이 자금으로 2천만원을 빌리면 월 68,667원' 카드가 붙었다(요약의 '수출기업융자' 때문에 융자로 판정).
//  2) '과제당 총 사업비의 50%(최대 9.5천만원)' 를 총사업비로 오판해 한도를 비우지 않는다(pipeline 쪽 테스트).
//  3) 첨부를 하나도 못 읽은 글은 '공고문에서 뽑은 핵심 / 첨부 공고문 자동 정리'라 적지 않는다.
//  4) 파일 이름이 공고문이면 '신청 서식'이라 하지 않고 '첨부 공고문'으로 적는다.
//  5) 모바일에서 같은 첨부를 두 블록에 두 번 나열하지 않는다.
//  6) llms.txt 는 접수 중 공고를 전부 싣고, 상단 10건은 아래 목록에서 뺀다(중복·120건 상한 없음).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ── 1) 보조금·바우처에는 상환 카드를 붙이지 않는다 ─────────────────
const preview = load("repay-preview");
const rules = load("calc-rules").DEFAULT_CALC_RULES.repay;

// 라이브 128349 — 이름에 보조금 낱말이 없고 요약에 '수출기업융자'가 있어 융자로 오판됐다
const voucher = {
  name: "2027년 중소기업 수출지원사업 통합공고",
  category: "수출",
  summary: "수출바우처 기업당 20백만원(보조 80%), 수출기업융자 연계, 17개 사업",
  rateText: "연 3.5%",
  limitText: "20백만원",
};
assert.equal(preview.isLoanProgram(voucher), false, "요약에 바우처·보조가 있으면 융자가 아니다");
assert.equal(preview.repayPreview(voucher, rules, 4.12), null, "보조금 공고에는 월 상환액 카드를 만들지 않는다");

// 분야가 금융이면 금리를 못 읽었어도 융자로 본다 — 기존 동작 유지
const finance = { name: "2026년 소상공인 정책자금", category: "금융" };
assert.equal(preview.isLoanProgram(finance), true);

// 이름·요약에 융자가 있어도 공고문에서 금리를 못 읽었으면 상환액을 지어내지 않는다
const noRate = { name: "2027년 제조기반기업 공정자동화 구축", category: "기술", summary: "총사업비 50% 이내 융자지원" };
assert.equal(preview.isLoanProgram(noRate), false, "금리 정보가 없으면 대출 카드를 붙이지 않는다");

const loan = { name: "2026년 중소기업 시설자금 융자지원 계획", category: "경영", rateText: "연 2.5% 고정" };
assert.equal(preview.isLoanProgram(loan), true, "금리를 읽은 융자 공고는 그대로");

// 화면은 같은 판정으로 비교·계산 블록도 가른다
const detail = read("app/programs/[id]/page.tsx");
assert.match(detail, /isLoanProgram\(\{/, "상세가 isLoanProgram 으로 비교 블록을 가른다");
assert.match(detail, /loanProgram \? \(\s*<CompareLinks/, "융자 공고에만 비교·계산 블록");
assert.match(detail, /갚지 않아도 되는 지원이에요/, "보조금 공고에는 서류·마감 안내로 바꾼다");
assert.match(detail, /href="#documents"/, "서류 체크리스트로 이어 준다");
assert.match(detail, /href="#deadline"/, "마감일 캘린더로 이어 준다");
assert.match(detail, /id="documents"/, "서류 체크리스트 앵커");
assert.match(detail, /id="deadline"/, "마감일 앵커");

// ── 3) 첨부를 못 읽었으면 '공고문에서 뽑은'이라 하지 않는다 ────────
assert.match(detail, /const summaryBased =/, "첨부 판독 여부로 라벨을 가른다");
assert.match(detail, /!program\.attachment_hash/, "첨부 본문 0자(지문 없음)를 못 읽음으로 본다");
assert.match(detail, /attachmentChars > 0 && attachmentChars < 200/, "200자 미만 첨부도 요약 기준");
assert.match(detail, /keyHeading = summaryBased \? "공고에서 뽑은 핵심" : "공고문에서 뽑은 핵심"/);
assert.match(detail, /keyNote = summaryBased \? "공고 요약으로 정리" : "첨부 공고문 자동 정리"/);
assert.ok(!/<h2>공고문에서 뽑은 핵심<\/h2>/.test(detail), "제목을 고정 문구로 박지 않는다");

// ── 4) 파일 이름으로 서식·공고문을 가른다 ──────────────────────────
const forms = load("forms");
assert.equal(forms.attachmentLabel("2027년+중소기업+수출지원사업+통합공고.pdf"), "공고문");
assert.equal(forms.attachmentLabel("[붙임2] 2026년 사업 안내.hwp"), "공고문");
assert.equal(forms.attachmentLabel("2026년 사업계획(안).pdf"), "공고문");
assert.equal(forms.attachmentLabel("2026년 사업계획서 양식.hwp"), "서식", "계획서 양식은 내려받아 적는 서식");
assert.equal(forms.attachmentLabel("신청서.hwp"), "서식");
assert.equal(forms.attachmentLabel("붙임3. 참여신청서 및 동의서.hwpx"), "서식");
assert.equal(forms.attachmentLabel("별첨"), "서식", "이름만으로 모르면 서식으로 둔다(기존 동작)");
assert.equal(forms.isNoticeAttachment("통합공고.pdf"), true);

assert.match(detail, /첨부 공고문 \$\{noticeFiles\.length\}개/, "공고문만 있으면 '첨부 공고문 N개'");
assert.match(detail, /공고문 보기 ↗/, "그때 버튼도 '공고문 보기'");
assert.match(detail, /applicationForms\[0\] \?\? noticeFiles\[0\]/, "버튼은 실제 있는 파일을 연다");

const related = read("components/RelatedForms.tsx");
assert.match(related, /attachmentLabel/, "서식 카드 제목도 파일 이름으로 정한다");
assert.match(related, /"첨부 공고문"/);
assert.match(related, /"신청 서식"/);

const download = read("app/programs/[id]/download/page.tsx");
assert.match(download, /isNoticeAttachment/, "다운로드 화면도 공고문을 서식이라 하지 않는다");
assert.match(download, /noticeOnly \? "공고문 안내" : "서식 다운로드"/);
assert.match(download, /noticeOnly \? "파일 정보" : "서식 정보"/);
const parts = read("components/FormDownloadParts.tsx");
assert.match(parts, /"공고문 파일" : "서식 파일"/);

// ── 5) 같은 첨부를 두 번 나열하지 않는다 ───────────────────────────
assert.match(detail, /const formUrls = new Set\(forms\.map\(\(form\) => form\.url\)\)/);
assert.match(detail, /const otherAttachments = list\(program\.attachments\)\.filter\(\(file\) => !formUrls\.has\(file\.url\)\)/);
assert.match(detail, /\{otherAttachments\.length > 0 \?/, "'공고문 첨부'는 남은 파일이 있을 때만");
assert.match(detail, /\{otherAttachments\.map\(/, "남은 파일만 나열한다");
assert.match(detail, /<div className="hidden lg:block">\s*<RelatedForms/, "오른쪽 서식 카드는 넓은 화면에만 — 휴대폰 중복 방지");

// ── 6) llms.txt — 전량 + 중복 제거 ─────────────────────────────────
const llms = read("app/llms.txt/route.ts");
assert.ok(!/open\.slice\(0, 120\)/.test(llms), "120건 상한을 없앤다");
assert.match(llms, /const rest = open\.slice\(TOP\)/, "상단에 나온 글은 아래 목록에서 뺀다");
assert.match(llms, /\.\.\.topOpen\(open, today, TOP\)/, "상단 30건 — 이름·마감·한도");
assert.match(llms, /\.\.\.rest\.map\(/, "나머지 전부");
assert.match(llms, /접수 중 \$\{open\.length\}건/, "접수 중 전체 건수를 적는다");

console.log("ux-2026-12-13: ok");
