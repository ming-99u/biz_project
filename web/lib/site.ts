/**
 * 사이트 기본 정보 — 도메인·이름·연락처를 한 곳에서 관리한다.
 *
 * 도메인은 아직 구매 전이다. 사용자가 mmooaa.com(또는 biz.mmooaa.com)을 붙일 예정이므로
 * 모든 절대 주소(OG·canonical·sitemap·robots·구조화 데이터·ads.txt)는 이 파일을 거쳐
 * NEXT_PUBLIC_SITE_URL 하나로 바뀌도록 한다. 코드에 도메인을 직접 쓰지 않는다.
 */
import { DEFAULT_CALC_RULES } from "./calc-rules";

const RAW_SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://mmooaa.com";

/** 끝의 슬래시를 떼어 둔다 — `${SITE_URL}/path` 조합이 `//`가 되지 않게 */
export const SITE_URL = RAW_SITE_URL.replace(/\/$/, "");

export const SITE_NAME = "비즈모아";
export const SITE_SHORT_NAME = "비즈모아";
export const SITE_DESCRIPTION =
  "소상공인 정책자금 18개 상품의 금리·한도를 비교하고, 상환액과 대환대출 절감액을 계산하며, 3분 자가진단으로 받을 수 있는 자금과 제외 사유를 확인하세요.";

/** 사이트 상징 글자 — 머리글·꼬리글 로고 심볼(복지모아의 `복` 자리에 해당) */
export const SITE_MARK = "비";

/** 한 줄 소개 — 머리글·소개·공유 카드가 함께 쓴다 */
export const SITE_TAGLINE = "소상공인 정책자금·지원사업을 한곳에";

/** 운영자 — 소개·문의·개인정보처리방침이 함께 쓴다. 배포 환경변수로 채운다. */
export const OPERATOR = {
  name: process.env.NEXT_PUBLIC_OPERATOR_NAME || "",
  email: process.env.NEXT_PUBLIC_CONTACT_EMAIL || "",
};

/** 정책 페이지 4종 — 푸터·사이트맵이 같은 목록을 쓴다 */
export const TRUST_PAGES = [
  { href: "/about", label: "서비스 소개" },
  { href: "/contact", label: "문의·오류 신고" },
  { href: "/terms", label: "이용약관" },
  { href: "/privacy", label: "개인정보처리방침" },
] as const;

/** 마크다운 기호(**굵게**, `코드`)를 걷어낸 평문 */
export function plainTextForLlms(s: string | null | undefined): string {
  return (s ?? "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** 메타 설명용 — 평문화 후 길이 제한 */
export function metaDescription(s: string | null | undefined, max = 150): string {
  const t = plainTextForLlms(s);
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}

/** 방침·약관 시행일 — 내용을 바꾸면 함께 고친다 */
export const POLICY_EFFECTIVE_DATE = "2026-11-30";

/** 상단 메뉴·하단 메뉴가 같은 순서를 쓴다 */
export const NAV_ITEMS = [
  { href: "/funds", label: "자금 비교", short: "자금", icon: "₩" },
  { href: "/calculator/repay", label: "상환 계산", short: "상환", icon: "↺" },
  { href: "/calculator/refinance", label: "대환 절감", short: "대환", icon: "⇄" },
  { href: "/me", label: "3분 진단", short: "진단", icon: "✓" },
  { href: "/open", label: "지금 신청", short: "신청", icon: "✓" },
  { href: "/programs", label: "지원사업", short: "공고", icon: "☰" },
  { href: "/community", label: "후기·건의", short: "후기", icon: "✎" },
] as const;

/**
 * 애드센스 — 게시자 ID가 환경변수에 있을 때만 광고 스크립트와 ads.txt 를 켠다.
 * 없으면 아무것도 넣지 않는다(승인 전 화면에 빈 광고칸을 남기지 않는다).
 *
 * NEXT_PUBLIC_ADSENSE_CLIENT : "ca-pub-1234567890123456" (스크립트용)
 * NEXT_PUBLIC_ADSENSE_PUB_ID : "pub-1234567890123456" (ads.txt 용, 없으면 client 에서 만든다)
 */
const rawClient = process.env.NEXT_PUBLIC_ADSENSE_CLIENT || "";
export const ADSENSE_CLIENT = /^ca-pub-\d{16}$/.test(rawClient) ? rawClient : "";
export const ADSENSE_PUB_ID = (() => {
  const fromEnv = (process.env.NEXT_PUBLIC_ADSENSE_PUB_ID || "").trim();
  if (/^pub-\d{16}$/.test(fromEnv)) return fromEnv;
  const m = ADSENSE_CLIENT.match(/^ca-(pub-\d{16})$/);
  return m ? m[1] : "";
})();

/** 정책자금 데이터 기준 분기 — 화면·구조화 데이터의 "확인일" 표기 */
// 금리표 기준일은 계산기 기준값 파일(web/data/calc-rules.json)이 단일 원본이다.
export const FUNDS_QUARTER = DEFAULT_CALC_RULES.funds.quarterLabel;
export const FUNDS_EFFECTIVE_FROM = DEFAULT_CALC_RULES.funds.effectiveFrom;
export const FUNDS_CHECKED_AT = DEFAULT_CALC_RULES.funds.checkedAt;
export const FUNDS_SOURCE_URL = DEFAULT_CALC_RULES.funds.sourceUrl;

/** 화면에서 짧게 쓰는 이름 (같은 값을 가리킨다) */
export const FUNDS_CHECKED = FUNDS_CHECKED_AT;
export const FUNDS_SOURCE = FUNDS_SOURCE_URL;
