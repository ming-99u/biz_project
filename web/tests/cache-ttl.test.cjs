// 화면 캐시 주기(revalidate) vs DB fetch TTL 을 지킨다.
//
// 2026-12-03: 시간 갱신(ISR) 자체를 껐다(`revalidate = false`, docs/isr-cache.md).
// 복지모아(gov_project) 운영에서 ISR 화면이 캐시가 지난 뒤의 재생성을 요청 안에서 끝내지 못해
// (`This promise was created by a request that has since ended`) 간헐 500/503 이 났다.
// 같은 구조(Next.js 16 + @opennextjs/cloudflare, Workers 무료 CPU 10ms)를 쓰는 비즈모아도 같은
// 방식으로 맞췄다. 여기서는 **숫자 revalidate 가 다시 들어오지 않는지**를 지킨다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const web = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(web, p), 'utf8');
/** 주석은 빼고 본다 — "5분(REVIEW_REVALIDATE)은 쓰면 안 된다" 설명이 걸리지 않게 */
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

// 1) 상수 — 공고는 배포 전까지(사실상 무기한), 후기·게시판 API 는 5분
const supabase = read('lib/supabase.ts');
const publicTtl = Number((supabase.match(/export const PUBLIC_REVALIDATE = (\d+);/) || [])[1]);
const reviewTtl = Number((supabase.match(/export const REVIEW_REVALIDATE = (\d+);/) || [])[1]);
assert.ok(publicTtl >= 86400, 'PUBLIC_REVALIDATE 는 배포 주기보다 길어야 한다 — 짧으면 STALE 재생성이 CPU 10ms 를 넘겨 500 이 된다');
assert.equal(publicTtl, 31536000, 'PUBLIC_REVALIDATE 는 365일(배포 전까지)이어야 한다');
assert.equal(reviewTtl, 300, 'REVIEW_REVALIDATE 는 300 이어야 한다(후기 5분)');
assert.match(supabase, /export function publicDb\(revalidate: number = PUBLIC_REVALIDATE\)/, 'publicDb(revalidate = PUBLIC_REVALIDATE)');

// 2) 숫자 revalidate 는 다시 들어오지 않는다 — 화면·라우트 전부 revalidate = false
const pages = [];
(function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules' || name === '.next' || name.startsWith('.')) continue;
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full);
    else if (/(page|layout|route)\.tsx?$/.test(name)) pages.push(path.relative(web, full));
  }
})(path.join(web, 'app'));
const numeric = pages.filter((f) => /export const revalidate = \d+/.test(read(f)));
assert.deepEqual(numeric, [], `화면·라우트는 revalidate = false 여야 한다(docs/isr-cache.md): ${numeric.join(', ')}`);

// 2-1) 공고 DB fetch 도 배포 전까지 — 짧은 TTL(600초)이 섞이면 페이지 캐시가 그쪽으로 깎인다
const programs = read('lib/programs.ts');
assert.doesNotMatch(code(programs), /next: \{ revalidate: \d+ \}/, '공고 fetch TTL 은 PUBLIC_REVALIDATE 를 쓴다(짧은 숫자 TTL 금지)');
assert.match(programs, /next: \{ revalidate: PUBLIC_REVALIDATE \}/, '공고 fetch TTL 은 PUBLIC_REVALIDATE');

// 2-2) 게시판 화면(ISR)은 배포 때 그림 — 5분 fetch TTL 로 페이지 캐시가 깎이지 않게 viewer.revalidate 를 넘긴다
for (const p of ['app/community/page.tsx', 'app/community/[id]/page.tsx']) {
  assert.match(read(p), /revalidate: PUBLIC_REVALIDATE/, `${p} 는 서버 렌더에 PUBLIC_REVALIDATE 를 넘겨야 한다`);
}

// 3) 후기·게시판 공개 읽기는 기본 5분 — 화면 렌더는 viewer.revalidate 로 길게
const community = read('lib/community.ts');
assert.match(community, /viewer\.fresh \? db\(\) : publicDb\(viewer\.revalidate \?\? REVIEW_REVALIDATE\)/, '게시판 공개 읽기는 기본 5분 캐시(화면 렌더는 viewer.revalidate 로 길게)');
assert.match(community, /publicDb\(opts\.revalidate \?\? REVIEW_REVALIDATE\)/, '후기 개수 집계 기본값은 5분 캐시');

console.log(`Cache TTL checks passed (화면 정적 · 공고 fetch ${publicTtl} · 후기 ${reviewTtl})`);
