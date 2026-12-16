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

/**
 * 메타 설명용 — 평문화 후 길이 제한.
 *
 * 2026-12-16: 전에는 `max` 글자에서 그냥 잘라 `…` 를 붙였다. 그래서 검색 결과 스니펫이
 * "…그 결과를 신규 군수품 채택 및 상용전환 결정 …" 처럼 **문장 중간에서** 끊겼다(128328·128368).
 * 지금은 문장 끝(`. ! ? 。`)에서 먼저 자르고, 그 자리가 절반보다 뒤면 거기서 문장을 끝낸다(말줄임표 없음).
 * 문장 끝이 없으면 마지막 띄어쓰기에서 자르고 `…` 를 붙인다 — 어절 중간에서 끊기지 않게.
 */
export function metaDescription(s: string | null | undefined, max = 150): string {
  const t = plainTextForLlms(s);
  if (t.length <= max) return t;
  const head = t.slice(0, max);
  let cut = -1;
  // 뒷쪽부터 문장 끝을 찾는다 — 소수점(1.5%p)의 마침표는 문장 끝이 아니다
  for (let index = head.length - 1; index >= 0; index -= 1) {
    const char = head[index];
    if (char === "!" || char === "?" || char === "。") {
      cut = index + 1;
      break;
    }
    if (char === "." && !/[\d]/.test(head[index + 1] ?? "")) {
      cut = index + 1;
      break;
    }
  }
  if (cut >= Math.floor(max / 2)) return head.slice(0, cut).trim();
  const space = head.lastIndexOf(" ");
  const body = space > 0 ? head.slice(0, space) : head.slice(0, Math.max(0, max - 1));
  return `${body.trimEnd()}…`;
}

/** 방침·약관 시행일 — 내용을 바꾸면 함께 고친다 */
export const POLICY_EFFECTIVE_DATE = "2026-11-30";

/**
 * 상단 메뉴·하단 메뉴가 같은 순서를 쓴다.
 *
 * icon 은 24×24 좌표의 SVG path(`d`)다 — components/NavBar.tsx 가 선 아이콘으로 그린다.
 * 2026-12-04 이전에는 `₩ ↺ ⇄ ✓ ✓ ☰ ✎` 같은 글자 기호였는데, 다른 세 사이트는 선 아이콘인 데다
 * '진단'과 '신청'이 똑같은 ✓ 라서 어느 칸인지 구분되지 않았다(이용자 체험 보고서).
 */
export const NAV_ITEMS = [
  // 자금 비교 — 지폐
  { href: "/funds", label: "자금 비교", short: "자금", icon: "M2 6h20v12H2zM12 9.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5M6 9.5h.01M18 14.5h.01" },
  // 상환 계산 — 계산기 (거치·원금·이자 칸)
  { href: "/calculator/repay", label: "상환 계산", short: "상환", icon: "M6 3h12a1 1 0 011 1v16a1 1 0 01-1 1H6a1 1 0 01-1-1V4a1 1 0 011-1zM8 7h8M8 11h2M12 11h2M16 11h.01M8 15h2M12 15h2M16 15h.01M8 18h6" },
  // 대환 절감 — 서로 바꾸는 화살표
  { href: "/calculator/refinance", label: "대환 절감", short: "대환", icon: "M4 8h13l-3-3M20 16H7l3 3" },
  // 3분 진단 — 체크리스트(클립보드)
  { href: "/me", label: "3분 진단", short: "진단", icon: "M9 3h6v3H9zM8 4H6a1 1 0 00-1 1v15a1 1 0 001 1h12a1 1 0 001-1V5a1 1 0 00-1-1h-2M9 13l2 2 4-4" },
  // 지금 신청 — 서류(신청서). '진단'과 같은 ✓ 를 쓰지 않는다
  { href: "/open", label: "지금 신청", short: "신청", icon: "M14 3H7a1 1 0 00-1 1v16a1 1 0 001 1h10a1 1 0 001-1V7zM14 3v4h4M9 12h6M9 16h4" },
  // 지원사업 공고 — 목록
  { href: "/programs", label: "지원사업", short: "공고", icon: "M4 6h16M4 12h16M4 18h10" },
  // 비교 가이드 — 저울(어느 쪽이 유리한가). 상세·계산기에서만 링크되던 /compare 를 메뉴에 올린다(2026-12-07)
  { href: "/compare", label: "비교 가이드", short: "비교", icon: "M12 3v18M5.5 7h13M8 7l-3.2 6.4h6.4zM16 7l-3.2 6.4h6.4z" },
  // 후기·건의 — 말풍선
  { href: "/community", label: "후기·건의", short: "후기", icon: "M21 12a8 8 0 01-8 8H8l-5 3 1.4-4.2A8 8 0 1121 12z" },
] as const;

/**
 * 애드센스 — 게시자 ID 는 환경변수가 먼저고, 없으면 **mmooaa.com 하위 사이트 공통 ID** 를 쓴다(2026-12-07).
 *
 * 왜 기본값을 두나
 *  바뀌 전에는 환경변수가 없으면 ads.txt 가 404 였다(`ads.txt is not configured`). 그런데 mmooaa.com
 *  루트는 같은 게시자(pub-2593608823640786)의 ads.txt 를 이미 내보내고 있었다. 하위 사이트(biz·edu·home)가
 *  404 를 주면 애드센스가 "ads.txt 없음" 으로 보고, 승인 뒤 광고를 걸 때 경고가 뜼다.
 *  ads.txt 는 "이 게시자가 이 사이트 광고를 팔 수 있다"는 선언이므로 승인 전에도 내보내도 된다.
 *  광고 스크립트·슬롯은 종전대로 ADSENSE_CLIENT 가 있을 때만 켜진다(빈 광고칸을 남기지 않는다).
 *
 * NEXT_PUBLIC_ADSENSE_CLIENT : "ca-pub-1234567890123456" (스크립트용)
 * NEXT_PUBLIC_ADSENSE_PUB_ID : "pub-1234567890123456" (ads.txt 용, 없으면 client·기본값에서 쓴다)
 */
const rawClient = process.env.NEXT_PUBLIC_ADSENSE_CLIENT || "";
export const ADSENSE_CLIENT = /^ca-pub-\d{16}$/.test(rawClient) ? rawClient : "";

/** mmooaa.com 루트와 같은 게시자 — 하위 사이트가 함께 쓰는 기본값 */
export const ADSENSE_PUB_ID_DEFAULT = "pub-2593608823640786";

export const ADSENSE_PUB_ID = (() => {
  const fromEnv = (process.env.NEXT_PUBLIC_ADSENSE_PUB_ID || "").trim();
  if (/^pub-\d{16}$/.test(fromEnv)) return fromEnv;
  const m = ADSENSE_CLIENT.match(/^ca-(pub-\d{16})$/);
  if (m) return m[1];
  return ADSENSE_PUB_ID_DEFAULT;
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
