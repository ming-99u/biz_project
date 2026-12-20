// lib/admin-stats.ts — 운영자 홈(/admin) 숫자 세기 (node tests/admin-stats.test.cjs)
// 상태는 오늘 날짜로 다시 계산한다(DB status 칸이 아니라) — 화면과 같은 규칙인지 여기서 고정한다.
const assert = require('node:assert/strict');
const { load } = require('./_load.cjs');
const { summarizePrograms, categoryHref, UNCATEGORIZED } = load('admin-stats');

const row = (over) => ({
  id: over.id ?? 'bizinfo:PBLN_1',
  name: over.name ?? '공고',
  summary: over.summary ?? null,
  category: over.category ?? '금융',
  apply_start: over.apply_start ?? null,
  apply_end: over.apply_end ?? null,
  status: over.status ?? null,
  views: 0,
  attachments: over.attachments ?? [],
  attachment_summary: over.attachment_summary ?? '',
  limit_text: over.limit_text ?? '',
  refined_at: over.refined_at ?? null,
  updated_at: null,
});

const today = '2026-12-02';
const rows = [
  row({ id: 'a', apply_end: '2026-12-20' }), // 여유 있음 → open
  row({ id: 'b', apply_end: '2026-12-05' }), // 3일 남음 → soon
  row({ id: 'c', apply_end: '2026-11-30' }), // 지남 → closed
  row({ id: 'd' }), // 마감일·시작일 없음 → unknown
  row({ id: 'e', apply_start: '2026-12-01' }), // 시작일만 있음 → open
  row({ id: 'f', category: '', attachments: [{ name: 'a.hwp', url: 'https://x/a.hwp' }], applied: true, limit_text: '최대 1,000만원', refined_at: '2026-12-02T00:10:00Z' }),
  row({ id: 'g', category: '경영', attachment_summary: '요약만 있음' }),
  row({ id: 'h', category: '금융', apply_end: '2026-12-09' }), // 7일 남음(경계) → soon
];

const s = summarizePrograms(rows, today);
assert.equal(s.total, 8, '전체');
assert.equal(s.open, 2, '접수중');
assert.equal(s.soon, 2, '마감임박(7일 경계 포함)');
assert.equal(s.closed, 1, '마감');
assert.equal(s.unknown, 3, '기간 확인 (마감일·시작일 둘 다 없는 공고 — d·f·g)');
assert.equal(s.open + s.soon + s.closed + s.unknown, s.total, '상태 합 = 전체');
assert.equal(s.withAttachment, 1, '첨부 있음(빈 배열은 세지 않는다)');
assert.equal(s.withGuide, 2, '해설 = refined_at 또는 attachment_summary');
assert.equal(s.withLimit, 1, '한도 문구');

// 분야별 — 빈 분야는 (미분류), 많은 분야부터
assert.equal(s.byCategory['금융'], 6);
assert.equal(s.byCategory['경영'], 1);
assert.equal(s.byCategory[UNCATEGORIZED], 1);
assert.equal(Object.keys(s.byCategory).length, 3, '분야 가지 수');
assert.equal(Object.keys(s.byCategory)[0], '금융', '가장 많은 분야가 처음');

// 빈 목록은 0으로 (화면이 NaN·undefined 를 그리지 않게)
const empty = summarizePrograms([], today);
assert.equal(empty.total, 0);
assert.deepEqual(Object.keys(empty.byCategory), []);

// 마감일 없는 공고 — 저장된 status 로 '상시 접수'·'선착순'을 가른다 (2026-12-12)
const stored = summarizePrograms(
  [
    row({ id: 'i', status: 'firstcome' }), // 선착순·예산 소진 시까지 → firstcome
    row({ id: 'j', status: 'always' }), // 상시 접수 → always
    row({ id: 'k', status: 'firstcome', apply_end: '2026-12-05' }), // 마감일이 있으면 날짜가 이긴다 → soon
    row({ id: 'l', status: 'open' }), // 날짜도 상태도 애매 → unknown
  ],
  today,
);
assert.equal(stored.firstcome, 1, '저장된 firstcome 을 넘겨야 선착순이 0 이 아니다');
assert.equal(stored.always, 1, '상시 접수');
assert.equal(stored.soon, 1, '마감일이 있으면 날짜로 센다');
assert.equal(stored.unknown, 1, '기간을 알 수 없는 공고');

// 2026-12-20: summary 의 '소진 시까지'·'상시 모집'을 읽어야 목록과 같은 선착순·기간확인이 된다
// (admin-overview 가 PROGRAM_COLUMNS 에서 summary 를 빼먹어 선착순 19↔21·기간확인 56↔53 이 어긋났다)
const withSummary = summarizePrograms(
  [
    row({ id: 'm', status: 'unknown', summary: '예산 소진 시까지 충원 시 마감' }),
    row({ id: 'n', status: 'unknown', summary: '상시 모집합니다' }),
    row({ id: 'o', status: 'unknown', summary: '기간 안내 없음' }),
  ],
  today,
);
assert.equal(withSummary.firstcome, 1, '요약의 "소진 시까지"를 선착순으로 센다');
assert.equal(withSummary.always, 1, '요약의 "상시 모집"을 상시로 센다');
assert.equal(withSummary.unknown, 1, '해당 없는 글은 기간 확인');

// 분야 링크 — (미분류)는 필터 링크가 없다
assert.equal(categoryHref('금융'), '/programs?category=%EA%B8%88%EC%9C%B5');
assert.equal(categoryHref(UNCATEGORIZED), '/programs');

console.log('admin-stats.test 통과');
