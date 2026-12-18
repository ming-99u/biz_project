/**
 * 광고 노출 정책 — 한 곳에서 정한다 (복지모아의 규칙을 비즈모아 경로에 맞춰 조정).
 *
 * 원칙
 *  1. 사용자가 과업 중일 때는 넣지 않는다 — 로그인·가입·자가진단 입력·계정 화면.
 *  2. 신뢰가 걸린 화면은 비운다 — 소개·약관·방침, 운영자 화면.
 *  3. 첫 화면은 콘텐츠로 시작한다 — 본문 맨 위 광고 없음.
 *  4. 회원이 쓴 글(게시판)에는 넣지 않는다 — 사이트가 책임질 편집 콘텐츠가 아니다(AdSense 정책).
 *
 * 지면별 최대 개수 (2026-12-04 정리)
 *  - 공고 상세(/programs/[id]): 본문 위(post-top) + 본문 중간(post-mid, 서류·주의할 점 주변) + 글 끝(post-bottom) = 3
 *    + 왼쪽 사이드바
 *  - 서식 다운로드(/programs/[id]/download): 본문 위·중간(post-top·post-mid) = 2 + 왼쪽 사이드바
 *    파일 버튼만 있는 화면은 도어웨이 페이지가 되므로 사업 안내·준비 서류·주의할 점을 함께 둔다
 *  - 목록(홈·공고·자금·비교·신청 총정리): 왼쪽 사이드바 + 4번째 카드 뒤 인피드(LIST_AD_AFTER) = 2
 *  - 계산기: 왼쪽 사이드바 + 결과 바로 아래(calc-mid) = 2
 *  - 푸터 배너는 걷었다(2026-12-04) — 스크롤을 다 내려야 보이는 자리라 채움률·수익이 낮고,
 *    '하단 구석 광고'로 보여 사이트 인상만 깎았다. 그 자리는 레일·본문 중간·목록 인피드가 맡는다.
 *
 * 광고가 없어야 하는 화면에서 광고 단위를 하나라도 부르면 안 되므로, 화면은 항상 AdGate 를 거친다.
 */

/**
 * 목록에서 광고를 끼우는 위치 — 이 번호(0부터)의 카드 뒤. 4번째 카드 뒤 = 흐름을 네 개쯤 읽은 쉼표.
 */
export const LIST_AD_AFTER = new Set([3]);

/** 목록 페이지가 광고·색인 대상이 되는 최소 건수 */
export const MIN_LISTING_ITEMS = 5;

/** 목록이 얇아서 광고를 거두고 noindex 할지 */
export function isThinListing(count: number): boolean {
  return count < MIN_LISTING_ITEMS;
}

export type AdSurface =
  | "in-article" // 본문 중간 — 읽기 흐름의 자연스러운 쉼표
  | "grid" // 목록 카드 아래 / 사이
  | "side"; // 데스크탑 왼쪽 고정 사이드바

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
  if (/^\/programs\/[^/]+\/download\/?$/.test(pathname)) return ["in-article", "side"];

  // ── 읽기 화면 — 주력 지면 ──
  if (pathname.startsWith("/programs/")) return ["in-article", "side"];
  if (pathname.startsWith("/programs")) return ["grid", "side"];

  // ── 자금 비교표 — 표를 읽는 화면 ──
  if (pathname === "/funds") return ["grid", "side"];

  // ── 비교 가이드 — 목록은 카드 아래, 글은 본문 위·아래 (마감과 무관하게 남는 편집 콘텐츠) ──
  if (pathname === "/compare") return ["grid", "side"];
  if (pathname.startsWith("/compare/")) return ["in-article", "side"];

  // ── 계산기: 입력 칸 사이에는 넣지 않고, 결과↔해설 사이 1개 ──
  if (pathname === "/calculator") return ["side"];
  if (pathname.startsWith("/calculator/")) return ["in-article", "side"];

  // ── 신청 가능한 공고 총정리 — 목록이다 ────────────────────
  if (pathname === "/open") return ["grid", "side"];

  // ── 홈 ─────────────────────────────────────────────────
  if (pathname === "/") return ["grid", "side"];

  // 그 밖의 화면 — 광고 없음
  return NONE;
}

export function isAllowed(pathname: string, surface: AdSurface): boolean {
  return allowedSurfaces(pathname).includes(surface);
}

/**
 * 본문 위에 '공식 정부 사이트 아님' 고지를 보일지 — 광고 지면이 하나라도 있는 경로(2026-12-18).
 *
 * 복지모아·교원모아·공공임대모아는 이 줄을 본문 위에 두는데 비즈모아만 푸터 고지뿐이었다
 * (`_chk1218/report-2026-12-18.md` ②). 광고가 없는 화면(약관·소개·입력·운영자)은 안내할 상업 지면도
 * 없으므로 두지 않는다.
 */
export function showsNotOfficialNotice(pathname: string): boolean {
  return allowedSurfaces(pathname).length > 0;
}

/**
 * 애드센스 스크립트 자체를 넣을지 — 광고 지면이 없는 경로에는 스크립트도 싣지 않는다.
 * 대시보드에서 자동 광고를 켜더라도 그 화면엔 나올 수 없게.
 */
export function loadsAdSense(pathname: string): boolean {
  return allowedSurfaces(pathname).length > 0;
}
