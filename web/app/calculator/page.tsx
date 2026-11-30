import type { Metadata } from "next";
import AdGate from "@/components/AdGate";
import Link from "next/link";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "계산기 — 상환액·대환 절감액 계산",
  description:
    "소상공인 정책자금 상환액 계산기와 대환대출 절감 계산기. 거치기간·상환기간·상환방식·보증료를 반영해 월 납부액과 총 이자를 계산합니다.",
  alternates: { canonical: "/calculator" },
};

const CALCS = [
  {
    href: "/calculator/repay",
    title: "정책자금 상환 계산기",
    desc: "대출금·금리·거치기간·상환기간을 넣으면 소진공 표준 구조(70% 3개월 분할 + 30% 만기)로 월 납부액과 총 이자를 계산합니다.",
    points: ["거치 중 이자만 내는 금액", "가장 많이 내는 달", "연도별·월별 납부표"],
  },
  {
    href: "/calculator/refinance",
    title: "대환대출 절감 계산기",
    desc: "7%대 고금리 대출을 4.50% 고정 정책 대환으로 바꾸면 월 납부액과 총 이자가 얼마나 줄어드는지 계산합니다.",
    points: ["월·총 이자 절감액", "중도상환수수료 반영", "수수료 회수 개월"],
  },
];

export default function CalculatorHubPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "정책자금 계산기",
    itemListElement: CALCS.map((calc, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: calc.title,
      url: `${SITE_URL}${calc.href}`,
    })),
  };

  return (
    <div className="shell py-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <p className="eyebrow">계산기</p>
      <h1 className="mt-2 text-[clamp(1.6rem,3.4vw,2.1rem)] font-extrabold tracking-[-0.04em]">빌리기 전에 숫자로 확인하세요</h1>
      <p className="lead mt-3">
        같은 금리라도 상환 방식과 거치기간에 따라 매달 나가는 돈이 달라집니다. 내 조건을 넣어 직접 계산해 보세요.
      </p>

      <div className="mt-7 grid gap-3 sm:grid-cols-2">
        {CALCS.map((calc) => (
          <Link key={calc.href} href={calc.href} className="card card-hover flex flex-col border border-[var(--border)] p-5">
            <p className="text-[16px] font-extrabold">{calc.title}</p>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--text-muted)]">{calc.desc}</p>
            <ul className="mt-3 space-y-1 text-[12.5px] text-[var(--text-subtle)]">
              {calc.points.map((point) => (
                <li key={point}>· {point}</li>
              ))}
            </ul>
            <span className="mt-3 text-[13px] font-bold text-[var(--accent-dark)]">계산하러 가기 →</span>
          </Link>
        ))}
      </div>

      <AdGate surface="in-article" slot="calc-mid" />

      <div className="mt-8 rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface-subtle)] p-5 text-[13px] leading-relaxed text-[var(--text-muted)]">
        <p className="font-bold text-[var(--text)]">계산 결과를 읽을 때</p>
        <ul className="mt-1.5 space-y-1">
          <li>· 이자는 월 단위 단리(잔액 × 연이율 ÷ 12)로 계산합니다. 은행 전산의 일수 계산과는 몇 천원 차이가 날 수 있습니다.</li>
          <li>· 정책자금 기본 조건은 5년 이내(거치 2년 포함)이고, 원금 70%를 3개월마다 나눠 갚고 30%는 만기에 갚습니다.</li>
          <li>· 보증서부 대리대출은 보증료가 따로 붙습니다. 보증기관 안내 요율을 넣으면 총액에 반영됩니다.</li>
        </ul>
      </div>
    </div>
  );
}
