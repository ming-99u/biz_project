// 지원사업 공고 데이터·필터 — 커밋된 스냅샷이 화면이 기대하는 모양인지.
const assert = require("node:assert/strict");
const { load } = require("./_load.cjs");

const programs = load("programs");

(async () => {
  const all = await programs.getPrograms();
  // 2026-12-04: 소상공인과 무관한 공고(농림·어업·데이터센터 등)를 목록에서 빼기 시작했다.
  // 스냅샷 118건 중 29건이 빠져 89건 — 기준을 "80건 이상"으로 낮추고, 아래에서 실제로 걸러졌는지 확인한다.
  // 2026-12-07: 새 공고는 AI 가 쓴 뒤에만 공개 스냅샷에 들어온다(docs/ai-refine.md) — 공개 건수는 AI 가공 속도에 따라
  // 줄 수 있다. 수집이 멀쩡한지는 수집분(queue.json) 건수로 보고, 공개 스냅샷은 비지 않았는지만 본다.
  const collected = require("../data/queue.json");
  assert.ok(collected.length >= 80, `수집분이 ${collected.length}건뿐 — 수집(collect)을 확인하세요`);
  assert.ok(all.length >= 1, "공개 스냅샷이 비었다 — AI 2차 가공이 밀렸는지 확인하세요(docs/ai-refine.md)");

  // 소상공인 무관 공고는 목록에 남지 않는다(2026-12-04 선별 규칙)
  const offTopic = all.filter((p) => /유기질비료|청년어촌|수산자원|유기농업자재|스마트팜|AI데이터센터/.test(p.name));
  assert.equal(offTopic.length, 0, `소상공인 무관 공고가 목록에 남았다: ${offTopic.map((p) => p.name).join(", ")}`);

  // 필수 필드와 타입
  for (const program of all) {
    assert.ok(program.id.includes(":"), `${program.id}: id 는 '출처:원문ID'`);
    assert.ok(program.name && program.name.length > 2, `${program.id}: 이름`);
    assert.ok(program.url.startsWith("https://"), `${program.id}: 원문 URL`);
    assert.ok(["bizinfo", "kstartup"].includes(program.source), `${program.id}: 출처`);
    assert.ok(typeof program.views === "number");
    assert.ok(Array.isArray(program.hashtags));
    assert.ok(Array.isArray(program.attachments));
    assert.ok(!/<[a-z/][^>]*>/i.test(program.summary), `${program.id}: 요약에 HTML 태그가 남으면 안 된다`);
    for (const key of ["apply_start", "apply_end"]) {
      if (program[key] !== null) assert.match(program[key], /^\d{4}-\d{2}-\d{2}$/, `${program.id}: ${key}`);
    }
  }

  assert.equal(new Set(all.map((p) => p.id)).size, all.length, "공고 id 는 유일해야 한다");

  // 첨부·2차 가공 필드 — 있으면 모양이 맞아야 한다(없는 공고도 정상)
  for (const program of all) {
    if (program.attachment_text !== undefined) assert.equal(typeof program.attachment_text, "string");
    if (program.attachment_meta !== undefined) assert.ok(Array.isArray(program.attachment_meta), `${program.id}: attachment_meta`);
    if (program.documents !== undefined) assert.ok(Array.isArray(program.documents), `${program.id}: documents`);
    if (program.guide) {
      assert.equal(typeof program.guide, "object");
      for (const key of ["targets", "exclusions", "documents", "pitfalls", "missing"]) {
        if (program.guide[key] !== undefined) assert.ok(Array.isArray(program.guide[key]), `${program.id}: guide.${key}`);
      }
    }
  }

  // 해설 읽기 — guide 가 없으면 컬럼에서, 둘 다 없으면 null
  // 스냅샷은 파일 상한(1.2MB) 때문에 해설을 덜어 냈을 수 있다(ai_refine.trim_snapshot, 2026-12-09) — 그때는 견본으로 본다
  const withGuide =
    all.find((p) => p.guide && (p.guide.limit_text || (p.guide.documents || []).length)) ||
    { id: "x:g", name: "해설 견본", guide: { limit_text: "1억원" } };
  assert.ok(programs.guideOf(withGuide));
  assert.equal(programs.guideOf({ id: "x:y", name: "빈 공고" }), null);
  const columnsOnly = programs.guideOf({ id: "x:y", name: "컬럼만", limit_text: "1억원" });
  assert.equal(columnsOnly.limit_text, "1억원");

  // 공고문 발췌 — 첨부 본문이 있으면 문단 몇 줄 (2026-12-25: 문서 전체가 뒤섞인 PDF 는 발췌를 보여 주지 않는다)
  const withText = all.find((p) => (p.attachment_text || "").length > 200 && !programs.looksScrambledDocument(p.attachment_text));
  if (withText) assert.ok(programs.excerpt(withText, 2).length > 0, "발췌가 있어야 한다");
  const scrambledText = all.find((p) => (p.attachment_text || "").length > 200 && programs.looksScrambledDocument(p.attachment_text));
  if (scrambledText) assert.deepEqual(programs.excerpt(scrambledText, 2), [], "뒤섞인 PDF 는 발췌를 숨긴다");
  assert.deepEqual(programs.excerpt({ id: "x:y", name: "없음" }), []);

  // 기본 정렬 — 마감임박순(2026-12-03 통일). 조회수 순은 sortPrograms("views") 로 따로 확인한다
  const dated = all.filter((p) => p.apply_end);
  for (let i = 1; i < dated.length; i += 1) {
    assert.ok(dated[i - 1].apply_end <= dated[i].apply_end, "기본 정렬은 마감일 오름차순이어야 한다");
  }
  if (dated.length > 0) {
    const firstAlways = all.findIndex((p) => !p.apply_end);
    if (firstAlways >= 0) {
      assert.ok(all.slice(firstAlways).every((p) => !p.apply_end), "상시·기간 미상은 맨 뒤");
    }
  }
  const byViews = programs.sortPrograms(all, "views");
  for (let i = 1; i < byViews.length; i += 1) {
    assert.ok(byViews[i - 1].views >= byViews[i].views, "인기순은 조회수 내림차순이어야 한다");
  }

  // 상세 찾기
  const first = all[0];
  assert.ok(await programs.getProgram(first.id), "id 로 상세를 찾는다");
  assert.ok(await programs.getProgram(first.source_id), "원문 ID 로도 찾는다");
  assert.equal(await programs.getProgram("없는공고:123"), undefined);

  // 분야 필터
  const category = all[0].category;
  const byCategory = programs.filterPrograms(all, { category }, "2026-11-27");
  assert.ok(byCategory.length > 0);
  assert.ok(byCategory.every((p) => p.category === category));

  // 지역 필터 — '전국' 은 정확히 전국만
  const national = programs.filterPrograms(all, { region: "전국" }, "2026-11-27");
  assert.ok(national.every((p) => p.region === "전국"));

  // 검색어
  const keyword = first.name.slice(0, 4);
  const searched = programs.filterPrograms(all, { q: keyword }, "2026-11-27");
  assert.ok(searched.length > 0, `'${keyword}' 검색 결과가 있어야 한다`);

  // 상태 필터
  const openOnly = programs.filterPrograms(all, { status: "open" }, "2026-11-27");
  assert.ok(openOnly.every((p) => programs.statusOf(p, "2026-11-27") === "open"));

  // 마감된 공고는 기본 목록에서 빠지고, 상태=마감을 고르면 보인다 (2026-12-02)
  const samples = [
    { id: "a", name: "마감 공고", category: "금융", region: "전국", apply_start: "2026-10-01", apply_end: "2026-11-20", views: 1, hashtags: [], summary: "", provider: "", agency: "" },
    { id: "b", name: "접수중 공고", category: "금융", region: "전국", apply_start: "2026-11-01", apply_end: "2026-12-31", views: 2, hashtags: [], summary: "", provider: "", agency: "" },
  ];
  assert.deepEqual(programs.filterPrograms(samples, {}, "2026-11-27").map((p) => p.id), ["b"]);
  assert.deepEqual(programs.filterPrograms(samples, { status: "closed" }, "2026-11-27").map((p) => p.id), ["a"]);
  assert.deepEqual(programs.filterPrograms(samples, { status: "open" }, "2026-11-27").map((p) => p.id), ["b"]);

  // 상태 계산
  assert.equal(programs.statusOf({ apply_start: "2026-11-01", apply_end: "2026-12-31" }, "2026-11-27"), "open");
  assert.equal(programs.statusOf({ apply_start: "2026-11-01", apply_end: "2026-11-30" }, "2026-11-27"), "soon");
  assert.equal(programs.statusOf({ apply_start: "2026-10-01", apply_end: "2026-11-20" }, "2026-11-27"), "closed");
  assert.equal(programs.statusOf({ apply_start: null, apply_end: null }, "2026-11-27"), "unknown");
  assert.equal(programs.daysLeft("2026-11-30", "2026-11-27"), 3);
  assert.equal(programs.daysLeft(null), null);

  // 기간 문구
  assert.equal(programs.periodText({ apply_start: "2026-11-01", apply_end: "2026-11-30" }), "2026-11-01 ~ 2026-11-30");
  assert.match(programs.periodText({ apply_start: null, apply_end: null }), /기간 확인/);

  // 분야·지역 목록
  const facets = programs.facets(all);
  assert.ok(facets.categories.length >= 3);
  assert.equal(facets.regions[0], "전국", "지역 목록은 전국이 먼저");

  // 웹 후기(규칙 7항) — 화면에 쓸 후기만 골라낸다 (없는 공고도 정상)
  const review = {
    summary: "시설개선 자금을 신청했는데 서류 세 개만 내면 됐어요. 열흘쯤 뒤에 입금됐습니다.",
    headline: "서류 세 개, 열흘 만에 입금",
    site: "네이버 블로그",
    url: "https://blog.naver.com/example/1",
    date: "2026-11",
  };
  const kept = programs.reviewsOf({ reviews: [review] });
  assert.equal(kept.length, 1);
  assert.equal(kept[0].headline, "서류 세 개, 열흘 만에 입금");
  assert.equal(kept[0].site, "네이버 블로그", "사이트는 내부용으로만 남는다");
  // 옛 후기는 headline 이 없어도 보여 준다
  const old = { ...review, headline: undefined };
  assert.ok(!("headline" in programs.reviewsOf({ reviews: [old] })[0]));
  // 규격을 벗어난 후기는 화면에 안 나간다
  assert.deepEqual(programs.reviewsOf({ reviews: [{ ...review, summary: "가".repeat(701) }] }), []);
  assert.deepEqual(programs.reviewsOf({ reviews: [{ ...review, url: "http://blog.naver.com/x" }] }), []);
  assert.deepEqual(programs.reviewsOf({ reviews: [{ ...review, date: "2026년" }] }), []);
  assert.equal(programs.reviewsOf({ reviews: [review, { ...review }] }).length, 1, "같은 원문은 한 번");
  assert.deepEqual(programs.reviewsOf(null), []);
  // 스냅샷에 실린 공고들의 후기도 모양이 맞아야 한다
  for (const program of all) {
    if (program.guide?.reviews) assert.ok(Array.isArray(programs.reviewsOf(program.guide)));
  }

  console.log(`programs.test.cjs 통과 (${all.length}건)`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
