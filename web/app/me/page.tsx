import type { Metadata } from "next";
import SelfCheck from "@/components/SelfCheck";
import { loadCalcRules } from "@/lib/calc-config";
import { fundsWithRules } from "@/lib/funds";

export const metadata: Metadata = {
  title: "3분 자가진단 — 받을 수 있는 정책자금과 제외 사유",
  description:
    "업종·업력·연매출·상시근로자·신용점수·지역을 넣으면 소상공인 정책자금 18개 상품 중 받을 수 있는 자금, 확인이 필요한 자금, 제외 사유를 알려 드립니다.",
  alternates: { canonical: "/me" },
  robots: { index: true, follow: true },
};

// 소상공인 기준·금리표는 Supabase biz_calc_rules 에서 읽는다 — 없으면 web/data/calc-rules.json 기본값.
export const revalidate = 300;

export default async function SelfCheckPage() {
  const rules = await loadCalcRules();

  return (
    <div className="shell py-10">
      <p className="eyebrow">3분 자가진단</p>
      <h1 className="mt-2 text-[clamp(1.6rem,3.4vw,2.1rem)] font-extrabold tracking-[-0.04em]">내가 받을 수 있는 정책자금은?</h1>
      <p className="lead mt-3">
        조건을 넣으면 18개 상품을 <strong className="text-[var(--ok)]">조건 충족</strong>·<strong className="text-[var(--warn)]">확인 필요</strong>·
        제외로 나눠 보여 드립니다. 왜 안 되는지(제외 사유)까지 함께 알려 드려요.
      </p>

      <section className="mt-7">
        <SelfCheck rules={rules["self-check"]} products={fundsWithRules(rules.funds)} />
      </section>
    </div>
  );
}
