// 비교 가이드(/compare) — 글 4편의 모양과 숫자가 기준값에서 오는지.
const assert = require("node:assert/strict");
const { load } = require("./_load.cjs");

const compare = load("compare");

const ctx = {
  quarterLabel: "2026년 4분기",
  baseRate: 4.12,
  refinanceRate: 4.5,
  refinanceYear: 2026,
  generalRate: 4.72,
  generalLimitManwon: 7000,
  innovationRate: 4.52,
  creditWeakRate: 5.72,
  directRate: 4.52,
  agencyRate: 4.72,
  companyLimitWorking: "5억원",
  graceYears: 2,
  termYears: 5,
  splitPercent: 70,
  splitIntervalMonths: 3,
  checkedAt: "2026-11-27",
};

const guides = compare.compareGuides(ctx);
assert.equal(guides.length, 4);
assert.deepEqual(guides.map((g) => g.slug), [...compare.COMPARE_SLUGS]);
assert.equal(new Set(guides.map((g) => g.slug)).size, 4);

// 직접대출 vs 대리대출 — 2026-12-07 추가된 네 번째 글. 숫자는 넘겨받은 기준값을 쓴다.
const channel = compare.findGuide("direct-vs-agency-loan", ctx);
assert.ok(channel, "직접/대리대출 비교글이 있어야 한다");
assert.ok(channel.title.includes("4.52%") && channel.title.includes("4.72%"), "두 방식의 금리가 제목에 반영");
assert.ok(channel.rows.some((row) => row.label === "돈이 나오는 곳"), "누가 대출을 실행하는지 비교한다");
assert.ok(channel.faq.some((f) => f.q.includes("대리대출")));
const channel2 = compare.findGuide("direct-vs-agency-loan", { ...ctx, directRate: 3.9 });
assert.ok(channel2.title.includes("3.9%"), "기준값이 바뀌면 직접대출 금리도 바뀐다");

for (const guide of guides) {
  assert.ok(guide.title.length > 10, `${guide.slug}: 제목`);
  assert.ok(guide.description.length > 40, `${guide.slug}: 설명`);
  assert.ok(guide.rows.length >= 5, `${guide.slug}: 비교표 행`);
  assert.ok(guide.sections.length >= 3, `${guide.slug}: 본문 구획`);
  assert.ok(guide.faq.length >= 3, `${guide.slug}: FAQ`);
  assert.ok(guide.links.length >= 2, `${guide.slug}: 계산기 링크`);
  // 원문 기호·상투 문구가 남지 않았는지
  const all = JSON.stringify(guide);
  assert.ok(!/[☞※ㅇ□]/.test(all), `${guide.slug}: 원문 기호가 남았습니다`);
  // 표의 숫자는 비어 있으면 안 된다
  for (const section of guide.sections) {
    if (!section.table) continue;
    for (const row of section.table.rows) {
      assert.equal(row.length, section.table.head.length, `${guide.slug}: 표 열 수`);
      for (const cell of row) assert.ok(cell && cell.length > 0);
    }
  }
}

// 숫자는 넘겨받은 기준값을 쓴다(글에 손으로 박지 않는다)
const refinance = compare.findGuide("policy-vs-bank-refinance", ctx);
assert.ok(refinance.title.includes("4.5%"), "대환 금리가 글 제목에 반영");
assert.ok(refinance.description.includes("4.5%"), "대환 금리가 설명에 반영");
assert.ok(refinance.title.includes("4.5%"));
const other = compare.findGuide("policy-vs-bank-refinance", { ...ctx, refinanceRate: 3.9 });
assert.ok(other.title.includes("3.9%"), "기준값이 바뀌면 글 숫자도 바뀐다");
assert.equal(compare.findGuide("없는-글", ctx), undefined);

// 대환 예시표 — 수수료를 넣으면 회수 기간이 나온다
const table = refinance.sections.find((section) => section.table).table;
assert.equal(table.rows.length, 3);
assert.ok(table.rows.every((row) => row[5].includes("개월") || row[5].includes("어려움")));

console.log("compare.test 통과");
