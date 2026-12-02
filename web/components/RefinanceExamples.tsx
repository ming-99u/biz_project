/**
 * 대환 절감 계산기 조견표 — 잔액·기존 금리별 5년 원리금균등 총 이자 차이를 서버에서 계산해 표로 박는다.
 * (에이전트가 읽고 인용할 숫자 + 사용자가 자기 잔액을 찾아보는 용도. 계산기와 같은 함수를 쓴다.)
 */
import { num } from "@/lib/format";
import { simulateRefinance } from "@/lib/loan";
import type { RefinanceRules } from "@/lib/calc-rules";

export default function RefinanceExamples({ rules }: { rules: RefinanceRules }) {
  const balances = [30_000_000, 50_000_000, 100_000_000];
  const oldRates = [7, 9.5, 12];
  const years = 5;

  return (
    <section className="card border border-[var(--border)] p-5">
      <h2 className="text-[16px] font-extrabold">잔액·금리별 5년 대환 절감 예시</h2>
      <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-subtle)]">
        남은 기간 5년·원리금균등으로 비교한 총 이자 차이입니다. 정책 대환대출 금리는 연 {rules.rate}% 고정
        ({rules.year}년 기준)이고, 중도상환수수료는 넣지 않았습니다.
      </p>
      <div className="table-wrap mt-3">
        <table className="data-table">
          <caption className="sr-only">잔액·기존 금리별 5년 총 이자 절감액</caption>
          <thead>
            <tr>
              <th scope="col">남은 잔액</th>
              {oldRates.map((rate) => (
                <th key={rate} scope="col" className="num">
                  기존 연 {rate}%
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {balances.map((balance) => (
              <tr key={balance}>
                <th scope="row" className="font-semibold">
                  {num(balance)}원
                </th>
                {oldRates.map((rate) => {
                  const result = simulateRefinance({
                    balance,
                    oldRate: rate,
                    remainYears: years,
                    newRate: rules.rate,
                    prepayFeeRate: 0,
                  });
                  return (
                    <td key={rate} className="num">
                      {num(result.totalSaving)}원
                      <span className="block text-[11px] font-normal text-[var(--text-subtle)]">
                        월 {num(result.monthlySaving)}원↓
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[12px] leading-relaxed text-[var(--text-subtle)]">
        기존 금리가 대환 금리보다 낮으면 절감액이 0보다 작아집니다(갈아타면 손해). 기존 대출의 중도상환수수료와
        대환 가능 여부는 은행에 먼저 확인하세요.
      </p>
    </section>
  );
}
