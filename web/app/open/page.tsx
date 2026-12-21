import type { Metadata } from "next";
import Link from "next/link";
import { facets, getPrograms, isExpired, needsNoticeCheck, sortPrograms, statusOf, todayKst, type Program } from "@/lib/programs";
import { isDesignationOrAward } from "@/lib/fact-labels";
import { listBlurb } from "@/lib/blurb";
import OpenHub, { type OpenHubItem } from "@/components/OpenHub";
import AdGate from "@/components/AdGate";
import { SITE_URL } from "@/lib/site";

/**
 * `/open` — 지금 신청 가능한 지원사업 총정리 (2026-12-03).
 *
 * 검색으로 "소상공인 지원사업 지금 신청" 같은 말을 찾아 들어온 사람이 **한 화면에서 훑고 여러 글을 눌러**
 * 나가게 하는 상시 허브다. 마감된 공고는 여기에도 나오지 않는다(날짜·DB 상태 이중 방어, lib/program-filter.ts).
 *
 * 서버가 `searchParams` 를 읽지 않는다 — 배포 때 만든 HTML 을 그대로 보낸다(Workers 무료 플랜 CPU 10ms,
 * docs/isr-cache.md). D-day 는 브라우저가 오늘 날짜로 다시 센다(components/OpenHub.tsx).
 */
export const revalidate = false;

const TITLE = "지금 신청 가능한 소상공인 지원사업 총정리";
const DESCRIPTION =
  "지금 접수 중인 소상공인·중소기업 지원사업 공고를 마감임박순으로 모았습니다. 7일 안에 끝나는 공고부터 상시 접수까지, 신청 기간과 한도를 한 화면에서 확인하고 원문으로 이동하세요.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/open" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: `${SITE_URL}/open` },
};

export default async function OpenProgramsPage() {
  const all = await getPrograms();
  const today = todayKst();
  const live: Program[] = sortPrograms(all.filter((program) => !isExpired(program, today)), "deadline");

  const items: OpenHubItem[] = live.map((program) => {
    // 카드 소개문은 따로 다듬는다 — 원문 요약의 상투구·줄바꿈이 그대로 나가던 자리(2026-12-15)
    const blurb = listBlurb({
      name: program.name,
      summary: program.summary,
      headline: program.guide?.headline,
      attachmentSummary: program.guide?.attachment_summary || program.attachment_summary,
    });
    const limitText = program.limit_text || program.guide?.limit_text || "";
    return {
      id: program.id,
      name: program.name,
      category: program.category,
      region: program.region,
      provider: program.provider,
      agency: program.agency,
      // 2026-12-20: 목록 HTML 경량화 — 소개문(blurb)이 있으면 긴 원문 요약·해시태그는 싣지 않는다(직렬화 157KB → 절반).
      // 브라우저는 날짜로 상태를 다시 세므로, 오늘 기준으로 센 status 를 넘겨 summary 없이도 상태가 같게 한다.
      summary: blurb ? "" : program.summary.slice(0, 160),
      blurb,
      apply_start: program.apply_start,
      apply_end: program.apply_end,
      // 2026-12-21: 공고문에서 뽑은 마감 시각(HH:MM) — 카드 기간에 병기
      ...(program.deadline_time ? { deadline_time: program.deadline_time } : {}),
      hashtags: [],
      views: program.views,
      status: statusOf(program, today),
      updated_at: program.updated_at,
      limit_text: limitText,
      hasDocuments: Boolean(program.documents?.length || program.guide?.documents?.length),
      // 금액·기간·문서를 못 뽑은 공고 — 카드에 '확인 필요' (2026-12-10)
      needsCheck: needsNoticeCheck(program),
      // 금액이 없는 지정·포상 공고 — '지정·포상(금액 없음)' 배지 (2026-12-20)
      awardOnly: !limitText && isDesignationOrAward({
        name: program.name,
        hashtags: program.hashtags,
        headline: program.guide?.headline,
        summary: program.summary,
      }),
    };
  });
  const { categories } = facets(items);

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        name: TITLE,
        description: DESCRIPTION,
        url: `${SITE_URL}/open`,
        isPartOf: { "@type": "WebSite", name: "비즈모아", url: SITE_URL },
      },
      {
        "@type": "ItemList",
        name: "지금 신청 가능한 지원사업",
        numberOfItems: items.length,
        itemListElement: items.slice(0, 20).map((program, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: program.name,
          url: `${SITE_URL}/programs/${encodeURIComponent(program.id)}`,
        })),
      },
    ],
  };

  return (
    <div className="shell py-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <nav aria-label="위치" className="text-[12.5px] text-[var(--text-subtle)]">
        <Link href="/" className="hover:underline">홈</Link>
        <span aria-hidden="true"> › </span>
        <Link href="/programs" className="hover:underline">지원사업 공고</Link>
        <span aria-hidden="true"> › </span>
        <span aria-current="page" className="text-[var(--text)]">지금 신청 가능한 공고</span>
      </nav>

      <p className="eyebrow mt-4">현재 신청 가능</p>
      <h1 className="mt-2 text-[clamp(1.6rem,3.4vw,2.1rem)] font-extrabold tracking-[-0.04em]">
        지금 신청 가능한 지원사업 총정리
      </h1>
      <p className="lead mt-3">
        기업마당(중소벤처기업부) 공개 공고 중 <strong>오늘 기준으로 신청할 수 있는 것만</strong> 모았습니다. 마감이
        가까운 순서라 위에서부터 보면 놓치기 쉬운 기한을 먼저 챙길 수 있어요. 조건이 맞는지는{" "}
        <Link href="/me" className="font-bold text-[var(--accent-dark)] underline">3분 자가진단</Link>,
        얼마를 빌릴 수 있는지는 <Link href="/funds" className="font-bold text-[var(--accent-dark)] underline">금리 비교표</Link>에서 확인하세요.
      </p>

      {categories.length > 0 ? (
        <div className="mt-5 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[12.5px] font-bold text-[var(--text-subtle)]">분야</span>
          {categories.map((category) => (
            <Link
              key={category}
              href={`/programs?category=${encodeURIComponent(category)}`}
              rel="nofollow"
              className="chip"
            >
              {category}
            </Link>
          ))}
          <Link href="/programs" rel="nofollow" className="chip">검색·필터로 찾기</Link>
        </div>
      ) : null}

      <OpenHub items={items} today={today} />

      <AdGate surface="grid" slot="list-feed" />

      <section className="mt-10 rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface-subtle)] p-5">
        <h2 className="text-[15px] font-extrabold">읽는 순서</h2>
        <ul className="mt-2 space-y-1.5 text-[13px] leading-relaxed text-[var(--text-muted)]">
          <li>· 신청 기간이 지난 공고는 목록에서 빼지만, 주소로 들어오면 참고용으로 열려 있습니다.</li>
          <li>· 금리·한도는 상품마다 다릅니다. 공고 상세의 핵심 요약과 원문 공고문을 함께 보세요.</li>
          <li>· 이 사이트는 공식 기관이 아니며, 지원 여부는 심사에서 정해집니다.</li>
        </ul>
        <p className="mt-3 text-[13px]">
          <Link href="/programs" className="font-semibold text-[var(--accent-dark)] underline underline-offset-2">
            전체 공고 검색으로 가기 →
          </Link>
        </p>
      </section>
    </div>
  );
}
