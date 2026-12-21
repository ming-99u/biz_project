import Link from "next/link";
import { Fragment } from "react";
import type { Metadata } from "next";
import { fundsWithRules, rateText, fundsByRate } from "@/lib/funds";
import { SITE_NAME } from "@/lib/site";
import { loadCalcRules } from "@/lib/calc-config";
import { getPrograms, isExpired, statusOf, statusBadgeClass, daysLeft, deadlineBadgeText, periodText, isStaleFirstCome, STALE_FIRSTCOME_LABEL } from "@/lib/programs";
import AdGate from "@/components/AdGate";
import { LIST_AD_AFTER } from "@/lib/ad-policy";

export const metadata: Metadata = {
  title: `${SITE_NAME} — 정책자금 18개 상품 금리 비교·상환 계산`,
  description:
    "2026년 4분기 소상공인 정책자금 18개 상품의 금리·한도를 한 표에서 비교하고, 상환액과 대환대출 절감액을 계산하세요. 3분 자가진단으로 받을 수 있는 자금과 제외 사유도 확인할 수 있습니다.",
  alternates: { canonical: "/" },
};

const TOOLS = [
  {
    href: "/me",
    label: "3분 자가진단",
    desc: "업종·업력·매출·신용점수를 넣으면 받을 수 있는 자금과 제외 사유를 알려 드려요.",
    cta: "내 조건으로 진단",
    primary: true,
  },
  {
    href: "/funds",
    label: "자금 금리 비교",
    desc: "18개 상품의 기준금리·가산금리·한도·상환방식을 나란히 놓고 봐요.",
    cta: "비교표 열기",
  },
  {
    href: "/calculator/repay",
    label: "상환 계산기",
    desc: "5년·거치 2년·70% 분할 구조 그대로 월 납부액과 총 이자를 계산해요.",
    cta: "상환액 계산",
  },
  {
    href: "/calculator/refinance",
    label: "대환 절감 계산기",
    desc: "7%대 고금리 대출을 4.50% 정책 대환으로 바꾸면 얼마 아끼는지 봐요.",
    cta: "절감액 계산",
  },
];

// 금리표 숫자는 Supabase biz_calc_rules 에서 읽는다 — 없으면 web/data/calc-rules.json 기본값.
// 배포 때 만든 HTML 을 그대로 보낸다 — 시간 갱신(ISR) 없음(docs/isr-cache.md).
export const revalidate = false;

