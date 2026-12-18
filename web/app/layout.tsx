import type { Metadata } from "next";
import Link from "next/link";
import { SessionProvider } from "next-auth/react";
import "./globals.css";
import AstryxProviders from "@/components/AstryxProviders";
import NavBar from "@/components/NavBar";
import FloatingNav from "@/components/FloatingNav";
import AdSenseScript from "@/components/AdSenseScript";
import LeftRailAd from "@/components/LeftRailAd";
import NotOfficialNotice from "@/components/NotOfficialNotice";
import Analytics from "@/components/Analytics";
import MoaSeries from "@/components/MoaSeries";
import { yearHub, yearHubHref } from "@/lib/year-hub";
import { SITE_DESCRIPTION, SITE_MARK, SITE_NAME, SITE_TAGLINE, SITE_URL, TRUST_PAGES, ADSENSE_CLIENT, FUNDS_CHECKED } from "@/lib/site";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${SITE_NAME} — 소상공인 정책자금·지원사업 한곳에`,
    template: `%s | ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  // canonical 은 여기 두지 않는다 — 레이아웃 값은 자기 canonical 이 없는 모든 하위 페이지(404 포함)로 내려가
  // 그 페이지들이 "홈을 가리키는 대체 페이지"로 색인에서 빠졌다(2026-12-12 서치콘솔). 홈은 app/page.tsx 가 정한다.
  alternates: { types: { "application/rss+xml": [{ url: "/rss.xml", title: `${SITE_NAME} 새 지원사업` }] } },
  manifest: "/manifest.webmanifest",
  openGraph: {
    type: "website",
    locale: "ko_KR",
    siteName: SITE_NAME,
    url: SITE_URL,
    title: `${SITE_NAME} — ${SITE_TAGLINE}`,
    description: SITE_DESCRIPTION,
  },
  twitter: { card: "summary_large_image", title: SITE_NAME, description: SITE_DESCRIPTION },
  robots: { index: true, follow: true },
  icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml" }], shortcut: "/icon.svg" },
  verification: {
    ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION && { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION }),
    // 네이버 소유확인 토큰은 공개돼도 무해하다 — 기본값을 이 사이트 것으로 박아 두고, 배포 환경변수가 있으면 그 값이 우선
    other: { "naver-site-verification": process.env.NEXT_PUBLIC_NAVER_SITE_VERIFICATION || "3453958cfaeec3deaec10c77bd6db2d81a2ece69" },
  },
};

