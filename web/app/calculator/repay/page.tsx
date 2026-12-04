import type { Metadata } from "next";
import AdGate from "@/components/AdGate";
import Link from "next/link";
import type { RatePreset } from "@/components/RepayCalculator";
import { RepayCalculatorWithQuery } from "@/components/QueryPrefill";
import RepayExamples from "@/components/RepayExamples";
import RelatedPrograms from "@/components/RelatedPrograms";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import { loadCalcRules } from "@/lib/calc-config";
import { fundsWithRules } from "@/lib/funds";
import { getPrograms } from "@/lib/programs";
import { pickRelated } from "@/lib/related";

// 상환구조·금리 프리셋은 Supabase biz_calc_rules(repay·funds)에서 읽는다 — 없으면 web/data/calc-rules.json 기본값.
// 배포 때 만든 HTML 을 그대로 보낸다 — 시간 갱신(ISR) 없음(docs/isr-cache.md).
export const revalidate = false;

export const metadata: Metadata = {
  title: "정책자금 상환 계산기 — 월 납부액·총 이자",
  description:
    "소상공인 정책자금 상환액을 계산하세요. 대출금·금리·거치기간·상환기간과 소진공 표준 상환구조(70% 3개월 분할 + 30% 만기), 보증료를 반영해 월 납부액과 총 이자를 보여 줍니다.",
  alternates: { canonical: "/calculator/repay" },
  openGraph: {
    title: "정책자금 상환 계산기 — 월 납부액·총 이자",
    description: "대출금·금리·거치기간을 넣으면 소진공 표준 상환구조로 월 납부액과 총 이자를 계산합니다.",
    url: `${SITE_URL}/calculator/repay`,
    siteName: SITE_NAME,
    locale: "ko_KR",
  },
};

export default async function RepayPage() {
  const rules = await loadCalcRules();
  const products = fundsWithRules(rules.funds);
  const presets: RatePreset[] = rules.repay.ratePresetFundIds
    .map((id) => products.find((fund) => fund.id === id))
    .filter((fund): fund is NonNullable<typeof fund> => Boolean(fund))
    .map((fund) => ({ rate: fund.rate, label: `${fund.name.replace(/\s*\(.+\)$/, "")} ${fund.rate}%` }));

  // 조견표에 쓸 대표 금리 3개 — 실제로 비교하는 상품(일반경영안정·혁신성장·신용취약)의 금리.
  // 재해·거제 같은 특수 고정금리(1~2%)는 일반 사장님의 예시로 보기 어려우니 표에서 뺀다.
  const exampleIds = [rules.repay.defaultFundId, "innovation-growth", "credit-weak"];
  const exampleRates = exampleIds
    .map((id) => products.find((fund) => fund.id === id))
    .filter((fund): fund is NonNullable<typeof fund> => Boolean(fund))
    .map((fund) => ({ rate: fund.rate, label: fund.name.replace(/\s*\(.+\)$/, "") }))
    .filter((item, index, list) => list.findIndex((other) => other.rate === item.rate) === index);

  const related = pickRelated(await getPrograms().catch(() => []), {
    category: "금융",
    keywords: ["정책자금", "융자", "경영안정", "대환", "이자"],
    limit: 3,
  });

  const FAQ = [
    {
      q: "소진공 정책자금은 어떻게 갚나요?",
      a: `기본은 대출기간 ${rules.repay.standard.termYears}년 이내(거치 ${rules.repay.standard.graceYears}년 포함)입니다. 거치기간에는 이자만 내고, 그 뒤 원금의 ${Math.round(
        rules.repay.standard.splitRatio * 100,
      )}%를 ${rules.repay.standard.splitIntervalMonths}개월마다 나눠 갚으며 나머지는 만기에 한 번에 갚습니다.`,
    },
    {
      q: "거치기간이 길면 유리한가요?",
      a: "당장의 월 납부액은 줄지만 그동안 이자가 계속 쌓여 총 이자는 늘어납니다. 계산기에서 거치 1년·2년을 바꿔 총 이자를 비교해 보세요.",
    },
    {
      q: "보증료는 왜 따로인가요?",
      a: "대리대출은 은행이 아니라 지역신용보증재단 등의 보증서로 대출을 실행합니다. 보증기관이 잔액에 대해 연 단위로 받는 보증료가 이자와 별도로 붙습니다.",
    },
  ];

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        name: "정책자금 상환 계산기",
        applicationCategory: "FinanceApplication",
        operatingSystem: "Web",
        url: `${SITE_URL}/calculator/repay`,
        description: "소상공인 정책자금의 월 납부액과 총 이자를 계산합니다.",
        offers: { "@type": "Offer", price: "0", priceCurrency: "KRW" },
      },
      {
        "@type": "FAQPage",
        mainEntity: FAQ.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: { "@type": "Answer", text: item.a },
        })),
      },
    ],
  };

  return (
    <div className="shell py-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <p className="eyebrow">계산기</p>
      <h1 className="mt-2 text-[clamp(1.6rem,3.4vw,2.1rem)] font-extrabold tracking-[-0.04em]">정책자금 상환 계산기</h1>
      <p className="lead mt-3">
        빌리면 매달 얼마를 갚게 되는지, 이자로 얼마를 더 내는지 계산합니다. 소진공 기본 구조({rules.repay.standard.termYears}년·거치{" "}
        {rules.repay.standard.graceYears}년·{Math.round(rules.repay.standard.splitRatio * 100)}% 분할·{100 - Math.round(rules.repay.standard.splitRatio * 100)}% 만기)가
        미리 들어가 있습니다.
      </p>

      <section className="mt-7">
        <RepayCalculatorWithQuery rules={rules.repay} presets={presets} />
      </section>

      {/* 결과를 본 뒤 — 지금 신청할 수 있는 공고로 이어 준다 */}
      <div className="mt-8">
        <RelatedPrograms
          programs={related}
          title="내 대출 조건, 지금 신청할 수 있는 공고"
          note="정책자금 융자사업 공고 중 접수 중인 것입니다. 금리·한도는 상품마다 다르니 공고 상세에서 확인하세요."
          moreHref="/programs?category=금융"
          moreLabel="금융 분야 공고 전체 →"
        />
      </div>

      {/* 조견표 — 계산기를 만지지 않아도 읽히는 표(에이전트 인용용) */}
      <div className="mt-4">
        <RepayExamples rules={rules.repay} rates={exampleRates} />
      </div>

      <AdGate surface="in-article" slot="calc-mid" />

      <section className="mt-12">
        <h2 className="text-[18px] font-extrabold">자주 묻는 질문</h2>
        <dl className="mt-3 space-y-3">
          {FAQ.map((item) => (
            <div key={item.q} className="card border border-[var(--border)] p-4">
              <dt className="text-[14px] font-bold">{item.q}</dt>
              <dd className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--text-muted)]">{item.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="mt-8 flex flex-wrap gap-2">
        <Link href="/funds" className="btn btn-ghost h-9 text-[13.5px]">금리 비교표</Link>
        <Link href="/calculator/refinance" className="btn btn-ghost h-9 text-[13.5px]">대환 절감 계산</Link>
        <Link href="/me" className="btn btn-primary h-9 text-[13.5px]">내가 받을 수 있는 자금</Link>
      </div>
    </div>
  );
}
