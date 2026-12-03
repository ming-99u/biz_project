import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import AdGate from "@/components/AdGate";
import RelatedPrograms from "@/components/RelatedPrograms";
import { loadCalcRules } from "@/lib/calc-config";
import { COMPARE_SLUGS, compareContext, compareGuides, findGuide } from "@/lib/compare";
import { getPrograms } from "@/lib/programs";
import { pickRelated } from "@/lib/related";
import { metaDescription, SITE_NAME, SITE_URL } from "@/lib/site";

// 배포 때 만든 HTML 을 그대로 보낸다 — 시간 갱신(ISR) 없음(docs/isr-cache.md).
export const revalidate = false;

export function generateStaticParams() {
  return COMPARE_SLUGS.map((slug) => ({ slug }));
}

export const dynamicParams = false;

type PageProps = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const rules = await loadCalcRules();
  const guide = findGuide(slug, compareContext(rules));
  if (!guide) return { title: "비교 글을 찾을 수 없습니다" };
  return {
    title: guide.title,
    description: metaDescription(guide.description),
    keywords: guide.keywords,
    alternates: { canonical: `/compare/${guide.slug}` },
    openGraph: {
      title: guide.title,
      description: metaDescription(guide.description),
      url: `${SITE_URL}/compare/${guide.slug}`,
      type: "article",
    },
  };
}

