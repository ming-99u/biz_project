/**
 * 페이지 유형 — 수익 측정 단위.
 *
 * GA4 의 page_type 값과 애드센스 URL 채널(docs/measurement.md)이 같은 구분을 쓴다.
 * 화면 이동마다 components/Analytics.tsx 가 이 값을 page_view 이벤트에 붙이고,
 * /admin/analytics 의 "페이지 유형별 페이지뷰"가 이 값으로 묶어 보여 준다.
 *
 * 순서가 중요하다 — 목록(`/programs`)보다 상세(`/programs/<id>`)를 먼저 본다.
 */
export type PageType =
  | "home"
  | "detail"
  | "programs"
  | "funds"
  | "calculator"
  | "selfcheck"
  | "compare"
  | "community"
  | "trust"
  | "account"
  | "other";

export function pageType(pathname: string): PageType {
  const path = pathname || "/";
  if (path === "/") return "home";
  // 상세·서식 내려받기 — /programs/:id, /programs/:id/download
  if (/^\/programs\/[^/]+/.test(path)) return "detail";
  if (path === "/programs") return "programs";
  if (path === "/funds") return "funds";
  if (path === "/calculator" || path.startsWith("/calculator/")) return "calculator";
  if (path === "/me") return "selfcheck";
  if (path === "/compare" || path.startsWith("/compare/")) return "compare";
  if (path === "/community" || path.startsWith("/community/")) return "community";
  if (["/about", "/contact", "/terms", "/privacy"].includes(path)) return "trust";
  if (/^\/(mypage|auth|admin)(\/|$)/.test(path)) return "account";
  return "other";
}

/** 화면(운영자 방문 통계)에 보여 줄 이름 — lib/page-type.ts 와 /admin/analytics 가 같은 말을 쓴다 */
export const PAGE_TYPE_LABEL: Record<PageType, string> = {
  home: "홈",
  detail: "공고 상세",
  programs: "공고 목록",
  funds: "자금 금리표",
  calculator: "계산기",
  selfcheck: "3분 자가진단",
  compare: "비교 가이드",
  community: "후기·건의",
  trust: "소개·약관",
  account: "계정·운영자",
  other: "기타",
};
