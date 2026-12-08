/**
 * 애드센스 지면(광고 단위) 설정 — 브라우저(AdSlot·AdGate·LeftRailAd)와 서버(서식 다운로드 안내)가
 * **같은 규칙**으로 "이 자리에 광고가 실제로 그려지는가"를 판단한다(2026-12-08).
 *
 * 왜 lib 로 뺐나
 *  서식 다운로드 화면이 "이 페이지에는 광고가 있습니다."를 항상 적고 있었는데, 광고 단위 ID 가 비어
 *  있으면 AdGate 가 아무것도 그리지 않으므로 사실과 달랐다. 문구를 조건부로 바꾸려면 서버 컴포넌트도
 *  같은 판단을 할 수 있어야 해서, "use client" 가 붙은 AdSlot 이 아니라 이 파일에 규칙을 둔다.
 *
 * 비즈모아는 아직 애드센스 승인 전이라 광고 단위 ID 가 없다 — 그래서 ID 를 코드에 박지 않고
 * 배포 환경변수로 받는다. 값이 비어 있으면 그 지면은 아무것도 그리지 않는다(가짜 ID 로
 * 요청을 보내 unfilled 를 만들지 않기 위해).
 *
 *   NEXT_PUBLIC_ADSENSE_CLIENT : 게시자 ID `ca-pub-...` (스크립트용, lib/site.ts)
 *   NEXT_PUBLIC_ADSENSE_SLOT_POST_TOP / _POST_MID / _POST_BOTTOM / _CALC_MID / _LIST_FEED / _FOOTER_BANNER / _SIDEBAR
 *   (단위를 하나만 만들어 쓸 때는 NEXT_PUBLIC_ADSENSE_SLOT_DEFAULT)
 *
 * 승인 뒤 애드센스 > 광고 > 광고 단위에서 만든 ID(10자리 숫자)를 넣으면 켜진다.
 */
import { ADSENSE_CLIENT } from "./site";

export type AdSlotName =
  | "post-top" // 공고 상세 '핵심 정보' 아래
  | "post-mid" // 상세 본문 중간 / 서식 다운로드 중간
  | "post-bottom" // 상세 글 맨 끝
  | "calc-mid" // 계산기 결과 ↔ 해설 사이
  | "list-feed" // 목록 아래
  | "footer-banner" // 페이지 하단 (2026-12-04 부터 쓰지 않는다)
  | "sidebar-sticky"; // 데스크탑 왼쪽 고정 사이드바 (lib/rail-ad.ts 가 자리를 잡는다)

/**
 * 환경변수는 **이름을 직접 적어** 읽어야 빌드할 때 브라우저 번들에 값이 박힌다
 * (`process.env[변수명]` 처럼 동적으로 읽으면 NEXT_PUBLIC_* 도 브라우저에서 undefined 가 된다).
 */
const ENV_IDS: Record<AdSlotName, string | undefined> = {
  "post-top": process.env.NEXT_PUBLIC_ADSENSE_SLOT_POST_TOP,
  "post-mid": process.env.NEXT_PUBLIC_ADSENSE_SLOT_POST_MID,
  "post-bottom": process.env.NEXT_PUBLIC_ADSENSE_SLOT_POST_BOTTOM,
  "calc-mid": process.env.NEXT_PUBLIC_ADSENSE_SLOT_CALC_MID,
  "list-feed": process.env.NEXT_PUBLIC_ADSENSE_SLOT_LIST_FEED,
  "footer-banner": process.env.NEXT_PUBLIC_ADSENSE_SLOT_FOOTER_BANNER,
  "sidebar-sticky": process.env.NEXT_PUBLIC_ADSENSE_SLOT_SIDEBAR,
};

const DEFAULT_SLOT = process.env.NEXT_PUBLIC_ADSENSE_SLOT_DEFAULT;

/** 슬롯 ID — 지면별 값이 없으면 공통 기본값, 둘 다 없으면 "" */
export function adSlotId(slot: AdSlotName): string {
  const id = (ENV_IDS[slot] || DEFAULT_SLOT || "").trim();
  return /^\d{6,}$/.test(id) ? id : "";
}

/** 이 지면에 실제로 광고를 그릴 수 있는지 — AdGate 의 라벨·자리와 안내 문구가 이 값을 본다 */
export function adSlotConfigured(slot: AdSlotName): boolean {
  return !!ADSENSE_CLIENT && !!adSlotId(slot);
}
