import type { Metadata } from "next";
import AdGate from "@/components/AdGate";
import Link from "next/link";
import RefinanceCalculator from "@/components/RefinanceCalculator";
import RefinanceExamples from "@/components/RefinanceExamples";
import RelatedPrograms from "@/components/RelatedPrograms";
import { SITE_URL } from "@/lib/site";
import { loadCalcRule } from "@/lib/calc-config";
import { getPrograms } from "@/lib/programs";
import { pickRelated } from "@/lib/related";
import { refinancePrefill, type SearchParamsLike } from "@/lib/prefill";

// 대환대출 금리는 Supabase biz_calc_rules(slug='refinance')에서 읽는다 — 없으면 web/data/calc-rules.json 기본값.
// 배포 때 만든 HTML 을 그대로 보낸다 — 시간 갱신(ISR) 없음(docs/isr-cache.md).
export const revalidate = false;

export const metadata: Metadata = {
  title: "대환대출 절감 계산기 — 4.50%로 갈아타면 얼마 아끼나",
  description:
    "고금리 대출을 소상공인 정책 대환대출(연 4.50% 고정)로 바꿨을 때 월 납부액과 총 이자가 얼마나 줄어드는지 계산하세요. 중도상환수수료와 손익분기 개월도 함께 보여 줍니다.",
  alternates: { canonical: "/calculator/refinance" },
};

export default async function RefinancePage({ searchParams }: { searchParams: Promise<SearchParamsLike> }) {
  const rules = await loadCalcRule("refinance");
  // URL 파라미터 프리필 — `?balance=50000000&oldRate=9.5&years=5`
  const initial = refinancePrefill(await searchParams);

  const related = pickRelated(await getPrograms().catch(() => []), {
    category: "금융",
    keywords: ["대환", "고금리", "만기연장", "이자", "정책자금"],
    limit: 4,
  });

  // 자주 묻는 질문 — 상환 계산기와 같이 화면과 FAQPage 구조화 데이터가 같은 배열을 쓴다 (2026-12-02 추가: 이 계산기만 FAQ 가 없었다)
  const FAQ = [
    {
      q: "어떤 대출을 대환할 수 있나요?",
      a: `은행·저축은행·카드사 등에서 받은 고금리 사업자 대출을 정책 대환대출(연 ${rules.rate}% 고정)로 바꾸는 상품입니다. 실제 대상·한도·접수 기간은 소상공인시장진흥공단의 분기별 대환대출 공고에서 정해지므로, 신청 전에 공고의 자격 요건을 확인하세요.`,
    },
    {
      q: "중도상환수수료는 어떻게 계산하나요?",
      a: "이 계산기는 대출 잔액에 수수료율을 곱한 값을 넣습니다(수수료 = 잔액 × 수수료율). 실제 중도상환수수료는 남은 기간에 비례해 깎이는 경우가 많아, 여기 나온 금액은 낼 수 있는 최대치로 보세요. 정확한 금액은 기존 대출을 받은 금융기관에 문의해야 합니다.",
    },
    {
      q: "수수료 회수 개월은 무슨 뜻인가요?",
      a: "대환으로 매달 아끼는 금액이 중도상환수수료를 메우는 데 걸리는 기간입니다. 수수료가 0원이면 바로 이득이고, 남은 만기가 회수 개월보다 짧으면 수수료를 다 회수하기 전에 대출이 끝납니다.",
    },
  ];

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        name: "대환대출 절감 계산기",
        applicationCategory: "FinanceApplication",
        operatingSystem: "Web",
        url: `${SITE_URL}/calculator/refinance`,
        description: "고금리 대출을 정책 대환대출로 바꿨을 때의 이자 절감액을 계산합니다.",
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
      <h1 className="mt-2 text-[clamp(1.6rem,3.4vw,2.1rem)] font-extrabold tracking-[-0.04em]">대환대출 절감 계산기</h1>
      <p className="lead mt-3">
        지금 갚고 있는 고금리 대출과 {rules.rate}% 정책 대환대출을 같은 기간으로 비교합니다. 월 납부액과 총 이자가 얼마나 줄어드는지,
        중도상환수수료까지 넣어 순이익을 계산하세요.
      </p>

      <section className="mt-7">
        <RefinanceCalculator rules={rules} initial={initial} />
      </section>

      {/* 결과를 본 뒤 — 대환 대상 공고로 이어 준다 */}
      <div className="mt-8">
        <RelatedPrograms
          programs={related}
          title="대환·정책자금 공고 중 접수 중인 것"
          note="대환대출은 분기별 접수라 공고가 열렸을 때 신청해야 합니다. 마감이 가까운 순서로 골랐습니다."
          moreHref="/programs?category=금융"
          moreLabel="금융 분야 공고 전체 →"
        />
      </div>

      {/* 조견표 — 잔액·금리별 절감액(에이전트 인용용 정적 표) */}
      <div className="mt-4">
        <RefinanceExamples rules={rules} />
      </div>

      <AdGate surface="in-article" slot="calc-mid" />

      <section className="mt-12 rounded-[var(--r-lg)] border border-[var(--border)] p-5">
        <h2 className="text-[16px] font-extrabold">대환대출, 이런 경우에 노려볼 만합니다</h2>
        <ul className="mt-2 space-y-1.5 text-[13.5px] leading-relaxed text-[var(--text-muted)]">
          <li>· 은행·카드·저축은행 대출 금리가 7%를 넘고, 만기가 얼마 남지 않았다.</li>
          <li>· 만기연장 심사에서 거절되거나 한도가 줄어들었다.</li>
          <li>· 신용점수가 중·저신용 구간(NCB 839점 이하)에 들어간다.</li>
          <li>· 여러 고금리 대출을 하나로 합쳐 매달 갚는 돈을 줄이고 싶다.</li>
        </ul>
        <p className="mt-2 text-[12.5px] text-[var(--text-subtle)]">
          대환은 새 대출로 기존 대출을 먼저 갚는 구조라, 기존 대출의 중도상환수수료와 대환 가능 여부를 은행에 먼저 확인해야 합니다.
        </p>
      </section>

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
        <Link href="/funds" className="btn btn-ghost h-9 text-[13.5px]">대환대출 금리 보기</Link>
        <Link href="/calculator/repay" className="btn btn-ghost h-9 text-[13.5px]">상환액 계산</Link>
        <Link href="/me" className="btn btn-primary h-9 text-[13.5px]">대환 대상인지 진단</Link>
      </div>
    </div>
  );
}
