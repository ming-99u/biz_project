"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import NavUser from "./NavUser";
import { NAV_ITEMS, SITE_MARK, SITE_NAME, SITE_SHORT_NAME } from "@/lib/site";
import { scrollToTop } from "@/lib/scroll";

/**
 * 상단 메뉴 + 휴대폰 하단 메뉴. 현재 화면은 aria-current 로 표시한다.
 *
 * 2026-11-30 (복지모아와 같은 정리)
 *  - 로그인 상태면 오른쪽에 이름·로그아웃(운영자는 `운영자` 링크), 아니면 로그인·시작하기.
 *    로그인 뒤에는 보던 화면으로 돌아오게 callbackUrl 을 붙인다.
 *  - 지금 보고 있는 탭을 다시 누르면 주소가 그대로라 이동이 없다 — 그때는 맨 위로 올라간다.
 *
 * 2026-12-01 (모바일에서 `로그인` 이 안 보이던 문제)
 *  - 로그인 링크에 `hidden ... sm:inline-flex` 가 걸려 있어서 폭 640px 미만(휴대폰)에서는
 *    `로그인` 이 아예 사라지고 `시작하기` 만 남았다. 이미 가입한 사람은 다시 들어올 길이 없었다.
 *  - 이제 좁은 화면에서도 두 버튼을 나란히 둔다. 대신 휴대폰에서는 좌우 여백·글자를 조금 줄이고
 *    줄바꿈을 막아(whitespace-nowrap) 320px 폭에서도 헤더 한 줄에 들어가게 했다.
 *    자리가 모자라면 사이트 이름만 줄어들고 버튼은 그대로 남는다(로고에 min-w-0, 이름에 truncate).
 */
/**
 * 휴대폰 하단 메뉴 — 8개를 다 늘어놓으면 390px 에서 9~10칸·10~11px 이 되어 손가락으로 누르기 어렵다(2026-12-10 점검).
 * 자금·신청·공고·비교 네 칸만 남기고 나머지(상환·대환·진단·후기)는 `더보기` 패널로 접는다.
 */
const MOBILE_TABS = ["/funds", "/open", "/programs", "/compare"];

export default function NavBar() {
  const pathname = usePathname() || "/";
  const [moreOpen, setMoreOpen] = useState(false);
  const { data: session, status } = useSession();
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const isCurrent = (href: string) => pathname === href;
  const onTabClick = (href: string) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!isCurrent(href)) return;
    e.preventDefault();
    scrollToTop();
  };
  // 로그인·가입 뒤 보던 화면으로 — 홈이면 붙이지 않는다
  const back = pathname === "/" ? "" : `?callbackUrl=${encodeURIComponent(pathname)}`;

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-white/95 backdrop-blur">
        <div className="shell flex h-14 items-center justify-between gap-3">
          <Link href="/" className="flex min-w-0 items-center gap-2" aria-label={`${SITE_NAME} 홈`}>
            <span className="brand-mark shrink-0" aria-hidden="true">
              {SITE_MARK}
              <span />
            </span>
            <span className="truncate text-[15px] font-extrabold tracking-[-0.02em] text-[var(--text)]">{SITE_SHORT_NAME}</span>
          </Link>

          {/* 8칸(2026-12-07 비교 가이드 추가) — 768px 폭에서도 로그인 버튼을 밀지 않게 좌우 여백을 줄이고,
              자리가 모자라면 이 줄 안에서만 가로로 넘긴다(헤더 전체가 밀리지 않는다). */}
          <nav aria-label="주요 메뉴" className="hidden min-w-0 md:block">
            <ul className="flex items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {NAV_ITEMS.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={isActive(item.href) ? "page" : undefined}
                    onClick={onTabClick(item.href)}
                    className={`inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-[8px] px-2 text-[13px] font-semibold transition-colors lg:px-2.5 lg:text-[13.5px] ${
                      isActive(item.href)
                        ? "bg-[var(--accent-soft)] text-[var(--accent-dark)]"
                        : "text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                    }`}
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            {status === "loading" ? (
              <span className="skeleton-shimmer h-8 w-20" aria-hidden="true" />
            ) : session ? (
              <NavUser name={session.user?.name} isAdmin={(session.user as { isAdmin?: boolean } | undefined)?.isAdmin} />
            ) : pathname.startsWith("/auth") ? null : (
              <>
                <Link href={`/auth/login${back}`} className="btn btn-ghost inline-flex h-9 shrink-0 whitespace-nowrap px-2.5 text-[12.5px] sm:px-3 sm:text-[13px]">
                  로그인
                </Link>
                <Link href={`/auth/signup${back}`} className="btn btn-primary h-9 shrink-0 whitespace-nowrap px-3 text-[12.5px] sm:px-3.5 sm:text-[13px]">
                  시작하기
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {moreOpen ? (
        <div className="mobile-more" role="menu" aria-label="더보기 메뉴">
          {NAV_ITEMS.filter((item) => !MOBILE_TABS.includes(item.href)).map((item) => (
            <Link key={item.href} href={item.href} role="menuitem" aria-current={isActive(item.href) ? "page" : undefined} onClick={() => setMoreOpen(false)}>
              {item.label}
            </Link>
          ))}
        </div>
      ) : null}

      <nav aria-label="휴대폰 메뉴" className="mobile-nav">
        {NAV_ITEMS.filter((item) => MOBILE_TABS.includes(item.href)).map((item) => (
          <Link key={item.href} href={item.href} aria-current={isActive(item.href) ? "page" : undefined} onClick={onTabClick(item.href)} aria-label={item.label}>
            {/* 글자 기호(₩ ↺ ⇄ ✓ ✓ ☰ ✎) 대신 선 아이콘 — 다른 세 사이트와 같은 모양 (2026-12-04) */}
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d={item.icon} />
            </svg>
            {item.short}
          </Link>
        ))}
        <button
          type="button"
          aria-expanded={moreOpen}
          aria-label="메뉴 더보기"
          onClick={() => setMoreOpen((open) => !open)}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
          더보기
        </button>
      </nav>
    </>
  );
}