export default async function HomePage() {
  const [programs, calcRules] = await Promise.all([getPrograms(), loadCalcRules()]);
  const FUNDS = fundsWithRules(calcRules.funds);
  const BASE_RATE = calcRules.funds.baseRate;
  const FUNDS_CHECKED = calcRules.funds.checkedAt;
  // 기본 정렬(마감임박순) 그대로 — 지금 신청 가능한 공고 중 마감이 가까운 5건
  const live = programs.filter((p) => !isExpired(p));
  const open = live.slice(0, 5);
  const cheapest = fundsByRate(FUNDS.filter((fund) => !fund.special)).slice(0, 5);
  const specialCount = FUNDS.filter((fund) => fund.special).length;
  const soon = live.filter((p) => statusOf(p) === "soon").length;

  return (
    <div className="shell py-10 md:py-14">
      {/* 히어로 */}
      <section className="max-w-3xl">
        <p className="eyebrow">{calcRules.funds.quarterLabel} 기준금리 {BASE_RATE}% · 확인 {FUNDS_CHECKED}</p>
        <h1 className="mt-3 text-[clamp(1.9rem,4.2vw,2.6rem)] font-extrabold leading-[1.24] tracking-[-0.045em]">
          정책자금, <span className="text-[var(--accent)]">빌리기 전에 계산</span>하세요
        </h1>
        <p className="lead mt-4">
          소상공인 정책자금 {FUNDS.length}개 상품의 금리와 한도를 한 표에 모았습니다. 내 조건으로 받을 수 있는지,
          빌리면 매달 얼마를 갚는지, 대환으로 얼마를 아끼는지까지 숫자로 확인하세요.
        </p>
        <div className="mt-7 flex flex-wrap gap-2.5">
          <Link href="/me" className="btn btn-primary">3분 자가진단 시작</Link>
          <Link href="/open" className="btn btn-ghost">지금 신청 가능한 공고</Link>
          <Link href="/funds" className="btn btn-ghost">금리 비교표 보기</Link>
        </div>
      </section>

      {/* 핵심 숫자 */}
      <section aria-label="핵심 숫자" className="mt-10 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: "비교하는 상품", value: `${FUNDS.length}개`, note: "직접 10 · 대리 8" },
          { label: "분기 기준금리", value: rateText(BASE_RATE), note: `${calcRules.funds.effectiveFrom} 적용` },
          { label: "최대 우대금리", value: `${calcRules.funds.maxPreferentialRate}%p`, note: "고정금리 상품 제외" },
          { label: "대환대출 금리", value: rateText(calcRules.refinance.rate), note: "고정금리" },
        ].map((item) => (
          <div key={item.label} className="stat-card">
            <span className="text-[12px] font-bold text-[var(--text-subtle)]">{item.label}</span>
            <span className="figure-inline text-[1.35rem]">{item.value}</span>
            <span className="text-[12px] text-[var(--text-subtle)]">{item.note}</span>
          </div>
        ))}
      </section>

      {/* 도구 4개 */}
      <section className="mt-12">
        <div className="section-head">
          <h2>무엇부터 볼까요</h2>
          <Link href="/programs" className="text-[13px] font-semibold text-[var(--accent-dark)]">
            지원사업 공고 {programs.length}건 보기 →
          </Link>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {TOOLS.map((tool) => (
            <Link
              key={tool.href}
              href={tool.href}
              className={`card card-hover block p-5 ${tool.primary ? "border border-[var(--accent-border)] bg-[var(--accent-soft)]" : "border border-[var(--border)]"}`}
            >
              <p className="text-[15.5px] font-extrabold">{tool.label}</p>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--text-muted)]">{tool.desc}</p>
              <span className="mt-3 inline-block text-[13px] font-bold text-[var(--accent-dark)]">{tool.cta} →</span>
            </Link>
          ))}
        </div>
      </section>

      {/* 금리 낮은 순 */}
      <section className="mt-12">
        <div className="section-head">
          <h2>금리가 낮은 상품</h2>
          <Link href="/funds" className="text-[13px] font-semibold text-[var(--accent-dark)]">전체 {FUNDS.length}개 →</Link>
        </div>
        <div className="table-wrap card border border-[var(--border)]">
          <table className="data-table">
            <caption className="sr-only">적용금리가 낮은 순서의 정책자금 상품</caption>
            <thead>
              <tr>
                <th scope="col">상품</th>
                <th scope="col">방식</th>
                <th scope="col" className="num">적용금리</th>
                <th scope="col">대출한도</th>
              </tr>
            </thead>
            <tbody>
              {cheapest.map((fund) => (
                <tr key={fund.id}>
                  <td className="font-semibold text-[var(--text)]">{fund.name}</td>
                  <td>
                    <span className={`badge ${fund.channel === "직접대출" ? "badge-accent" : "badge-muted"}`}>{fund.channel}</span>
                  </td>
                  <td className="num font-extrabold">{rateText(fund.rate)}</td>
                  <td className="text-[var(--text-muted)]">{fund.limitText === "공고 확인" ? "공고 확인" : fund.limitText}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[12.5px] text-[var(--text-subtle)]">
          고정금리 상품(재해·장애인기업·대환 등)은 우대금리가 적용되지 않습니다. 실제 금리는 심사에서 정해집니다.
          재해·호우피해·장애인·홈플러스피해 같은 특수자금 {specialCount}개는{" "}
          <Link href="/funds?scope=special" className="font-bold text-[var(--accent-dark)] underline underline-offset-2">
            따로 모아 봅니다
          </Link>
          .
        </p>
      </section>

      {/* 최신 공고 */}
      <section className="mt-12">
        <div className="section-head">
          <h2>지금 접수 중인 공고</h2>
          <span className="text-[12.5px] font-semibold text-[var(--text-subtle)]">
            마감 임박 {soon}건 ·{" "}
            <Link href="/open" className="font-bold text-[var(--accent-dark)] underline underline-offset-2">
              전체 총정리 →
            </Link>
          </span>
        </div>
        <ul className="grid gap-2.5">
          {open.map((program, index) => {
            const status = statusOf(program);
            const left = daysLeft(program.apply_end);
            const startLeft = daysLeft(program.apply_start);
            return (
              <Fragment key={program.id}>
              <li>
                <Link
                  href={`/programs/${encodeURIComponent(program.id)}`}
                  className="card card-hover flex flex-col gap-1.5 border border-[var(--border)] p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-1.5">
                      <span className={`badge ${statusBadgeClass(status)}`}>
                        {deadlineBadgeText(status, left, startLeft, program.deadline_time ?? null)}
                      </span>
                      <span className="badge badge-muted">{program.category || "분야"}</span>
                      {isStaleFirstCome(program) ? (
                        <span className="badge badge-warn max-w-full whitespace-normal break-keep">{STALE_FIRSTCOME_LABEL}</span>
                      ) : null}
                      <span className="text-[12.5px] text-[var(--text-subtle)]">{program.region}</span>
                    </p>
                    <p className="mt-1 line-clamp-2 break-keep text-[14.5px] font-bold leading-snug text-[var(--text)]">{program.name}</p>
                    <p className="line-clamp-1 break-keep text-[12.5px] text-[var(--text-muted)]">{program.provider}{program.agency ? ` · ${program.agency}` : ""}</p>
                  </div>
                  <span className="shrink-0 text-[12.5px] text-[var(--text-subtle)] sm:text-right">{periodText(program)}</span>
                </Link>
              </li>
              {/* 4번째 카드 뒤 인피드 — 목록을 네 개쯤 읽은 쉼표 (2026-12-04, 목록 끝 광고는 걷었다) */}
              {LIST_AD_AFTER.has(index) && index + 1 < open.length && (
                <li>
                  <AdGate surface="grid" slot="list-feed" />
                </li>
              )}
              </Fragment>
            );
          })}
        </ul>
      </section>

      {/* 기준 안내 */}
      <section className="mt-12 rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface-subtle)] p-5">
        <h2 className="text-[15px] font-extrabold">숫자의 기준</h2>
        <ul className="mt-2 space-y-1.5 text-[13px] leading-relaxed text-[var(--text-muted)]">
          <li>· 금리는 소상공인시장진흥공단 «소상공인정책자금» 금리안내(2026년 4분기, 2026-10-06 적용)를 옮긴 값입니다.</li>
          <li>· 한도·기간은 「2026년 소상공인 정책자금 융자사업」 공고(중소벤처기업부 공고 제2026–616호)의 자금별 조건을 옮긴 값입니다. 기업당 운전자금 5억원(시설 포함 10억원) 이내입니다.</li>
          <li>· 공고는 기업마당(중소벤처기업부) 공개 API 에서 받아 정리했고, 원문 링크를 함께 표시합니다.</li>
          <li>· 이 사이트는 공식 기관이 아니며, 지원 여부·금리·한도는 소진공과 보증기관 심사에서 정해집니다.</li>
        </ul>
      </section>
    </div>
  );
}
