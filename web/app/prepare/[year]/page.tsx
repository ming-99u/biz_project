import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import AdGate from "@/components/AdGate";
import TrustBox from "@/components/TrustBox";
import { loadCalcRules } from "@/lib/calc-config";
import { fundsWithRules, rateText } from "@/lib/funds";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import { yearHub, yearHubHref } from "@/lib/year-hub";

/**
 * 내년(연도별) 정책자금 대비 허브 — /prepare/2027 처럼 연도를 주소에 둔다.
 *
 * 11~12월과 1~2월에만 열리고(lib/year-hub.ts), 3~10월에는 "아직 공고 전" 안내만 보여 준다.
 * 확정된 사실(작년 공고에서 확인)과 발표 예정(아직 나오지 않은 것)을 표에서 나눠 표시한다.
 */
export const revalidate = false;

type PageProps = { params: Promise<{ year: string }> };

function parseYear(raw: string): number | null {
  const year = Number(raw);
  if (!Number.isInteger(year) || year < 2026 || year > 2100) return null;
  return year;
}

/** 지금 열려 있는 해 + 다음 해 — 두 페이지만 미리 만든다 */
export function generateStaticParams() {
  const state = yearHub();
  return [{ year: String(state.year) }, { year: String(state.year + 1) }];
}

export const dynamicParams = true;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { year: raw } = await params;
  const year = parseYear(raw);
  if (!year) return { title: "준비 가이드를 찾을 수 없습니다" };
  const title = `${year}년 소상공인 정책자금 — 지금 준비할 것`;
  const description = `${year}년 정책자금 공고 전에 확인할 접수 시기·한도 규칙·제한 요건을 정리했습니다. 확정된 사실과 발표 예정 사항을 나눠 표시합니다.`;
  return {
    title,
    description,
    alternates: { canonical: yearHubHref(year) },
    openGraph: { title, description, url: `${SITE_URL}${yearHubHref(year)}`, siteName: SITE_NAME, locale: "ko_KR" },
  };
}

