// lib/page-type.ts — GA4 page_type 구분 (node tests/page-type.test.cjs)
// 화면 이동마다 이 값이 page_view 이벤트에 붙고, /admin/analytics 「페이지 유형별 페이지뷰」가 이 이름으로 묶인다.
const assert = require('node:assert/strict');
const { load } = require('./_load.cjs');
const { pageType, PAGE_TYPE_LABEL } = load('page-type');

const cases = {
  '/': 'home',
  // 상세가 목록보다 먼저 — /programs/:id, /programs/:id/download
  '/programs': 'programs',
  '/programs/bizinfo:PBLN_000000000128155': 'detail',
  '/programs/bizinfo:PBLN_000000000128155/download': 'detail',
  '/funds': 'funds',
  '/calculator': 'calculator',
  '/calculator/repay': 'calculator',
  '/calculator/refinance': 'calculator',
  '/me': 'selfcheck',
  '/compare': 'compare',
  '/compare/repay-vs-refinance': 'compare',
  '/community': 'community',
  '/community/6f1a7c1e-1111-2222-3333-444455556666': 'community',
  '/about': 'trust',
  '/contact': 'trust',
  '/terms': 'trust',
  '/privacy': 'trust',
  '/mypage': 'account',
  '/auth/login': 'account',
  '/admin': 'account',
  '/admin/analytics': 'account',
  // 모르는 주소·빈 값
  '/rss.xml': 'other',
  '/manifest.webmanifest': 'other',
  '': 'home',
};

for (const [path, want] of Object.entries(cases)) assert.equal(pageType(path), want, `${path || '(빈 값)'} → ${want}`);

// 화면에 보여 줄 이름이 모든 유형에 있어야 한다 — 빠지면 /admin/analytics 에 영문 키가 그대로 나온다
for (const type of Object.keys(PAGE_TYPE_LABEL)) assert.ok(PAGE_TYPE_LABEL[type], `${type} 라벨 없음`);

console.log('page-type.test 통과');
