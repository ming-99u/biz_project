"use client";

import { useEffect, useRef } from "react";
import { adsSuppressed } from "@/lib/ad-suppress";
import { ADSENSE_CLIENT } from "@/lib/site";
import { adSlotId, adSlotConfigured, type AdSlotName } from "@/lib/ads-config";

/**
 * 지면별 애드센스 단위 — 규칙(환경변수·ID 검사)은 `lib/ads-config.ts` 한 곳에 있다 (2026-12-08).
 * 서식 다운로드 안내처럼 **서버가 그리는 화면**도 같은 판단을 해야 해서 거기로 옮겼다.
 */
export { adSlotConfigured };
export type { AdSlotName };

export default function AdSlot({ slot, className }: { slot: AdSlotName; className?: string }) {
  const pushed = useRef(false);
  const slotId = adSlotId(slot);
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
