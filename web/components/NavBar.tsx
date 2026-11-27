"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_ITEMS, SITE_NAME, SITE_SHORT_NAME } from "@/lib/site";

/** 상단 메뉴 + 휴대폰 하단 메뉴. 현재 화면은 aria-current 로 표시한다. */
export default function NavBar() {
  const pathname = usePathname() || "/";
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-white/95 backdrop-blur">
        <div className="shell flex h-14 items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2 shrink-0" aria-label={`${SITE_NAME} 홈`}>
            <span
              aria-hidden="true"
              className="grid h-8 w-8 place-items-center rounded-[9px] rounded-bl-[3px] bg-[var(--accent)] text-[15px] font-extrabold text-white"
            >
              ₩
            </span>
            <span className="text-[15px] font-extrabold tracking-[-0.02em] text-[var(--text)]">{SITE_SHORT_NAME}</span>
          </Link>

          <nav aria-label="주요 메뉴" className="hidden md:block">
            <ul className="flex items-center gap-1">
              {NAV_ITEMS.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={isActive(item.href) ? "page" : undefined}
                    className={`inline-flex h-9 items-center rounded-[8px] px-3 text-[14px] font-semibold transition-colors ${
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

          <Link
            href="/me"
            className="hidden md:inline-flex h-9 items-center rounded-[8px] bg-[var(--accent)] px-3.5 text-[13.5px] font-bold text-white hover:bg-[var(--accent-dark)]"
          >
            3분 자가진단
          </Link>
        </div>
      </header>

      <nav aria-label="휴대폰 메뉴" className="mobile-nav">
        {NAV_ITEMS.slice(0, 5).map((item) => (
          <Link key={item.href} href={item.href} aria-current={isActive(item.href) ? "page" : undefined}>
            <span aria-hidden="true">{item.icon}</span>
            {item.label}
          </Link>
        ))}
      </nav>
    </>
  );
}
