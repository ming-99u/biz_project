import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import AdGate from "@/components/AdGate";
import RelatedPrograms from "@/components/RelatedPrograms";
import TrustBox from "@/components/TrustBox";
import { loadCalcRules } from "@/lib/calc-config";
import { FUNDS, fundById, fundsWithRules, rateText, rateWithPreference, type FundProduct } from "@/lib/funds";
import { getPrograms } from "@/lib/programs";
import { pickRelated } from "@/lib/related";
import { metaDescription, SITE_URL } from "@/lib/site";

/**
 * 정책자금 상품별 페이지 — 18개 자금의 대상·금리·한도·기간·신청 방법을 각각 한 장으로.
 *
 * 왜: 18개 상품 이름은 사람들이 그대로 검색한다("혁신성장촉진자금 한도", "신용취약소상공인자금 자격").
 * 금리 비교표 한 장으로는 그 검색에 답하지 못하므로, 상품마다 정적 페이지를 만들어 사이트맵에 넣는다.
 * 숫자는 lib/fund-terms.ts 의 공고문 값 + 분기 금리표(DB 덮어쓰기)를 쓴다 — 추측값은 넣지 않는다.
 */
export const revalidate = false;

export function generateStaticParams() {
  return FUNDS.map((fund) => ({ slug: fund.id }));
}

export const dynamicParams = false;

type PageProps = { params: Promise<{ slug: string }> };

function repayExample(fund: FundProduct): { grace: number; repay: number; principal: number } {
  // 기간 문구에서 거치·상환 햇수를 읽는다 (예: "운전 5년(거치 2년) · 시설 8년(거치 3년)" → 2년 거치 + 3년 상환)
  const grace = Number(fund.termText.match(/거치\s*(\d+)\s*년/)?.[1] ?? 0);
  const total = Number(fund.termText.match(/(\d+)\s*년/)?.[1] ?? 5);
  const repay = Math.max(total - grace, 1);
  const limit = fund.limitAnnualManwon ?? 5000;
  const principal = Math.max(1000, Math.min(limit, 5000));
  return { grace, repay, principal };
}

async function fundPageData(slug: string) {
  const rules = await loadCalcRules();
  const products = fundsWithRules(rules.funds);
  const fund = products.find((item) => item.id === slug) ?? fundById(slug);
  return { rules, products, fund };
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const { fund, rules } = await fundPageData(decodeURIComponent(slug));
  if (!fund) return { title: "자금을 찾을 수 없습니다" };
  const title = `${fund.name} — 대상·금리 ${rateText(fund.rate)}·한도 ${fund.limitText}`;
  const description = metaDescription(
    `${fund.name}은 ${fund.channel} 상품입니다. ${rules.funds.quarterLabel} 적용금리 ${rateText(fund.rate)}, 한도 ${fund.limitText}, 기간 ${fund.termText}. 대상과 신청 방법, 상환액 계산까지 한 장에 정리했습니다.`,
  );
  return {
    title,
    description,
    alternates: { canonical: `/funds/${fund.id}` },
    openGraph: { title, description, url: `${SITE_URL}/funds/${fund.id}`, type: "article" },
  };
}

