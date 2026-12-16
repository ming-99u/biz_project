import type { Metadata } from "next";
import Link from "next/link";
import { todayKst } from "@/lib/programs";
import { CARD_FACETS, FIRST_PAGE, firstPage, listCounts } from "@/lib/program-list";
import ProgramsBrowser from "@/components/ProgramsBrowser";
import { SITE_NAME, SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "지원사업 공고 — 소상공인·중소기업 자금 공고 모음",
  description:
    "기업마당(중소벤처기업부) 공개 데이터로 모은 소상공인·중소기업 지원사업 공고를 분야·지역·상태로 찾아보세요. 신청 기간과 원문 링크를 함께 보여 드립니다.",
  alternates: { canonical: "/programs" },
  openGraph: {
    title: "지원사업 공고 — 소상공인·중소기업 자금 공고 모음",
    description: "기업마당 공개 데이터로 모은 소상공인·중소기업 지원사업 공고를 분야·지역·상태로 찾아보세요.",
    url: `${SITE_URL}/programs`,
    siteName: SITE_NAME,
    locale: "ko_KR",
  },
  twitter: {
    card: "summary_large_image",
    title: "지원사업 공고 — 소상공인·중소기업 자금 공고 모음",
    description: "기업마당 공개 데이터로 모은 지원사업 공고를 분야·지역·상태로 찾아보세요.",
  },
};

// 배포 때 만든 HTML 을 그대로 보낸다(시간 갱신 없음, docs/isr-cache.md).
// 조건(`?q=&region=&status=&category=`)은 서버가 읽지 않는다 — 브라우저가 읽어 거른다(components/ProgramsBrowser.tsx).
export const revalidate = false;

/**
 * 목록 화면 — **첫 20장만 서버가 그리고**, 나머지는 브라우저가 `/api/programs` 에서 받아 이어 붙인다.
 *
 * 2026-12-16: 전에는 카드 202장을 브라우저로 한꺼번에 넘겨 HTML 이 569KB 였고(그 대부분이 카드 JSON
 * 306KB), 캐시가 빈 요청은 그 큰 HTML 을 그 자리에서 다시 그리다 CPU 10ms 를 넘겨 500·503 이 났다.
 * 지금 서버가 요청마다 하는 일은 **잘라 넘기기와 날짜로 마감 세기**뿐이다 — 카드로 다듬는 일은
 * 시작할 때 한 번(lib/program-list.ts) 한다. 첫 화면·색인 링크는 예전과 같다.
 */
export default async function ProgramsPage() {
  const today = todayKst();
  const { total, expired, live } = listCounts(today);
  const first = firstPage(today, FIRST_PAGE);

  return (
    <div className="shell py-10">
      <p className="eyebrow">지원사업 공고</p>
      <h1 className="mt-2 text-[clamp(1.6rem,3.4vw,2.1rem)] font-extrabold tracking-[-0.04em]">
        지금 접수 중인 공고
      </h1>
      <p className="lead mt-3">
        기업마당 공개 API 에서 받은 공고 {total}건 가운데 마감된 {expired}건을 빼고 {live}건을 보여 드립니다. 지금 신청할 수 있는 것만 한눈에 보려면{" "}
        <Link href="/open" className="font-bold text-[var(--accent-dark)] underline">지금 신청 가능한 공고 총정리</Link>, 조건이 맞는지와 얼마를
        빌릴 수 있는지는 <Link href="/me" className="font-bold text-[var(--accent-dark)] underline">자가진단</Link>으로 확인하세요.
      </p>

      {/* 검색 · 필터 · 목록 — `?q=`·`?category=`·`?region=`·`?status=` 로 정해지는 부분은 브라우저가 고른다 */}
      <ProgramsBrowser
        items={first}
        total={total}
        liveCount={live}
        expiredCount={expired}
        categories={CARD_FACETS.categories}
        regions={CARD_FACETS.regions}
        today={today}
      />

      {/* 목록 광고는 4번째 카드 뒤 인피드로 옮겼다(2026-12-04) — 목록 끝 광고는 거의 보이지 않았다.
          components/ProgramsBrowser.tsx 가 LIST_AD_AFTER 자리에 그린다 */}

      <p className="mt-6 text-[12px] leading-relaxed text-[var(--text-subtle)]">
        출처: 기업마당(중소벤처기업부) 지원사업정보 공개 API · 마감된 공고는 제공되지 않습니다 · 공고 원문과 첨부는 각 공고의 원문 링크에서 확인하세요.
      </p>
    </div>
  );
}