export default async function PrepareYearPage({ params }: PageProps) {
  const { year: raw } = await params;
  const year = parseYear(raw);
  if (!year) notFound();

  const state = yearHub();
  const rules = await loadCalcRules();
  const funds = fundsWithRules(rules.funds);
  const general = funds.find((fund) => fund.id === rules.repay.defaultFundId);
  // 이 페이지가 지금 열려 있는 해인가 — 아니면 안내만 보여 준다
  const open = state.active && state.year === year;

  const rows: { item: string; value: string; status: "확정" | "예정" }[] = [
    {
      item: "융자계획 공고",
      value: `${year - 1}년 12월 말 경 — ${year - 1}년에는 12월 29일에 전년도 계획이 먼저 공고됐습니다`,
      status: "예정",
    },
    { item: "사업 공고", value: `${year}년 1월 초 (이전 연도 공고를 기준으로 한 예상)`, status: "예정" },
    { item: "접수 개시", value: "대리대출 1월 초 · 직접대출 1월 중순 (2026년은 1/5 · 1/12)", status: "예정" },
    { item: "기업당 총한도", value: "운전자금 5억원(시설자금 포함 10억원) 이내 — 긴급경영안정자금은 별도", status: "확정" },
    { item: "금리 구조", value: "기준금리(분기 변동) + 자금별 가산금리, 일부 자금은 고정금리", status: "확정" },
    {
      item: "우대금리",
      value: `5유형 합계 최대 ${rules.funds.maxPreferentialRate}%p (${rules.funds.quarterLabel} 기준)`,
      status: "확정",
    },
    { item: "지원 제한", value: "세금 체납, 휴·폐업, 융자제외 업종, 최근 5년 3회 이상 지원(특별경영안정자금 제외)", status: "확정" },
    { item: "자금별 한도·기간", value: `${year}년 공고에서 바뀔 수 있음 — 이전 연도 값은 금리 비교표에서`, status: "예정" },
  ];

  const checklist = [
    "사업자등록증·최근 매출 증빙(부가세 신고서 등)",
    "국세·지방세 완납증명 — 체납은 신청 전에 정리",
    "NICE 개인신용점수 확인 — 신용취약자금 NCB 839점, 대환대출 NCB 919점 기준선",
    "업종 확인 — 사행성·부동산·금융업 등은 융자제외",
    "최근 5년 정책자금 지원 이력 — 3회 이상이면 제한될 수 있음",
    "신용관리 교육 이수(신용취약자금) — 지식배움터(edu.sbiz.or.kr)",
  ];

  const faq = [
    {
      q: `${year}년 공고는 언제 나오나요?`,
      a: `${year - 1}년 12월 말~${year}년 1월 초에 융자계획과 사업 공고가 나오는 흐름입니다. ${year - 1}년에는 12월 29일에 계획이 공고됐고 접수는 1월 5일(대리)·1월 12일(직접)에 시작했습니다. 정확한 날짜는 소진공 공지로 확인하세요.`,
    },
    {
      q: "지금 준비하면 유리한 게 있나요?",
      a: "체납 정리와 신용점수 회복은 시간이 걸리고, 신용취약자금은 신용관리 교육을 미리 이수해야 신청할 수 있습니다. 매출·고용 자료를 정리해 두면 접수 뒤 심사도 빨라집니다.",
    },
    {
      q: "작년 금리·한도를 그대로 봐도 되나요?",
      a: `금리는 분기마다 바뀌고 한도는 연 1회 공고에서 정해집니다. 지금 비교표(${rules.funds.quarterLabel}, 기준금리 ${rateText(rules.funds.baseRate)})는 ${year - 1}년 기준이므로, ${year}년 공고가 나오면 이 사이트도 그 값으로 갱신합니다.`,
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
          { "@type": "ListItem", position: 3, name: `${year}년 대비`, item: `${SITE_URL}${yearHubHref(year)}` },
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: faq.map((item) => ({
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
        <span aria-current="page">{year}년 대비</span>
      </nav>

      <article className="mt-3">
        <p className="eyebrow">{year}년 대비</p>
        <h1 className="mt-2 max-w-3xl text-[clamp(1.5rem,3.2vw,2rem)] font-extrabold leading-snug tracking-[-0.035em]">
          {year}년 소상공인 정책자금, 지금 준비할 것
        </h1>
        <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-[var(--text-muted)]">
          {year}년 공고는 아직 나오지 않았습니다. 접수 시기·한도 규칙·제한 요건은 해마다 거의 같은 틀로 나오므로,
          이전 연도 공고에서 확인한 내용으로 미리 준비할 수 있습니다. 아래 표에서 <strong>확정</strong>과{" "}
          <strong>발표 예정</strong>을 나눠 표시했습니다.
        </p>
        {!open ? (
          <p className="mt-3 rounded-[12px] border border-[var(--warn-border)] bg-[var(--warn-soft)] p-3 text-[13px] leading-relaxed text-[var(--text-muted)]">
            지금은 {year}년 준비 기간(11~2월)이 아닙니다. 공고는 보통 12월 말~1월 초에 나오므로, 그때 이 페이지가 자동으로 열립니다.
            그동안은 <Link href="/funds" className="font-bold text-[var(--accent-dark)] underline underline-offset-2">올해 금리·한도 비교표</Link>를 보세요.
          </p>
        ) : null}

        <section className="mt-7">
          <h2 className="text-[18px] font-extrabold">확정된 규칙과 발표 예정 사항</h2>
          <div className="table-wrap card mt-2 border border-[var(--border)]">
            <table className="data-table">
              <caption className="sr-only">{year}년 정책자금 준비 — 확정과 예정</caption>
              <thead>
                <tr>
                  <th scope="col">항목</th>
                  <th scope="col">내용</th>
                  <th scope="col">구분</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.item}>
                    <td className="font-semibold">{row.item}</td>
                    <td className="text-[var(--text-muted)]">{row.value}</td>
                    <td>
                      <span className={`badge ${row.status === "확정" ? "badge-ok" : "badge-muted"}`}>{row.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[12px] leading-relaxed text-[var(--text-subtle)]">
            &lsquo;확정&rsquo;은 이전 연도 공고문에 적힌 규칙이 그대로 이어질 것으로 보는 항목이고, &lsquo;예정&rsquo;은{" "}
            {year}년 공고로 확정되는 항목입니다. 새 공고가 나오면 이 사이트의{" "}
            <Link href="/funds" className="font-bold text-[var(--accent-dark)] underline underline-offset-2">금리 비교표</Link>도 함께 갱신합니다.
          </p>
        </section>

        <section className="mt-8">
          <h2 className="text-[18px] font-extrabold">지금 준비할 서류·조건</h2>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {checklist.map((item) => (
              <li key={item} className="flex items-start gap-2 rounded-[12px] border border-[var(--border)] px-3 py-2 text-[13px] leading-snug">
                <span aria-hidden="true" className="mt-[1px] text-[12px] text-[var(--accent-dark)]">□</span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
          {general ? (
            <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--text-subtle)]">
              가장 문턱이 낮은 {general.name}: 업력 무관, {general.limitText}, {general.termText}, {rateText(general.rate)} (이전 연도 기준).
            </p>
          ) : null}
        </section>

        <section className="mt-8">
          <h2 className="text-[18px] font-extrabold">자주 묻는 질문</h2>
          <dl className="mt-2 space-y-2">
            {faq.map((item) => (
              <div key={item.q} className="card border border-[var(--border)] p-4">
                <dt className="text-[14px] font-bold">{item.q}</dt>
                <dd className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--text-muted)]">{item.a}</dd>
              </div>
            ))}
          </dl>
        </section>

        <div className="mt-7 flex flex-wrap gap-2">
          <Link href="/me" className="btn btn-primary h-10 text-[13.5px]">내 조건으로 받을 수 있는지 진단</Link>
          <Link href="/funds" className="btn btn-ghost h-10 text-[13.5px]">올해 금리·한도 비교표</Link>
        </div>

        <AdGate surface="in-article" slot="post-bottom" />

        <TrustBox
          source="중소벤처기업부 소상공인 정책자금 융자계획·융자사업 공고, 소상공인시장진흥공단"
          sourceUrl={rules.funds.sourceUrl}
          checkedAt={rules.funds.checkedAt}
          note={`${year}년 공고는 아직 발표되지 않았습니다. 이 페이지는 이전 연도 공고로 확인한 사실만 담았습니다.`}
        />
      </article>
    </div>
  );
}
