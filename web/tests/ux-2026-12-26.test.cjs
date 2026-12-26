// 비즈모아 2026-12-26 점검에서 고친 것 (node tests/ux-2026-12-26.test.cjs)
//   · 128373 발췌 첫 문단(762자) 누락 — 표 머리글이 붙어 `|` 가 든 줄을 통째로 버리지 않고 문장부만 살린다
//     (같은 줄이 번호·날짜 때문에 목차 줄로도 오인됐다 — 문장 끝이 있으면 목차가 아니다)
//   · 128085 원 공고 ↔ 128526 수정 공고 — 수정 공고 안내·중복 연결 (아래 2번)
const assert = require("node:assert/strict");
const { load } = require("./_load.cjs");

const programs = load("programs");

const withText = (attachment_text, name = "[제주] 2027년 어업기반정비사업(양식어장자동화시설장비지원) 대상자 모집 공고") => ({
  id: "bizinfo:PBLN_000000000128373",
  name,
  attachment_text,
});

// ── 1) 128373 — 표 머리글·번호·날짜가 한 줄로 붙은 첫 문단 ─────────────────
const first = [
  "[2.★2027년 어업기반정비사업(양식어장자동화시설장비지원) 대상자 모집 공고(261211).hwpx]",
  "제주특별자치도 공고 제2026-3806호",
  "2027년 어업기반정비사업(양식어장자동화시설장비지원) 대상자 모집 공고 「제주특별자치도 지방보조금 관리 조례」 제14조제1항에 의하여 2027년 어업기반정비사업 대상자 공모계획을 다음과 같이 공고합니다. 2026년 12월 11일 제주특별자치도지사 1. 신청자격 ○ 공고일 현재 양식업의 면허 및 허가를 받은 자 2. 지원 대상 사업 연번 | 사업명 | 지원규모 | 사업추진 기간 | 접수ㆍ문의처",
  "1 | 어업기반정비 (양식어장자동화시설장비지원) | 1,303,750천원 (보조 1,043,000, 자담 260,750) | 2027. 1월~12월 | 수산정책과 (710-3233)",
  "○ 신청서류 - 지방보조금 지원신청서(서식 1), 사업계획서(서식 2) 각 1부 - 세부내역이 포함된 견적서 1부",
].join("\n");
const q = programs.excerpt(withText(first), 3);
assert.ok(
  q.some((line) => line.startsWith("2027년 어업기반정비사업") && line.includes("공고합니다")),
  "첫 문단은 `|` 앞까지 살아남는다: " + JSON.stringify(q.map((s) => s.slice(0, 40))),
);
assert.ok(!q.some((line) => line.includes("|")), "표 토막은 여전히 뺀다");
assert.ok(!q.some((line) => line.startsWith("1 |")), "표 행은 뺀다");
assert.ok(q.some((line) => line.includes("지방보조금 지원신청서")), "다음 문단은 그대로");

// 파이프 있는 짧은 토막은 예전처럼 버린다 (표 행)
assert.deepEqual(programs.excerpt(withText("수출물류비 | 지원가능 | 500만원\n지원 한도는 기업당 연간 500만원이며 자부담 20% 가 있습니다."), 4).length, 1);

// 목차 한 줄(문장 끝 없음)은 여전히 목차로 뺀다 — 128470 회귀
const toc470 =
  "< 목 차 > 1. 사업개요 1-1. 사업목적 1-2. 지원대상분야 1-3. 사업비 지원 규모 및 기간 " +
  "2. 사업추진체계 3. 과제 연구개발비 지원기준 및 기술료 징수기준 4. 지원내용 5. 단계별 수행결과물 " +
  "6. 신청방법 및 평가기준 7. 근거법령 및 준용규정 8. 추진일정 9. 유의사항 10. 문의처 [별첨1] 청년인력 고용 지원제도 세부 안내자료";
const qToc = programs.excerpt(withText([toc470, "이 사업은 수출기업의 통상 애로 해소를 지원합니다."].join("\n"), "공고"), 6);
assert.ok(!qToc.some((line) => line.includes("목 차") || line.includes("1-1. 사업목적")), "목차 한 줄은 뺀다");

console.log("ux-2026-12-26: ok");

// ── 2) "128085 ↔ 128526" 수정·재공고 연결 (lib/amendments.ts) ──────────
const amendments = load("amendments");
const seedRows = require("../data/programs.json");
assert.equal(
  amendments.baseNoticeName("2027년 스마트공장 구축지원사업 모집 수정 공고"),
  amendments.baseNoticeName("2027년 스마트공장 구축지원사업 모집 공고"),
  "수정 공고와 원 공고는 같은 사업명으로 본다",
);
assert.notEqual(
  amendments.baseNoticeName("[경기] 2027년 (예비)마을기업 지정계획 수정 공고"),
  amendments.baseNoticeName("[충남] 2027년 (예비)마을기업 지정계획 공고"),
  "지역이 다르면 수정 공고 짝이 아니다",
);
const map = amendments.amendmentMap(seedRows);
const idOf = (num) => seedRows.find((r) => r.id.includes(num)).id;
assert.equal(map.get(idOf("128085"))?.id, idOf("128526"), "128085 → 128526 수정 공고");
assert.equal(map.get(idOf("128291"))?.id, idOf("128490"), "128291 → 128490 재공고");
assert.equal(map.get(idOf("128378")), undefined, "지역만 같은 다른 사업은 연결하지 않는다");
assert.equal(map.get(idOf("128526")), undefined, "수정 공고 자신은 원 공고로 연결하지 않는다");
// DB·SQL 이 guide.superseded_by 를 넣어 두면 제목과 상관없이 그 연결을 쓴다
assert.deepEqual(
  amendments.amendmentOf({ id: "bizinfo:X", guide: { superseded_by: idOf("128526") } }, seedRows),
  { id: idOf("128526"), name: seedRows.find((r) => r.id === idOf("128526")).name },
);
// 목록 카드에도 ‘수정 공고 있음’ 배지가 붙는다
const cards = load("program-list").CARD_ITEMS;
assert.equal(cards.find((c) => c.id === idOf("128085"))?.superseded, true, "128085 카드에 수정 공고 배지");
assert.notEqual(cards.find((c) => c.id === idOf("128526"))?.superseded, true);
// ── 3) HTML 엣지 캐시 TTL 24시간 (교원·공공임대와 통일) ─────────────────────
(async () => {
  const { pathToFileURL } = require("node:url");
  const rules = await import(pathToFileURL(require("node:path").join(__dirname, "..", "edge-cache-rules.mjs")).href);
  assert.equal(rules.HTML_TTL, 86400, "HTML 엣지 TTL 은 edu·home 과 같은 24시간");
  console.log("ux-2026-12-26 cache: ok");
})();
