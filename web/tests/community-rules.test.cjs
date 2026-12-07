// 게시판 규칙(lib/community-rules.ts) — 건의·제보 비공개 판단, 작성자 가리기, 입력 검증, 주소 값 해석.
// 화면·API·목록 필터가 같은 함수를 보므로 여기서 규칙이 바뀌면 세 곳이 함께 바뀐다.
const assert = require("node:assert/strict");
const { load } = require("./_load.cjs");

const rules = load("community-rules");

// ── 분류 ────────────────────────────────────────────────────────
assert.deepEqual(rules.COMMUNITY_CATEGORIES.map((c) => c.value), ["review", "suggestion"], "질문(question)은 없앴다");
assert.equal(rules.isCategory("question"), true, "옛 글은 그대로 읽는다");
assert.equal(rules.isWritableCategory("question"), false, "새 글은 질문 분류로 쓸 수 없다");
assert.equal(rules.CATEGORY_LABEL.suggestion, "건의·제보");

// ── 건의·제보는 작성자 본인과 운영자만 ─────────────────────────────
const suggestion = { category: "suggestion", memberId: "me" };
assert.equal(rules.canReadPost(suggestion, { memberId: null }), false, "비로그인은 남의 건의를 못 본다");
assert.equal(rules.canReadPost(suggestion, { memberId: "other" }), false);
assert.equal(rules.canReadPost(suggestion, { memberId: "me" }), true);
assert.equal(rules.canReadPost(suggestion, { memberId: "other", isAdmin: true }), true);
assert.equal(rules.canReadPost({ category: "review", memberId: "other" }, { memberId: null }), true, "후기는 누구나");

// 목록 필터 — 같은 판단을 PostgREST 식으로 옮긴 것
assert.deepEqual(rules.visibleFilter({ memberId: null }), { notCategory: "suggestion" });
assert.deepEqual(rules.visibleFilter({ memberId: "3f0d4c1e-1111-2222-3333-444455556666" }), {
  or: "category.neq.suggestion,member_id.eq.3f0d4c1e-1111-2222-3333-444455556666",
});
assert.equal(rules.visibleFilter({ memberId: "x", isAdmin: true }), null, "운영자는 조건 없음");
assert.deepEqual(rules.visibleFilter({ memberId: "not-a-uuid" }), { notCategory: "suggestion" }, "모양이 아니면 비로그인과 같게");

// ── 작성자 가리기 ────────────────────────────────────────────────
assert.equal(rules.maskAuthor("홍길동"), "홍○○");
assert.equal(rules.maskAuthor("김"), "김");
assert.equal(rules.maskAuthor(""), "회원");
assert.equal(rules.maskAuthor(null), "회원");

// ── 입력 검증 ───────────────────────────────────────────────────
const okPost = rules.validatePostInput({ category: "review", title: "신청 후기", content: "한도 5,000만원을 받았습니다. 서류는 세 가지였어요." });
assert.equal(okPost.ok, true);
const noCategory = rules.validatePostInput({ title: "제목", content: "내용이 열 자는 넘습니다 정말로" });
assert.equal(noCategory.ok, false);
const shortTitle = rules.validatePostInput({ category: "review", title: "한", content: "내용이 열 자는 넘습니다 정말로" });
assert.equal(shortTitle.ok, false, "제목 2자 미만");
const longContent = rules.validatePostInput({ category: "review", title: "제목입니다", content: "가".repeat(6000) });
assert.equal(longContent.ok, false);
const suggestionInput = rules.validatePostInput({
  category: "suggestion",
  title: "한도가 틀렸어요",
  content: "공고문에는 5,000만원인데 화면에는 3,000만원으로 나옵니다.",
  tipOutcome: "승인", // 건의·제보에는 결과 칸을 붙이지 않는다
});
assert.equal(suggestionInput.ok, true);
assert.equal(suggestionInput.value.tipOutcome, null);

assert.equal(rules.validateCommentInput({ content: "고맙습니다" }).ok, true);
assert.equal(rules.validateCommentInput({ content: "한" }).ok, false);

