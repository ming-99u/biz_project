"use client";

import { useEffect, useRef } from "react";
import { adsSuppressed } from "@/lib/ad-suppress";
import { ADSENSE_CLIENT } from "@/lib/site";

/**
 * 지면별 애드센스 단위.
 *
 * 비즈모아는 아직 애드센스 승인 전이라 광고 단위 ID 가 없다 — 그래서 ID 를 코드에 박지 않고
 * 배포 환경변수로 받는다. 값이 비어 있으면 그 지면은 아무것도 그리지 않는다(가짜 ID 로
 * 요청을 보내 unfilled 를 만들지 않기 위해).
 *
 *   NEXT_PUBLIC_ADSENSE_SLOT_POST_TOP / _POST_MID / _POST_BOTTOM / _CALC_MID / _LIST_FEED / _FOOTER_BANNER / _SIDEBAR
 *   (단위를 하나만 만들어 쓸 때는 NEXT_PUBLIC_ADSENSE_SLOT_DEFAULT)
 *
 * 승인 뒤 애드센스 > 광고 > 광고 단위에서 만든 ID(10자리 숫자)를 넣으면 켜진다.
 */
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
function slotIdOf(slot: AdSlotName): string {
  const id = (ENV_IDS[slot] || DEFAULT_SLOT || "").trim();
  return /^\d{6,}$/.test(id) ? id : "";
}

export default function AdSlot({ slot, className }: { slot: AdSlotName; className?: string }) {
  const pushed = useRef(false);
  const slotId = slotIdOf(slot);
  const adClientId = ADSENSE_CLIENT;

  useEffect(() => {
    if (pushed.current || !adClientId || !slotId) return;
    // 한 프레임 미뤄서 요청한다 — 그 사이 페이지가 <NoAds /> 로 광고를 거두면 이 슬롯은 사라지고
    // (cleanup) 광고 요청도 나가지 않는다.
    const id = requestAnimationFrame(() => {
      if (pushed.current || adsSuppressed()) return;
      pushed.current = true;
      try {
        const w = window as unknown as { adsbygoogle?: unknown[] };
        (w.adsbygoogle = w.adsbygoogle || []).push({});
      } catch {
        // AdSense 미로드 환경에서는 무시
      }
    });
    return () => cancelAnimationFrame(id);
  }, [adClientId, slotId]);

  if (!adClientId || !slotId) return null;

  return (
    <ins
      className={`adsbygoogle ad-slot ${className || ""}`}
      style={{ display: "block", width: "100%" }}
      data-ad-client={adClientId}
      data-ad-slot={slotId}
      data-ad-format="auto"
      data-full-width-responsive="true"
    />
  );
}

/** 이 지면에 실제로 광고를 그릴 수 있는지 — AdGate 가 라벨·자리 높이를 정할 때 쓴다 */
export function adSlotConfigured(slot: AdSlotName): boolean {
  return !!ADSENSE_CLIENT && !!slotIdOf(slot);
}