export default async function CompareGuidePage({ params }: PageProps) {
  const { slug } = await params;
  const rules = await loadCalcRules();
  const ctx = compareContext(rules);
  const guide = findGuide(slug, ctx);
  if (!guide) notFound();

  const others = compareGuides(ctx).filter((item) => item.slug !== guide.slug);
  const related = pickRelated(await getPrograms().catch(() => []), {
    category: "금융",
    keywords: guide.keywords,
    limit: 3,
  });

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "홈", item: SITE_URL },
          { "@type": "ListItem", position: 2, name: "비교 가이드", item: `${SITE_URL}/compare` },
          { "@type": "ListItem", position: 3, name: guide.title, item: `${SITE_URL}/compare/${guide.slug}` },
        ],
      },
      {
        "@type": "Article",
        headline: guide.title,
        description: guide.description,
        url: `${SITE_URL}/compare/${guide.slug}`,
        dateModified: guide.checkedAt,
        author: { "@type": "Organization", name: SITE_NAME },
        publisher: { "@type": "Organization", name: SITE_NAME },
        about: guide.keywords.join(", "),
      },
      {
        "@type": "FAQPage",
        mainEntity: guide.faq.map((item) => ({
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
        <Link href="/compare" className="hover:underline">비교 가이드</Link>
        <span aria-hidden="true"> › </span>
        <span aria-current="page">{guide.eyebrow}</span>
      </nav>

      <article className="mt-3">
        <p className="eyebrow">{guide.eyebrow}</p>
        <h1 className="mt-2 max-w-3xl text-[clamp(1.5rem,3.2vw,2rem)] font-extrabold leading-snug tracking-[-0.035em]">
          {guide.title}
        </h1>
        <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-[var(--text-muted)]">{guide.description}</p>
        <p className="mt-2 text-[12px] text-[var(--text-subtle)]">
          기준 {rules.funds.quarterLabel} 금리표 · 확인 {guide.checkedAt} · 실제 조건은 공고·심사에서 정해집니다
        </p>

        {/* 한눈에 비교 — 글보다 먼저 표가 읽히게 */}
        <section className="mt-6">
          <h2 className="text-[17px] font-extrabold">한눈에 비교</h2>
          <div className="table-wrap card mt-2 border border-[var(--border)]">
            <table className="data-table min-w-[680px]">
              <caption className="sr-only">{guide.left}와 {guide.right} 비교</caption>
              <thead>
                <tr>
                  <th scope="col">구분</th>
                  <th scope="col">{guide.left}</th>
                  <th scope="col">{guide.right}</th>
                </tr>
              </thead>
              <tbody>
                {guide.rows.map((row) => (
                  <tr key={row.label}>
                    <th scope="row" className="text-left font-semibold">{row.label}</th>
                    <td className="leading-relaxed">{row.left}</td>
                    <td className="leading-relaxed">{row.right}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <AdGate surface="in-article" slot="post-top" />

        {guide.sections.map((section) => (
          <section key={section.heading} className="mt-8">
            <h2 className="text-[17px] font-extrabold">{section.heading}</h2>
            {section.paragraphs?.map((paragraph) => (
              <p key={paragraph.slice(0, 30)} className="mt-2 text-[14px] leading-relaxed text-[var(--text-muted)]">
                {paragraph}
              </p>
            ))}
            {section.bullets ? (
              <ul className="mt-2 space-y-1.5">
                {section.bullets.map((item) => (
                  <li key={item} className="flex gap-2 text-[14px] leading-relaxed text-[var(--text-muted)]">
                    <span aria-hidden="true" className="text-[var(--text-subtle)]">·</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {section.table ? (
              <div className="table-wrap card mt-3 border border-[var(--border)]">
                <table className="data-table min-w-[720px]">
                  <thead>
                    <tr>
                      {section.table.head.map((head) => (
                        <th key={head} scope="col" className={head === "잔액" ? "" : "num"}>
                          {head}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {section.table.rows.map((row) => (
                      <tr key={row.join("|")}>
                        {row.map((cell, index) => (
                          <td key={`${index}-${cell}`} className={index === 0 ? "font-semibold" : "num"}>
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {section.table?.note ? <p className="mt-1.5 text-[12px] text-[var(--text-subtle)]">{section.table.note}</p> : null}
          </section>
        ))}

        <section className="mt-8">
          <h2 className="text-[17px] font-extrabold">자주 묻는 질문</h2>
          <dl className="mt-2 space-y-3">
            {guide.faq.map((item) => (
              <div key={item.q} className="card border border-[var(--border)] p-4">
                <dt className="text-[14px] font-bold">{item.q}</dt>
                <dd className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--text-muted)]">{item.a}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="mt-8 rounded-[var(--r-lg)] border border-[var(--accent-border)] bg-[var(--accent-soft)] p-5">
          <h2 className="text-[16px] font-extrabold">내 숫자로 계산해 보세요</h2>
          <ul className="mt-2 space-y-1.5 text-[13.5px]">
            {guide.links.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="font-semibold text-[var(--accent-dark)] underline underline-offset-2">
                  {link.label} →
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <div className="mt-6">
          <RelatedPrograms
            programs={related}
            title="지금 접수 중인 관련 공고"
            note="비교한 자금의 실제 공고입니다. 접수 기간·세부 요건은 공고 상세에서 확인하세요."
          />
        </div>

        <AdGate surface="in-article" slot="post-bottom" />

        <section className="mt-10 rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface-subtle)] p-5 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
          <p className="font-bold text-[var(--text)]">자료 기준</p>
          <p className="mt-1">
            {rules.funds.quarterLabel} 기준금리 {rules.funds.baseRate}% · 적용 시작 {rules.funds.effectiveFrom} · 확인 {rules.funds.checkedAt}
          </p>
          <p className="mt-1">
            출처: 소상공인시장진흥공단 소상공인정책자금 금리안내, 중소벤처기업부 「{rules.funds.year}년 소상공인 정책자금
            융자사업」 공고. {SITE_NAME}는 공식 기관이 아니며, 이 글은 판단을 돕기 위한 정리입니다.
          </p>
        </section>

        <section className="mt-8">
          <h2 className="text-[16px] font-extrabold">다른 비교</h2>
          <ul className="mt-2 space-y-1.5 text-[13.5px]">
            {others.map((item) => (
              <li key={item.slug}>
                <Link href={`/compare/${item.slug}`} className="font-semibold text-[var(--accent-dark)] hover:underline">
                  {item.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </article>
    </div>
  );
}
