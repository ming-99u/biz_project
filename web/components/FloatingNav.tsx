"use client";

import { useEffect, useState } from "react";
import { Button } from "@astryxdesign/core/Button";

/**
 * 오른쪽 아래 따라오는 스크롤 버튼 (↑ · ↓).
 *
 * - 긴 화면(비교표·계산기·목록·상세)에서 맨 위/맨 아래로 바로 이동한다.
 * - 휴대폰 하단 메뉴(.mobile-nav)와 겹치지 않게 그 위에 띄운다(globals.css .float-scroll).
 * - 반투명 유리로 두어 본문 글자를 덮어도 읽기를 막지 않고, 손이 닿으면 진해진다.
 * - 맨 위에서는 ↑를, 맨 아래에서는 ↓를 흐리게 해 지금 누를 곳이 어디인지 보이게 한다.
 * - 움직임을 줄이기 설정(prefers-reduced-motion)이면 부드러운 스크롤을 끈다.
 */
export default function FloatingNav() {
  const [atTop, setAtTop] = useState(true);
  const [atBottom, setAtBottom] = useState(false);

  useEffect(() => {
    const read = () => {
      const scrolled = window.scrollY;
      const rest = document.documentElement.scrollHeight - window.innerHeight - scrolled;
      setAtTop(scrolled < 24);
      setAtBottom(rest < 24);
    };
    read();
    window.addEventListener("scroll", read, { passive: true });
    window.addEventListener("resize", read);
    return () => {
      window.removeEventListener("scroll", read);
      window.removeEventListener("resize", read);
    };
  }, []);

  const scrollTo = (top: number) => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top, behavior: reduced ? "auto" : "smooth" });
  };

  return (
    <div className="float-scroll" role="group" aria-label="화면 이동">
      <Button
        isIconOnly
        variant="ghost"
        label="맨 위로 가기"
        tooltip="맨 위로"
        onClick={() => scrollTo(0)}
        icon={
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            style={{ opacity: atTop ? 0.4 : 1 }}
          >
            <path d="M12 19V5M5 12l7-7 7 7" />
          </svg>
        }
      />
      <Button
        isIconOnly
        variant="ghost"
        label="맨 아래로 가기"
        tooltip="맨 아래로"
        onClick={() => scrollTo(document.documentElement.scrollHeight)}
        icon={
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            style={{ opacity: atBottom ? 0.4 : 1 }}
          >
            <path d="M12 5v14M5 12l7 7 7-7" />
          </svg>
        }
      />
    </div>
  );
}
