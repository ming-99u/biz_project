// 2026-12-08 외부 이탈 링크 위치 정리 — 상세 페이지의 '원문·신청' 은 글 맨 끝 한 곳에만
//
// 지키려는 것
//  1) 첫 화면(핵심 요약 아래)·오른쪽 칸(sticky)에 외부 원문 버튼을 두지 않는다
//  2) 원문·신청 링크 자체는 없애지 않는다 — 실제 접수는 기업마당 원문에서 한다
//  3) 글의 맨 끝(신뢰 박스 뒤)에서 한 번, 눌러서 나갈 수 있게 둔다
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const detail = fs.readFileSync(path.join(__dirname, "..", "app/programs/[id]/page.tsx"), "utf8");
const at = (needle) => detail.indexOf(needle);

// ── 1) 첫 화면·오른쪽 칸에 외부 링크가 없다 ───────────────────────────────
assert.equal(at(">원문·신청 바로가기 ↗"), -1, "핵심 요약 아래 '원문·신청 바로가기' 버튼은 걷었다");
assert.equal(at(">기업마당에서 원문 보기 ↗"), -1, "오른쪽 칸의 '기업마당에서 원문 보기' 링크는 걷었다");

// 기업마당 주소로 나가는 앵커는 상세에 하나뿐이어야 한다(원문·신청 버튼)
const outbound = detail.match(/href=\{program\.url\}/g) ?? [];
assert.equal(outbound.length, 1, "외부 원문 링크는 한 곳(글 끝)에만 둔다");

// ── 2) 링크는 남아 있고, 글이 다 끝난 뒤에 나온다 ─────────────────────────
const cta = at('id="official"');
assert.ok(cta > 0, "글 끝 '공고 원문에서 신청하기' 구획이 있다");
assert.ok(cta > at("<TrustBox"), "신뢰 박스(출처·확인일) 뒤 — 본문 콘텐츠가 모두 끝난 자리다");
assert.ok(cta > at("<RelatedPrograms"), "비슷한 공고 카드 뒤");
assert.ok(cta > at("CommunityProgramReviews"), "회원 후기 뒤");
assert.ok(cta > at("<AdGate surface=\"in-article\" slot=\"post-bottom\""), "마지막 광고 뒤");
assert.ok(at("href={program.url}") > at("<TrustBox"), "실제 앵커도 글 끝에 있다");

// 버튼 문구·동작 — 새 창으로 기업마당 원문을 연다
assert.match(detail, /기업마당에서 원문·신청하기 ↗/, "눌러서 나갈 버튼 이름");
assert.match(detail, /target="_blank"[\s\S]{0,120}rel="noopener noreferrer nofollow"/, "새 창 + nofollow");

// 마감된 공고에서도 원문은 남긴다 — 다음 공고를 거기서 본다
assert.match(detail, /closed\s*\n?\s*\? "신청 기간이 끝난 공고입니다/, "마감 공고에도 원문 안내를 남긴다");

// ── 3) 서식 다운로드 버튼은 사이트 안 페이지로 간다(외부 직행 아님) ─────────
assert.match(detail, /href=\{downloadPath\(program\.id, primaryFile\.index\)\}/, "서식 버튼은 안내 페이지를 거친다");
assert.match(detail, /아래 '공고 원문에서 신청하기'에서 확인하세요/, "신뢰 박스 안내도 글 끝 링크를 가리킨다");

console.log("ux-2026-12-08-outbound: ok");
