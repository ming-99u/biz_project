/**
 * 자가진단 아래 조견표 — 정책자금 18개 상품의 금리·한도·기간을 초기 HTML 표로 박는다.
 * 자가진단을 하지 않고 들어온 사람(그리고 에이전트)에게도 판단할 숫자를 바로 준다.
 */
import Link from "next/link";
import { rateText, type FundProduct } from "@/lib/funds";

export default function FundRateTable({
  products,
  quarterLabel,
  baseRate,
}: {
  products: FundProduct[];
  quarterLabel: string;
  baseRate: number;
}) {
  return (
    <section className="card border border-[var(--border)] p-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-extrabold">정책자금 {products.length}개 상품 금리·한도</h2>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-subtle)]">
            {quarterLabel} 기준금리 연 {baseRate}%에 상품별 가산금리를 더한 적용금리입니다. 한도·기간이
            &ldquo;공고 확인&rdquo;인 상품은 분기 공고문에서 확인해야 합니다.
          </p>
        </div>
        <Link href="/funds" className="text-[12.5px] font-semibold text-[var(--accent-dark)] underline underline-offset-2">
          금리 비교표에서 자세히 →
        </Link>
      </div>
      <div className="table-wrap mt-3">
        <table className="data-table min-w-[720px]">
          <caption className="sr-only">정책자금 상품별 적용금리·한도·기간</caption>
          <thead>
            <tr>
              <th scope="col">상품</th>
              <th scope="col">방식</th>
              <th scope="col" className="num">적용금리</th>
              <th scope="col">한도</th>
              <th scope="col">기간</th>
            </tr>
          </thead>
          <tbody>
            {products.map((fund) => (
              <tr key={fund.id}>
                <th scope="row" className="text-left font-semibold">
                  {fund.name}
                </th>
                <td>{fund.channel}</td>
                <td className="num">
                  {rateText(fund.rate)}
                  <span className="block text-[11px] text-[var(--text-subtle)]">{fund.rateType}</span>
                </td>
                <td>{fund.limitText}</td>
                <td>{fund.termText}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[12px] leading-relaxed text-[var(--text-subtle)]">
        금리는 분기마다 바뀌고, 실제 지원 여부·한도는 소진공 심사(직접대출)와 보증기관·은행 심사(대리대출)에서
        정해집니다.
      </p>
    </section>
  );
}
