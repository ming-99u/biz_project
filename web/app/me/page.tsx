import type { Metadata } from "next";
import Link from "next/link";
import SelfCheck from "@/components/SelfCheck";
import FundRateTable from "@/components/FundRateTable";
import RelatedPrograms from "@/components/RelatedPrograms";
import { loadCalcRules } from "@/lib/calc-config";
import { fundsWithRules } from "@/lib/funds";
import { getPrograms } from "@/lib/programs";
import { pickRelated } from "@/lib/related";
import { selfCheckPrefill, type SearchParamsLike } from "@/lib/prefill";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "3분 자가진단 — 받을 수 있는 정책자금과 제외 사유",
  description:
    "업종·업력·연매출·상시근로자·신용점수·지역을 넣으면 소상공인 정책자금 18개 상품 중 받을 수 있는 자금, 확인이 필요한 자금, 제외 사유를 알려 드립니다.",
  alternates: { canonical: "/me" },
  robots: { index: true, follow: true },
};

// 소상공인 기준·금리표는 Supabase biz_calc_rules 에서 읽는다 — 없으면 web/data/calc-rules.json 기본값.
// 개인 조건은 브라우저에서만 다룬다(서버에 남기지 않음). 껍데기는 배포 때 만든 그대로 보낸다.
export const revalidate = false;

export default async function SelfCheckPage({ searchParams }: { searchParams: Promise<SearchParamsLike> }) {
  const rules = await loadCalcRules();
  const products = fundsWithRules(rules.funds);
  // URL 파라미터 프리필 — `?type=retail&revenue=80000000&credit=850&flags=woman`
  const initial = selfCheckPrefill(await searchParams);

  const related = pickRelated(await getPrograms().catch(() => []), {
    category: "금융",
    keywords: ["소상공인", "정책자금", "융자", "경영안정"],
    limit: 4,
  });

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "소상공인 정책자금 3분 자가진단",
    applicationCategory: "FinanceApplication",
    operatingSystem: "Web",
    url: `${SITE_URL}/me`,
    description: "업종·매출·신용점수로 받을 수 있는 정책자금과 제외 사유를 확인합니다.",
    offers: { "@type": "Offer", price: "0", priceCurrency: "KRW" },
  };

  return (
    <div className="shell py-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <p className="eyebrow">3분 자가진단</p>
      <h1 className="mt-2 text-[clamp(1.6rem,3.4vw,2.1rem)] font-extrabold tracking-[-0.04em]">내가 받을 수 있는 정책자금은?</h1>
      <p className="lead mt-3">
        조건을 넣으면 {products.length}개 상품을 <strong className="text-[var(--ok)]">조건 충족</strong>·<strong className="text-[var(--warn)]">확인 필요</strong>·
        제외로 나눠 보여 드립니다. 왜 안 되는지(제외 사유)까지 함께 알려 드려요.
      </p>

      <section className="mt-7">
        <SelfCheck rules={rules["self-check"]} products={products} initial={initial} />
      </section>

      {/* 결과를 본 뒤 — 지금 신청할 수 있는 공고 */}
      <div className="mt-8">
        <RelatedPrograms
          programs={related}
          title="진단 결과와 함께 볼 모집 중 공고"
          note="정책자금 융자사업 공고 중 지금 접수 중인 것입니다. 세부 자격은 공고문에서 확인하세요."
          moreHref="/programs?category=금융"
          moreLabel="금융 분야 공고 전체 →"
        />
      </div>

      {/* 조견표 — 자가진단을 하지 않아도 읽히는 18개 상품 금리·한도 표 */}
      <div className="mt-4">
        <FundRateTable products={products} quarterLabel={rules.funds.quarterLabel} baseRate={rules.funds.baseRate} />
      </div>

      <div className="mt-8 flex flex-wrap gap-2">
        <Link href="/funds" className="btn btn-ghost h-9 text-[13.5px]">금리 비교표에서 자세히</Link>
        <Link href="/calculator/repay" className="btn btn-ghost h-9 text-[13.5px]">월 상환액 계산</Link>
        <Link href="/calculator/refinance" className="btn btn-primary h-9 text-[13.5px]">대환 절감 계산</Link>
      </div>
    </div>
  );
}
