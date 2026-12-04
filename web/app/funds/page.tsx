import type { Metadata } from "next";
import AdGate from "@/components/AdGate";
import Link from "next/link";
import { FundExplorerWithQuery } from "@/components/QueryPrefill";
import { fundsWithRules, rateText } from "@/lib/funds";
import { loadCalcRules } from "@/lib/calc-config";
import { yearHub, yearHubHref } from "@/lib/year-hub";
import { SITE_NAME, SITE_URL } from "@/lib/site";

// 금리표·기준금리·우대금리는 Supabase biz_calc_rules 에서 읽는다 — 없으면 web/data/calc-rules.json 기본값.
// 배포 때 만든 HTML 을 그대로 보낸다 — 시간 갱신(ISR) 없음(docs/isr-cache.md).
export const revalidate = false;

export const metadata: Metadata = {
  title: "정책자금 금리 비교 — 18개 상품 한 표",
  description:
    "2026년 4분기 소상공인 정책자금 18개 상품의 기준금리·가산금리·적용금리·한도·상환방식을 한 표에서 비교하세요. 우대금리 최대 0.8%p 반영 금리도 볼 수 있습니다.",
  alternates: { canonical: "/funds" },
  openGraph: {
    title: "정책자금 18개 상품 금리·한도 비교",
    description: "기준금리·가산금리·한도·상환방식을 한 표에서. 재해·장애인 같은 특수자금은 따로 모았습니다.",
    url: `${SITE_URL}/funds`,
    siteName: SITE_NAME,
    locale: "ko_KR",
  },
};

