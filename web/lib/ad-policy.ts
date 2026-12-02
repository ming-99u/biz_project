/**
 * 광고 노출 정책 — 한 곳에서 정한다 (복지모아의 규칙을 비즈모아 경로에 맞춰 조정).
 *
 * 원칙
 *  1. 사용자가 과업 중일 때는 넣지 않는다 — 로그인·가입·자가진단 입력·계정 화면.
 *  2. 신뢰가 걸린 화면은 비운다 — 소개·약관·방침, 운영자 화면.
 *  3. 첫 화면은 콘텐츠로 시작한다 — 본문 맨 위 광고 없음.
 *  4. 회원이 쓴 글(게시판)에는 넣지 않는다 — 사이트가 책임질 편집 콘텐츠가 아니다(AdSense 정책).
 *
 * 지면별 최대 개수
 *  - 공고 상세(/programs/[id]): 본문 위(post-top) + 본문 중간(post-mid) + 글 끝(post-bottom) = 3
 *  - 서식 다운로드(/programs/[id]/download): 본문 위·중간(post-top·post-mid) = 2
 *    파일 버튼만 있는 화면은 도어웨이 페이지가 되므로 사업 안내·준비 서류·주의할 점을 함께 둔다
 *  - 목록(홈·공고·자금): 목록 아래(list-feed) + 푸터 = 2
 *  - 계산기: 결과↔해설 사이(calc-mid) + 푸터 = 2
 *
 * 광고가 없어야 하는 화면에서 광고 단위를 하나라도 부르면 안 되므로, 화면은 항상 AdGate 를 거친다.
 */

/** 목록 페이지가 광고·색인 대상이 되는 최소 건수 */
export const MIN_LISTING_ITEMS = 5;

/** 목록이 얇아서 광고를 거두고 noindex 할지 */
export function isThinListing(count: number): boolean {
  return count < MIN_LISTING_ITEMS;
}

export type AdSurface =
  | "in-article" // 본문 중간 — 읽기 흐름의 자연스러운 쉼표
  | "grid" // 목록 카드 아래
  | "footer"; // 페이지 하단

const NONE: AdSurface[] = [];
const TRUST_PATHS = new Set(["/about", "/contact", "/terms", "/privacy"]);

/** 경로에 허용되는 광고 지면 */
export function allowedSurfaces(pathname: string): AdSurface[] {
  // ── 광고 없음 ──────────────────────────────────────────
  if (pathname.startsWith("/auth")) return NONE; // 가입 마찰
  if (pathname === "/me" || pathname.startsWith("/me/")) return NONE; // 조건 입력·진단 결과
  if (TRUST_PATHS.has(pathname)) return NONE; // 소개·약관·방침 — 운영 주체를 확인하는 화면
  if (pathname.startsWith("/admin")) return NONE; // 운영자 화면
  if (pathname === "/community" || pathname.startsWith("/community/")) return NONE; // 회원 글·댓글

  // ── 서식 다운로드 안내 — 상세보다 가벼운 화면이라 본문 위·중간 둘을 허용 ──
  //    파일 버튼과 광고는 넉넉히 떨어뜨리고, 사업 안내를 함께 두어 도어웨이 페이지가 되지 않게 한다.
  if (/^\/programs\/[^/]+\/download\/?$/.test(pathname)) return ["in-article"];

  // ── 읽기 화면 — 주력 지면 ──
  if (pathname.startsWith("/programs/")) return ["in-article"];
  if (pathname.startsWith("/programs")) return ["grid", "footer"];

  // ── 자금 비교표 — 표를 읽는 화면 ──
  if (pathname === "/funds") return ["grid", "footer"];

  // ── 비교 가이드 — 목록은 카드 아래, 글은 본문 위·아래 (마감과 무관하게 남는 편집 콘텐츠) ──
  if (pathname === "/compare") return ["grid", "footer"];
  if (pathname.startsWith("/compare/")) return ["in-article", "footer"];

  // ── 계산기: 입력 칸 사이에는 넣지 않고, 결과↔해설 사이 1개 ──
  if (pathname === "/calculator") return ["footer"];
  if (pathname.startsWith("/calculator/")) return ["in-article", "footer"];

  // ── 홈 ─────────────────────────────────────────────────
  if (pathname === "/") return ["grid", "footer"];

  return ["footer"];
}

export function isAllowed(pathname: string, surface: AdSurface): boolean {
  return allowedSurfaces(pathname).includes(surface);
}

/**
 * 애드센스 스크립트 자체를 넣을지 — 광고 지면이 없는 경로에는 스크립트도 싣지 않는다.
 * 대시보드에서 자동 광고를 켜더라도 그 화면엔 나올 수 없게.
 */
export function loadsAdSense(pathname: string): boolean {
  return allowedSurfaces(pathname).length > 0;
}
