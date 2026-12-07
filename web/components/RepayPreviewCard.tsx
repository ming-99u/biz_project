/**
 * 상세 첫 화면의 상환액 미리보기 카드 — `lib/repay-preview.ts` 가 계산한 값을 그대로 그린다.
 * 계산기(`/calculator/repay`)와 같은 함수·같은 규칙을 쓴다.
 */
import Link from "next/link";
import { num } from "@/lib/format";
import { repayHref, type RepayPreview } from "@/lib/repay-preview";

export default function RepayPreviewCard({ preview }: { preview: RepayPreview }) {
  const totalYears = preview.graceYears + preview.repayYears;
  return (
    <section
      aria-labelledby="repay-preview"
      className="mt-3 rounded-[14px] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3.5 py-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p id="repay-preview" className="text-[12px] font-bold text-[var(--accent-dark)]">
          이 자금으로 {num(preview.principal)}원을 빌리면
        </p>
        <p className="text-[12px] text-[var(--text-subtle)]">
          연 {preview.rate}% · {totalYears}년(거치 {preview.graceYears}년) · 보증료 제외
        </p>
      </div>
      <p className="mt-1 text-[13px] font-semibold leading-relaxed text-[var(--text-muted)]">
        거치 {preview.graceYears}년 동안은 이자만 월 <strong className="text-[var(--text)]">{num(preview.gracePayment)}원</strong>
      </p>
      <p className="text-[15px] font-extrabold leading-snug text-[var(--text)]">
        {preview.firstPrincipalMonth}개월차부터 원금 포함{" "}
        <span className="figure-inline">{num(preview.firstPrincipalPayment)}원</span>
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Link href={repayHref(preview)} className="btn btn-ghost h-8 border-[var(--accent-border)] bg-white px-3 text-[12.5px] text-[var(--accent-dark)]">
          내 금액·금리로 계산 →
        </Link>
        <span className="text-[11.5px] leading-relaxed text-[var(--text-subtle)]">
          소진공 표준 상환구조로 계산한 값입니다. 실제 금리·한도·상환 방식은 심사에서 정해집니다.
        </span>
      </div>
    </section>
  );
}