export default async function FundsPage() {
  const rules = await loadCalcRules();
  const funds = rules.funds;
  const products = fundsWithRules(funds);
  const prep = yearHub();
  const general = products.find((f) => f.id === rules.repay.defaultFundId);
  const minRate = Math.min(...products.map((f) => f.rate));
  const maxRate = Math.max(...products.map((f) => f.rate));

  const FAQ = [
    {
      q: "기준금리와 적용금리는 무엇이 다른가요?",
      a: `기준금리는 모든 상품에 공통으로 붙는 값으로 ${funds.quarterLabel}에는 연 ${funds.baseRate}%입니다. 여기에 자금별 가산금리를 더한 값이 실제 적용금리입니다${
        general ? ` (예: ${general.name} ${funds.baseRate}% + ${general.spread}%p = ${general.rate}%)` : ""
      }.`,
    },
    {
      q: "우대금리는 얼마까지 받을 수 있나요?",
      a: `다섯 유형을 모두 받아도 합계 ${funds.maxPreferentialRate}%p를 넘지 않습니다. ${funds.preferentials
        .map((item) => `${item.label} ${item.rate}%p`)
        .join(", ")}입니다. 고정금리 상품에는 적용되지 않습니다.`,
    },
    {
      q: "표의 금리로 바로 대출받을 수 있나요?",
      a: "아닙니다. 금리표는 상품의 기준일 뿐이고, 실제 금리와 한도·가능 여부는 소진공 심사(직접대출)나 보증기관·은행 심사(대리대출)에서 정해집니다. 분기마다 접수하고 예산이 소진되면 마감됩니다.",
    },
  ];

  return (
    <div className="shell py-10">
      <p className="eyebrow">{funds.quarterLabel} 기준금리 {funds.baseRate}%</p>
      <h1 className="mt-2 text-[clamp(1.6rem,3.4vw,2.1rem)] font-extrabold tracking-[-0.04em]">
        정책자금 {products.length}개 상품 금리 비교
      </h1>
      <p className="lead mt-3">
        같은 &lsquo;정책자금&rsquo;이라도 상품에 따라 {rateText(minRate)}부터 {rateText(maxRate)}까지 차이가 납니다.
        방식·자금군으로 걸러 보고, 우대금리를 반영한 금리까지 확인하세요.
      </p>

      <section className="mt-7">
        <FundExplorerWithQuery products={products} maxPreferentialRate={funds.maxPreferentialRate} />
      </section>

      <section className="mt-10 grid gap-4 md:grid-cols-2">
        {prep.active ? (
          <div className="card border border-[var(--accent-border)] bg-[var(--accent-soft)] p-5">
            <h2 className="text-[16px] font-extrabold">{prep.year}년 정책자금 준비</h2>
            <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-muted)]">
              공고는 전년 12월 말~1월 초에 나옵니다. 접수 시기·한도 규칙·제한 요건을 미리 확인하세요.
            </p>
            <Link href={yearHubHref(prep.year)} className="btn btn-ghost mt-3 h-9 text-[13.5px]">{prep.year}년 대비 가이드 →</Link>
          </div>
        ) : null}

        <div className="card border border-[var(--border)] p-5">
          <h2 className="text-[16px] font-extrabold">우대금리 {funds.preferentials.length}유형</h2>
          <p className="mt-1 text-[13px] text-[var(--text-muted)]">합계 최대 {funds.maxPreferentialRate}%p, 같은 유형은 한 번만 적용됩니다.</p>
          <ul className="mt-3 space-y-2">
            {funds.preferentials.map((item) => (
              <li key={item.id} className="flex items-start justify-between gap-3 border-b border-[var(--border)] pb-2 last:border-0 last:pb-0">
                <div>
                  <p className="text-[13.5px] font-bold">{item.label}</p>
                  <p className="text-[12.5px] leading-relaxed text-[var(--text-subtle)]">{item.detail}</p>
                </div>
                <span className="badge badge-ok shrink-0">-{item.rate}%p</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="card border border-[var(--border)] p-5">
          <h2 className="text-[16px] font-extrabold">한도와 기간</h2>
          <ul className="mt-3 space-y-2 text-[13.5px] leading-relaxed text-[var(--text-muted)]">
            <li>· 기업당 한도: <strong className="text-[var(--text)]">{funds.companyLimit.working}</strong> 이내({funds.companyLimit.withFacility} 이내)</li>
            <li>· 일반경영안정자금: 연 {rules.repay.generalLimitManwon.toLocaleString("ko-KR")}만원, {rules.repay.standard.termYears}년 이내(거치 {rules.repay.standard.graceYears}년 포함)</li>
            <li>· 상환: 거치기간 뒤 원금 {Math.round(rules.repay.standard.splitRatio * 100)}%는 {rules.repay.standard.splitIntervalMonths}개월마다 분할, {100 - Math.round(rules.repay.standard.splitRatio * 100)}%는 만기 일시상환</li>
            <li>· {funds.companyLimit.note}</li>
          </ul>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/calculator/repay" className="btn btn-primary h-9 text-[13.5px]">상환액 계산하기</Link>
            <Link href="/me" className="btn btn-ghost h-9 text-[13.5px]">내가 받을 수 있는 자금</Link>
          </div>
        </div>
      </section>

      <section className="mt-10">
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

      {/* 표·질문을 다 읽은 자리 */}
      <AdGate surface="grid" slot="list-feed" />

      <section className="mt-10 rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface-subtle)] p-5 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
        <p className="font-bold text-[var(--text)]">자료 기준</p>
        <p className="mt-1">
          {funds.quarterLabel} 기준금리 {funds.baseRate}% · 적용 시작 {funds.effectiveFrom} · 확인 {funds.checkedAt}
        </p>
        <p className="mt-1">
          출처: 소상공인시장진흥공단 소상공인정책자금 금리안내(
          <a href={funds.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="underline">
            semas.or.kr
          </a>
          ), 중소벤처기업부 「{funds.year}년 소상공인 정책자금 융자사업」 공고
        </p>
        <p className="mt-1">금리는 분기마다 바뀌므로 신청 전에 공단 공지를 다시 확인하세요.</p>
      </section>
    </div>
  );
}