// ── 주소 값 해석 ────────────────────────────────────────────────
assert.deepEqual(rules.parseWriteIntent("?write=1&program_id=bizinfo%3APBLN_000000000128155&name=%ED%95%9C%EB%8F%84"), {
  write: true,
  programId: "bizinfo:PBLN_000000000128155",
  programName: "한도",
});
assert.equal(rules.parseWriteIntent("?write=1&program_id=evil' or 1=1").programId, null, "모양이 아닌 id 는 버린다");
assert.equal(rules.parseWriteIntent("").write, false);
assert.equal(rules.parseCategoryParam("?category=suggestion"), "suggestion");
assert.equal(rules.parseCategoryParam("?category=question"), null);
assert.equal(rules.isProgramId("bizinfo:PBLN_000000000128155"), true);
assert.equal(rules.isProgramId("3f0d4c1e-1111-2222-3333-444455556666"), true);

// ── 날짜·UUID ───────────────────────────────────────────────────
assert.equal(rules.shortDate("2026-11-30T05:00:00Z"), "2026.11.30");
assert.equal(rules.shortDate(null), "");
assert.equal(rules.isUuid("3f0d4c1e-1111-2222-3333-444455556666"), true);
assert.equal(rules.isUuid("bizinfo:PBLN_1"), false);

// ── 표 없음·범위 오류 판정 ──────────────────────────────────────
assert.equal(rules.isMissingTable({ code: "42P01" }), true);
assert.equal(rules.isMissingTable({ message: "relation \"biz_community_posts\" does not exist" }), true);
assert.equal(rules.isMissingTable(null), false);
assert.equal(rules.isEmptyRange(20, 20), true);
assert.equal(rules.isEmptyRange(0, 20), false);
assert.equal(rules.isRangeNotSatisfiable({ code: "PGRST103" }), true);

// ── 미리보기 ───────────────────────────────────────────────────
const ex = rules.excerpt("첫 줄입니다.\n\n둘째 줄입니다.\n셋째 줄입니다.");
assert.equal(ex.text, "첫 줄입니다.\n둘째 줄입니다.");
assert.equal(ex.truncated, true);

// ── 웹 후기 글은 '웹 후기' 로 표시한다 — 회원이 쓴 글처럼 보이게 하지 않는다 (2026-11-30) ──
assert.equal(rules.DISPLAY_AUTHOR, "익명");
assert.equal(rules.WEB_REVIEW_AUTHOR, "웹 후기");
assert.equal(rules.isWebReview("web_summary"), true);
assert.equal(rules.isWebReview("member"), false);
assert.equal(rules.isWebReview(null), false, "source_type 칸이 없는 옛 DB 는 회원 글");
assert.equal(rules.authorOf("web_summary"), "웹 후기");
assert.equal(rules.authorOf("member"), "익명");
assert.equal(rules.authorOf(undefined), "익명");

// 화면·라이브러리가 같은 라벨을 쓴다 (파일 내용으로 확인 — 화면 번들이 없어도 검사한다)
const fs = require("node:fs");
const path = require("node:path");
const read = (rel) => fs.readFileSync(path.join(__dirname, "..", rel), "utf8");
const communityLib = read("lib/community.ts");
assert.ok(/author: authorOf\(row\.source_type\)/.test(communityLib), "글 목록·상세가 웹 후기 라벨을 쓴다");
const reviewsSection = read("components/CommunityProgramReviews.tsx");
assert.ok(/isWebReview\(post\.sourceType\)/.test(reviewsSection), "회원 후기 칸은 웹 후기 글을 뺀다");
const detailView = read("components/CommunityPostView.tsx");
assert.ok(/post\.sourceType === "web_summary"/.test(detailView) && /웹에 공개된 신청 후기를 정리한 글/.test(detailView), "글 상세에 웹 후기 안내 한 줄");
const postPage = read("app/community/[id]/page.tsx");
assert.ok(/post\.sourceType === "web_summary"/.test(postPage) && /"@type": "Organization"/.test(postPage), "웹 후기 글의 JSON-LD 작성자는 사이트");
const programReviews = read("components/ProgramReviews.tsx");
assert.ok(/웹 후기 · /.test(programReviews) && !/익명 · /.test(programReviews), "상세 후기 칸도 '웹 후기' 로 적는다");
assert.ok(/review\.headline/.test(programReviews), "후기 제목(headline)을 보여 준다");
assert.equal(/href=\{review\.url\}|href=\{r\.url\}/.test(programReviews), false, "원문 링크는 싣지 않는다");

console.log("community-rules.test.cjs 통과");
