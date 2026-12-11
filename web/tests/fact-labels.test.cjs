// lib/fact-labels.ts — '금리'·'한도' 칸 라벨 (node tests/fact-labels.test.cjs)
//
// 2026-12-11 점검: 대출이 아닌 지원사업에도 `금리 | 사업비의 60%`, `한도 | 점포 입점 자격 + 임차료 지원`
// 처럼 칸 이름과 값의 뜻이 어긋났다. 값의 생김새로 라벨을 바꾸고, 원문 문구는 그대로 둔다.
const assert = require('node:assert/strict');
const { load } = require('./_load.cjs');

const F = load('fact-labels');

// ── 진짜 금리는 '금리' ────────────────────────────────────────
assert.deepEqual(F.rateFact('연 3.2% 고정'), { label: '금리', value: '연 3.2% 고정' });
assert.deepEqual(F.rateFact('연 4.12% 변동(기준금리+가산)'), { label: '금리', value: '연 4.12% 변동(기준금리+가산)' });
assert.deepEqual(F.rateFact('연 2.0%'), { label: '금리', value: '연 2.0%' });

// ── 지원비율은 '지원 비율' (128223·127733 실제 값) ─────────────
assert.deepEqual(F.rateFact('사업비의 60%(나머지 40% 자부담)'), {
  label: '지원 비율',
  value: '사업비의 60%(나머지 40% 자부담)',
});
assert.equal(F.rateFact('정산 시 집행액의 80%(계획서는 도비 90%)').label, '지원 비율');

// ── 비율도 금리도 아니면 '지원 조건' ───────────────────────────
assert.equal(F.rateFact('점포 입점 자격 + 임차료 지원').label, '지원 조건');
assert.equal(F.rateFact(''), null);
assert.equal(F.rateFact(null), null);

// ── 지원 금액 vs 지원 내용 ───────────────────────────────────
assert.deepEqual(F.amountFact('1,000만원'), { label: '지원 금액', value: '1,000만원' });
assert.deepEqual(F.amountFact('최대 3억원'), { label: '지원 금액', value: '최대 3억원' });
assert.equal(F.amountFact('점포 입점 자격 + 임차료 지원(수도·전기 시설 구비)').label, '지원 내용');
assert.equal(F.amountFact('사업비의 60%(나머지 40% 자부담)').label, '지원 비율');
assert.equal(F.amountFact(''), null);

// ── 목록 배지 ───────────────────────────────────────────────
assert.equal(F.limitBadge('1,000만원'), '한도 1,000만원');
assert.equal(F.limitBadge('사업비의 60%'), '지원 사업비의 60%');
assert.equal(F.limitBadge('점포 입점 자격 + 임차료 지원(수도·전기 시설 구비)'), '지원 내용 점포 입점 자격 + 임차료 지원(수도·전기…');
assert.equal(F.limitBadge(''), null);
assert.equal(F.limitBadge(null), null);

// 헷갈리는 경계 — '5천만원 이내'는 금액, '60% 이내'는 비율
assert.equal(F.isAmountText('5천만원 이내'), true);
assert.equal(F.isAmountText('60% 이내'), false);
assert.equal(F.isRateText('60% 이내'), true);
assert.equal(F.isLoanRate('우대금리 최대 1.0%p'), true, '%p 도 금리다');

console.log('fact-labels: ok');
