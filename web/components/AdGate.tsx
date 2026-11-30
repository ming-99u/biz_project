"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import AdSlot, { adSlotConfigured, type AdSlotName } from "./AdSlot";
import { isAllowed, type AdSurface } from "@/lib/ad-policy";
import { useAdsSuppressed } from "@/lib/ad-suppress";

/**
 * 경로 정책을 통과할 때만 광고를 그린다.
 *
 * 2026-11-30 (복지모아와 같은 정리)
 *  - 광고 단위와 버튼·안내 문구 사이는 넉넉히 띄운다(`.ad-wrap` margin).
 *  - 광고가 실제로 그려지는 자리에는 **위에 `광고` 라벨**을 붙인다. 라벨은 광고 그림을 덮지 않고
 *    그 위에 따로 선다 — 웹 문서와 광고를 헷갈리지 않게(AdSense 정책).
 *  - 광고 단위가 아직 없으면(환경변수 비어 있음) 빈 자리도 라벨도 남기지 않는다.
 */
export default function AdGate({
  surface,
  slot,
  className,
}: {
  surface: AdSurface;
  slot: AdSlotName;
  className?: string;
}) {
  const pathname = usePathname() || "/";
  const suppressed = useAdsSuppressed();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (suppressed) return null;
  if (!isAllowed(pathname, surface)) return null;
  if (!adSlotConfigured(slot)) return null;

  return (
    <section aria-label="광고" className={`ad-wrap ${className || ""}`}>
      <p className="ad-label">광고</p>
      {mounted ? <AdSlot slot={slot} /> : <div className="ad-placeholder" aria-hidden="true" />}
    </section>
  );
}
