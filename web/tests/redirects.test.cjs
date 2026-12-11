// lib/redirects.ts — 옛 주소(/login·/search) 정리 (node tests/redirects.test.cjs)
//
// 2026-12-11 점검: `/login`·`/search` 가 404 였다(색인·외부 링크 유입 손실).
const assert = require('node:assert/strict');
const { load } = require('./_load.cjs');

const R = load('redirects');

assert.equal(R.loginRedirectPath(''), '/auth/login');
assert.equal(R.loginRedirectPath('?callbackUrl=/mypage'), '/auth/login?callbackUrl=%2Fmypage');
assert.equal(R.loginRedirectPath('?callbackURL=/me'), '/auth/login?callbackUrl=%2Fme', '옛 표기(callbackURL)도 받는다');
assert.equal(R.loginRedirectPath('?callbackUrl='), '/auth/login');

assert.equal(R.searchRedirectPath('?q=운전자금'), '/?q=%EC%9A%B4%EC%A0%84%EC%9E%90%EA%B8%88');
assert.equal(R.searchRedirectPath('?page=2&q=수출'), '/?q=%EC%88%98%EC%B6%9C', 'q 만 넘긴다');
assert.equal(R.searchRedirectPath(''), '/');
assert.equal(R.searchRedirectPath('?q=%20'), '/', '공백만 있으면 홈');

console.log('redirects: ok');