export default async function FundDetailPage({ params }: PageProps) {
  const { slug } = await params;
  const { rules, products, fund } = await fundPageData(decodeURIComponent(slug));
  if (!fund) notFound();

  const { grace, repay, principal } = repayExample(fund);
  const discounted = rateWithPreference(fund, rules.funds.maxPreferentialRate);
  const siblings = products.filter((item) => item.id !== fund.id && item.group === fund.group).slice(0, 4);
  const related = pickRelated(await getPrograms().catch(() => []), {
    category: "금융",
    keywords: [fund.name, fund.group, "정책자금", "융자"],
    limit: 3,
  });
  const calculatorHref = `/calculator/repay?principal=${principal * 10_000}&rate=${fund.rate}&grace=${grace}&term=${repay}`;

  const FAQ = [
    {
      q: `${fund.name} 한도는 얼마인가요?`,
      a: `공고 기준 ${fund.limitText}입니다. 다만 소진공 정책자금 대출잔액과 신규 대출예정액을 합쳐 기업당 운전자금 5억원(시설자금 포함 10억원) 이내로 운용하므로, 이미 받은 자금이 있으면 그만큼 줄어듭니다. 실제 금액은 심사에서 정해집니다.`,
    },
    {
      q: `금리는 ${rateText(fund.rate)}로 고정인가요?`,
      a:
        fund.rateType === "고정"
          ? `이 자금은 고정금리 ${rateText(fund.rate)}입니다. 기준금리가 바뀌어도 대출금리는 그대로입니다.`
          : `기준금리 ${rateText(fund.baseRate ?? rules.funds.baseRate)}에 가산금리 ${fund.spread ?? 0}%p를 더한 변동금리입니다. 기준금리는 분기마다 바뀌므로 대출금리도 함께 바뀔 수 있습니다. 우대금리를 모두 받으면 최대 ${rateText(discounted)}까지 내려갑니다.`,
    },
    {
      q: "어디에 신청하나요?",
      a:
        fund.channel === "직접대출"
          ? "소상공인정책자금 누리집(ols.semas.or.kr)에서 온라인 접수하거나 소진공 지역센터(전국 80곳)에 방문 접수합니다. 소진공이 사업성·신용도를 종합평가해 대출 여부와 금액을 정합니다."
          : "소상공인정책자금 누리집(ols.semas.or.kr)에서 온라인 접수하거나 소진공 지역센터에 방문 접수합니다. 소진공이 지원 대상 여부를 확인하고, 보증기관(지역신용보증재단 등)의 보증서로 은행이 대출을 실행합니다.",
    },
    {
      q: "언제 접수하나요?",
      a: "2026년 기준 대리대출은 1월 5일, 직접대출은 1월 12일 접수를 시작했습니다. 자금별로 예산이 소진되면 마감되므로, 소진공 공지와 아래 지원사업 공고에서 접수 기간을 확인하세요.",
    },
  ];

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "홈", item: SITE_URL },
          { "@type": "ListItem", position: 2, name: "정책자금 금리 비교", item: `${SITE_URL}/funds` },
          { "@type": "ListItem", position: 3, name: fund.name, item: `${SITE_URL}/funds/${fund.id}` },
        ],
      },
      {
        "@type": "LoanOrCredit",
        name: fund.name,
        description: `${fund.target} 대상 ${fund.channel} 상품. 한도 ${fund.limitText}, 적용금리 ${rateText(fund.rate)}.`,
        url: `${SITE_URL}/funds/${fund.id}`,
        loanType: fund.group,
        amount: fund.limitAnnualManwon ? { "@type": "MonetaryAmount", currency: "KRW", value: fund.limitAnnualManwon * 10_000 } : undefined,
        provider: { "@type": "GovernmentOrganization", name: "소상공인시장진흥공단" },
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
    <div className="shell py-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <nav aria-label="현재 위치" className="text-[12.5px] text-[var(--text-subtle)]">
        <Link href="/" className="hover:underline">홈</Link>
        <span aria-hidden="true"> › </span>
        <Link href="/funds" className="hover:underline">정책자금 금리 비교</Link>
        <span aria-hidden="true"> › </span>
        <span aria-current="page">{fund.name}</span>
      </nav>

      <article className="mt-3">
        <p className="eyebrow">
          {fund.group} · {fund.channel}
          {fund.special ? " · 특수자금" : ""}
        </p>
        <h1 className="mt-2 max-w-3xl text-[clamp(1.5rem,3.2vw,2rem)] font-extrabold leading-snug tracking-[-0.035em]">
          {fund.name}
        </h1>
        <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-[var(--text-muted)]">
          {fund.name}은(는) {fund.target.split(/[.。]/)[0].trim()}을(를) 대상으로 하는 {fund.channel} 상품입니다.
          {rules.funds.quarterLabel} 기준 적용금리 {rateText(fund.rate)}, 한도 {fund.limitText}입니다.
        </p>
        <p className="mt-2 text-[12px] text-[var(--text-subtle)]">
          기준 {rules.funds.quarterLabel} 금리표 · 확인 {rules.funds.checkedAt} · 실제 조건은 공고·심사에서 정해집니다
        </p>

        {/* 핵심 숫자 — 표보다 먼저 */}
        <section aria-label="핵심 조건" className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="stat-card">
            <span className="text-[12px] font-bold text-[var(--text-subtle)]">적용금리</span>
            <span className="figure-inline text-[1.35rem]">{rateText(fund.rate)}</span>
            <span className="text-[12px] text-[var(--text-subtle)]">{fund.rateType}{fund.prefersApplicable ? ` · 우대 시 ${rateText(discounted)}` : ""}</span>
          </div>
          <div className="stat-card">
            <span className="text-[12px] font-bold text-[var(--text-subtle)]">대출한도</span>
            <span className="text-[14px] font-extrabold leading-snug">{fund.limitText}</span>
            <span className="text-[12px] text-[var(--text-subtle)]">{fund.limitNote ?? "연간 기준"}</span>
          </div>
          <div className="stat-card">
            <span className="text-[12px] font-bold text-[var(--text-subtle)]">대출기간</span>
            <span className="text-[14px] font-extrabold leading-snug">{fund.termText}</span>
            <span className="text-[12px] text-[var(--text-subtle)]">{fund.repayText !== "공고 확인" ? fund.repayText : "거치 후 분할상환"}</span>
          </div>
          <div className="stat-card">
            <span className="text-[12px] font-bold text-[var(--text-subtle)]">신청 방식</span>
            <span className="text-[14px] font-extrabold leading-snug">{fund.channel}</span>
            <span className="text-[12px] text-[var(--text-subtle)]">{fund.channel === "직접대출" ? "소진공 심사·실행" : "보증서로 은행 실행"}</span>
          </div>
        </section>

        <div className="mt-4 flex flex-wrap gap-2">
          <Link href={calculatorHref} className="btn btn-primary h-10 text-[13.5px]">
            {principal.toLocaleString("ko-KR")}만원 빌리면 월 얼마? 상환 계산
          </Link>
          <Link href="/me" className="btn btn-ghost h-10 text-[13.5px]">내가 받을 수 있는지 3분 진단</Link>
        </div>

        <AdGate surface="in-article" slot="post-top" />

        <section className="mt-8">
          <h2 className="text-[18px] font-extrabold">지원 대상</h2>
          <p className="mt-2 whitespace-pre-line text-[14px] leading-relaxed text-[var(--text-muted)]">{fund.target}</p>
          {fund.note ? <p className="mt-2 text-[13px] leading-relaxed text-[var(--warn)]">{fund.note}</p> : null}
        </section>

        <section className="mt-8">
          <h2 className="text-[18px] font-extrabold">금리·한도 조건</h2>
          <div className="table-wrap card mt-2 border border-[var(--border)]">
            <table className="data-table">
              <caption className="sr-only">{fund.name} 금리·한도·기간</caption>
              <tbody>
                <tr>
                  <th scope="row">기준금리</th>
                  <td>{fund.baseRate !== null ? `${rateText(fund.baseRate)} (${rules.funds.quarterLabel})` : "고정금리 상품 — 기준금리 없음"}</td>
                </tr>
                <tr>
                  <th scope="row">가산금리</th>
                  <td>{fund.spread === null ? "—" : `${fund.spread}%p`}</td>
                </tr>
                <tr>
                  <th scope="row">적용금리</th>
                  <td>
                    <strong>{rateText(fund.rate)}</strong> ({fund.rateType})
                    {fund.prefersApplicable ? ` · 우대금리 최대 ${rules.funds.maxPreferentialRate}%p 반영 시 ${rateText(discounted)}` : " · 고정금리라 우대금리 없음"}
                  </td>
                </tr>
                <tr>
                  <th scope="row">대출한도</th>
                  <td>{fund.limitText}{fund.limitNote ? ` — ${fund.limitNote}` : ""}</td>
                </tr>
                <tr>
                  <th scope="row">대출기간</th>
                  <td>{fund.termText}</td>
                </tr>
                <tr>
                  <th scope="row">상환방식</th>
                  <td>{fund.repayText !== "공고 확인" ? fund.repayText : "거치기간에는 이자만, 이후 원금 분할상환"}</td>
                </tr>
                <tr>
                  <th scope="row">융자방식</th>
                  <td>{fund.channel === "직접대출" ? "소진공을 통한 직접대출" : "금융기관을 통한 대리대출(보증서)"}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[12px] text-[var(--text-subtle)]">
            출처: 중소벤처기업부 「2026년 소상공인 정책자금 융자사업」 공고(제2026–616호) · 소진공 「소상공인정책자금」 금리안내
          </p>
        </section>

        <section className="mt-8">
          <h2 className="text-[18px] font-extrabold">신청 절차</h2>
          <ol className="mt-2 space-y-2">
            {(fund.channel === "직접대출"
              ? [
                  "소상공인정책자금 누리집(ols.semas.or.kr) 온라인 접수 또는 소진공 지역센터 방문 접수",
                  "소진공이 기술성·성장잠재력·경영능력·사업계획 타당성·신용도를 종합평가",
                  "융자 여부와 금액 결정 — 대출약정 체결 뒤 실행",
                ]
              : [
                  "소상공인정책자금 누리집(ols.semas.or.kr) 온라인 접수 또는 소진공 지역센터 방문 접수",
                  "소진공이 지원 대상 여부(적격) 확인",
                  "지역신용보증재단 등 보증기관의 신용·사업성 평가 후 보증서 발급",
                  "보증서로 금융기관이 대출 심사·실행 — 보증료가 이자와 별도로 붙습니다",
                ]
            ).map((step, index) => (
              <li key={step} className="flex gap-2.5 rounded-[14px] border border-[var(--border)] p-3">
                <span className="mt-[1px] flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[11.5px] font-extrabold text-[var(--accent-dark)]">
                  {index + 1}
                </span>
                <span className="text-[13.5px] leading-relaxed text-[var(--text-muted)]">{step}</span>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--text-subtle)]">
            세금 체납, 휴·폐업, 정책자금 융자제외 업종(사행성·부동산·금융업 등)은 신청할 수 없습니다.
            최근 5년 안에 정책자금을 3회 이상 받았다면 제한될 수 있습니다.
          </p>
        </section>

        <section className="mt-8">
          <h2 className="text-[18px] font-extrabold">자주 묻는 질문</h2>
          <dl className="mt-2 space-y-2">
            {FAQ.map((item) => (
              <div key={item.q} className="card border border-[var(--border)] p-4">
                <dt className="text-[14px] font-bold">{item.q}</dt>
                <dd className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--text-muted)]">{item.a}</dd>
              </div>
            ))}
          </dl>
        </section>

        {related.length > 0 ? (
          <section className="mt-8">
            <RelatedPrograms
              programs={related}
              title={`${fund.name}와 함께 보는 지원사업 공고`}
              note="기업마당에 올라온 금융·정책자금 공고 중 마감이 가까운 순으로 골랐습니다."
              moreHref="/programs?category=금융"
              moreLabel="금융 공고 전체 →"
            />
          </section>
        ) : null}

        <section className="mt-8">
          <h2 className="text-[17px] font-extrabold">같은 자금군의 다른 상품</h2>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {siblings.map((item) => (
              <li key={item.id}>
                <Link href={`/funds/${item.id}`} className="card card-hover flex items-center justify-between gap-3 border border-[var(--border)] p-3.5">
                  <span className="min-w-0 text-[13.5px] font-bold leading-snug">{item.name}</span>
                  <span className="figure-inline shrink-0 text-[13.5px] font-extrabold">{rateText(item.rate)}</span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[13px]">
            <Link href="/funds" className="font-bold text-[var(--accent-dark)] underline underline-offset-2">
              정책자금 18개 상품 금리·한도 한 표에서 비교 →
            </Link>
          </p>
        </section>

        <AdGate surface="in-article" slot="post-bottom" />

        <TrustBox
          source="소상공인시장진흥공단 소상공인정책자금 · 중소벤처기업부 융자사업 공고"
          sourceUrl={rules.funds.sourceUrl}
          checkedAt={rules.funds.checkedAt}
          note={`금리 기준 ${rules.funds.quarterLabel} · 한도·기간은 공고 제2026–616호 자금별 조건. 실제 금리·한도는 심사에서 정해집니다.`}
        />
      </article>
    </div>
  );
}