const SITE_JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}#org`,
      name: SITE_NAME,
      url: SITE_URL,
      description: SITE_DESCRIPTION,
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}#website`,
      name: SITE_NAME,
      url: SITE_URL,
      inLanguage: "ko-KR",
      publisher: { "@id": `${SITE_URL}#org` },
      potentialAction: {
        "@type": "SearchAction",
        target: `${SITE_URL}/programs?q={search_term_string}`,
        "query-input": "required name=search_term_string",
      },
    },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // GA4 는 운영 배포에서만 — 미리보기·로컬 방문이 통계에 섞이지 않게 (로컬 확인: web/.env.local 에 GA_DEBUG=1)
  // Cloudflare: VERCEL_ENV 가 없으므로 NODE_ENV 로 판단하고, GA ID 는 운영(main) 빌드에만 넣는다
  // (cloudflare-deploy.yml — main 이 아닌 브랜치는 NEXT_PUBLIC_GA_ID 를 비운다). next dev 는 끔
  const vercelEnv = process.env.VERCEL_ENV;
  const gaOn = vercelEnv ? vercelEnv === "production" : process.env.NODE_ENV === "production";
  const gaId = gaOn || process.env.GA_DEBUG === "1" ? process.env.NEXT_PUBLIC_GA_ID : undefined;

  return (
    <html lang="ko">
      <head>
        <meta name="google-adsense-account" content={ADSENSE_CLIENT || undefined} />
        {/* 애드센스 스크립트는 광고 지면이 있는 경로에서만 — 로그인·진단·약관 화면에는 싣지 않는다 */}
        <AdSenseScript clientId={ADSENSE_CLIENT} />
        {/* GA4 — 측정 ID 가 있을 때만. 화면 이동마다 page_type(lib/page-type.ts)을 붙여 보낸다 */}
        {gaId && <Analytics gaId={gaId} />}
        <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"
        />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(SITE_JSON_LD) }} />
      </head>
      <body className="bg-[var(--bg)] text-[var(--text)] antialiased">
        <a href="#main-content" className="skip-link">
          본문으로 바로 가기
        </a>
        <AstryxProviders>
          <SessionProvider>
          <NavBar />
          {/* 본문 위 한 줄 고지 — 다른 모아 사이트와 같은 자리(2026-12-18). 푸터의 긴 고지와 함께 둔다 */}
          <NotOfficialNotice />
          {/* 왼쪽 고정 사이드바 광고 (데스크탑, 실제 본문과 겹치지 않고 240px 스크롤한 뒤에만) */}
          <LeftRailAd />
          <main id="main-content">{children}</main>

          <footer className="mt-20 border-t border-[var(--border)] bg-white">
            <div className="shell py-10">
              <div className="grid gap-8 sm:grid-cols-3">
                <div>
                  <p className="mb-2 flex items-center gap-2 text-[14px] font-extrabold">
                    <span aria-hidden="true" className="grid h-6 w-6 place-items-center rounded-[7px] rounded-bl-[2px] bg-[var(--accent)] text-[11px] text-white">
                      {SITE_MARK}
                    </span>
                    {SITE_NAME}
                  </p>
                  <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">
                    소상공인 정책자금의 금리·한도를 비교하고 상환액을 계산해, 빌리기 전에 판단할 수 있게 돕습니다.
                  </p>
                  <p className="mt-2 text-[12.5px] text-[var(--text-subtle)]">
                    © {new Date().getFullYear()} {SITE_NAME} · 공식 정부 사이트가 아닙니다
                  </p>
                </div>

                <div>
                  <p className="mb-3 text-[12px] font-bold uppercase tracking-[0.08em] text-[var(--text-subtle)]">바로가기</p>
                  <ul className="space-y-2 text-[13.5px]">
                    <li><Link href="/funds" className="text-[var(--text-muted)] hover:text-[var(--accent-dark)]">정책자금 금리 비교</Link></li>
                    <li><Link href="/calculator/repay" className="text-[var(--text-muted)] hover:text-[var(--accent-dark)]">상환 계산기</Link></li>
                    <li><Link href="/calculator/refinance" className="text-[var(--text-muted)] hover:text-[var(--accent-dark)]">대환대출 절감 계산기</Link></li>
                    <li><Link href="/me" className="text-[var(--text-muted)] hover:text-[var(--accent-dark)]">3분 자가진단</Link></li>
                    <li><Link href="/compare" className="text-[var(--text-muted)] hover:text-[var(--accent-dark)]">비교 가이드</Link></li>
                    <li><Link href="/open" className="text-[var(--text-muted)] hover:text-[var(--accent-dark)]">지금 신청 가능한 공고</Link></li>
                    <li><Link href="/programs" className="text-[var(--text-muted)] hover:text-[var(--accent-dark)]">지원사업 공고</Link></li>
                    <li><Link href="/community" className="text-[var(--text-muted)] hover:text-[var(--accent-dark)]">후기·건의 게시판</Link></li>
                    {/* 11~2월에만 — 내년 대비 허브 (lib/year-hub.ts) */}
                    {yearHub().active ? (
                      <li>
                        <Link href={yearHubHref(yearHub().year)} className="font-semibold text-[var(--accent-dark)] hover:underline">
                          {yearHub().year}년 정책자금 준비
                        </Link>
                      </li>
                    ) : null}
                  </ul>
                </div>

                <div>
                  <p className="mb-3 text-[12px] font-bold uppercase tracking-[0.08em] text-[var(--text-subtle)]">사이트 정보</p>
                  <ul className="space-y-2 text-[13.5px]">
                    {TRUST_PAGES.map((page) => (
                      <li key={page.href}>
                        <Link href={page.href} className="text-[var(--text-muted)] hover:text-[var(--accent-dark)]">
                          {page.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 text-[12px] leading-relaxed text-[var(--text-subtle)]">
                    정책자금 금리 기준일 {FUNDS_CHECKED} · 출처: 소상공인시장진흥공단
                  </p>
                </div>
              </div>

              <p className="mt-8 border-t border-[var(--border)] pt-6 text-center text-[12.5px] leading-relaxed text-[var(--text-subtle)]">
                본 사이트는 공공데이터를 활용한 정보 제공 서비스이며, 소상공인시장진흥공단·중소벤처기업부의 공식 사이트가 아닙니다.
                대출 가능 여부와 실제 금리·한도는 심사 결과에 따라 달라집니다.
              </p>

              {/* 모아 시리즈 — 네 사이트를 서로 잇는다 (2026-12-04) */}
              <MoaSeries current="biz" />
            </div>
          </footer>
          <FloatingNav />
          </SessionProvider>
        </AstryxProviders>
      </body>
    </html>
  );
}
