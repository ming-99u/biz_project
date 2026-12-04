import type { Metadata } from "next";
import Link from "next/link";
import AdGate from "@/components/AdGate";
import { loadCalcRules } from "@/lib/calc-config";
import { compareContext, compareGuides } from "@/lib/compare";
import { SITE_NAME, SITE_URL } from "@/lib/site";

// 배포 때 만든 HTML 을 그대로 보낸다 — 시간 갱신(ISR) 없음(docs/isr-cache.md).
export const revalidate = false;

export const metadata: Metadata = {
  title: "비교 가이드 — 정책자금·대환, 어느 쪽이 유리한가",
  description:
    "정책 대환 vs 시중은행 대환 손익분기, 일반경영안정자금 vs 긴급경영안정자금, 창업 초기 vs 성장 단계 자금을 숫자로 비교합니다.",
  alternates: { canonical: "/compare" },
  openGraph: {
    title: "비교 가이드 — 정책자금·대환, 어느 쪽이 유리한가",
    description: "정책 대환 vs 시중은행 대환, 일반경영안정자금 vs 긴급경영안정자금을 숫자로 비교합니다.",
    url: `${SITE_URL}/compare`,
    siteName: SITE_NAME,
    locale: "ko_KR",
  },
};

export default async function CompareIndexPage() {
  const rules = await loadCalcRules();
  const guides = compareGuides(compareContext(rules));

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "비교 가이드",
    url: `${SITE_URL}/compare`,
    description: "소상공인 정책자금·대환 상품을 상황별로 비교한 가이드",
    hasPart: guides.map((guide) => ({
      "@type": "Article",
      headline: guide.title,
      url: `${SITE_URL}/compare/${guide.slug}`,
      description: guide.description,
    })),
  };

  return (
    <div className="shell py-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <p className="eyebrow">비교 가이드</p>
      <h1 className="mt-2 text-[clamp(1.6rem,3.4vw,2.1rem)] font-extrabold tracking-[-0.04em]">
        어느 쪽이 유리한가 — 숫자로 비교
      </h1>
      <p className="lead mt-3">
        공고는 마감되면 사라지지만, &ldquo;내 상황엔 어느 자금이 맞나&rdquo;는 계속 검색됩니다. 금리·한도·준비물을 같은
        기준({rules.funds.quarterLabel} 금리표)으로 나란히 놓았습니다.
      </p>

      <ul className="mt-7 grid gap-3">
        {guides.map((guide) => (
          <li key={guide.slug} className="card border border-[var(--border)] p-5">
            <p className="text-[12px] font-bold text-[var(--accent-dark)]">{guide.eyebrow}</p>
            <h2 className="mt-1 text-[17px] font-extrabold leading-snug">
              <Link href={`/compare/${guide.slug}`} className="hover:underline">
                {guide.title}
              </Link>
            </h2>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--text-muted)]">{guide.summary}</p>
            <p className="mt-2 text-[12px] text-[var(--text-subtle)]">
              {guide.left} · {guide.right} · 확인 {guide.checkedAt}
            </p>
          </li>
        ))}
      </ul>

      <AdGate surface="grid" slot="list-feed" />

      <section className="mt-10 rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface-subtle)] p-5 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
        <p className="font-bold text-[var(--text)]">자료 기준</p>
        <p className="mt-1">
          {rules.funds.quarterLabel} 기준금리 {rules.funds.baseRate}% · 확인 {rules.funds.checkedAt} · 출처:
          소상공인시장진흥공단 금리안내, 중소벤처기업부 융자사업 공고
        </p>
        <p className="mt-1">
          글의 숫자는 기준값이 바뀌면 함께 갱신됩니다. 실제 지원 여부·금리·한도는 심사에서 정해지며, 이 사이트는
          공식 기관이 아닙니다.
        </p>
      </section>
    </div>
  );
}
