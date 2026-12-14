/**
 * 이차보전(이자 지원) 공고 안내 — 상환 카드 대신 이 문구를 둔다 (2026-12-14).
 *
 * 라이브: 126643 부산 자금지원은 \"이차보전 4%(최초 1년)\", 126662 충주는 \"연 3% 이자 지원\" 이라고
 * 적혀 있는데, 상환 카드가 그 비율을 **대출금리**로 삼아 월 100,000원·75,000원을 보여 줬다.
 * 지원율은 금리가 아니므로 숫자를 만들어 내지 않고, 무엇을 뜻하는지만 적어 준다.
 */
import Link from "next/link";

export default function SubsidyRateNote({ text }: { text: string }) {
  return (
    <section
      aria-labelledby="subsidy-rate"
      className="mt-3 rounded-[14px] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3.5 py-3"
    >
      <p id="subsidy-rate" className="text-[12px] font-bold text-[var(--accent-dark)]">
        이 공고는 이자 지원(이차보전) 사업이에요
      </p>
      <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-muted)]">
        <strong className="text-[var(--text)]">{text}</strong> 는 대출금리가 아니라{" "}
        <strong className="text-[var(--text)]">지원해 주는 비율</strong>입니다. 실제로 내는 금리는 은행 대출금리에서
        이 지원분을 뺀 값이고, 한도·기간·상환 방식은 은행 심사에서 정해집니다.
      </p>
      <Link
        href="/calculator/repay"
        className="btn btn-ghost mt-2 h-8 border-[var(--accent-border)] bg-white px-3 text-[12.5px] text-[var(--accent-dark)]"
      >
        은행 금리를 넣어 상환액 계산 →
      </Link>
      <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--text-subtle)]">
        공고문에서 대출금리·지원 기간을 확인한 뒤 계산해 보세요.
      </p>
    </section>
  );
}
