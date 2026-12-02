/**
 * 상환 계산기 옆/아래에 늘 보이는 조견표 — 서버에서 계산해 초기 HTML 에 표로 박는다.
 *
 * 왜 필요하나: ChatGPT·Claude 같은 외부 에이전트는 브라우저를 띄우지 않고 HTML 글자만 읽는다.
 * 입력칸만 있는 계산기 페이지는 "이 페이지에 인용할 숫자가 없다"고 판단해 링크를 걸지 않는다.
 * 대표 조건의 월 납부액이 표로 깔려 있으면 에이전트가 그 표를 인용하며 우리 링크를 함께 단다.
 *
 * 숫자는 화면 계산기와 같은 함수(lib/loan.ts simulateRepayment)·같은 규칙(biz_calc_rules)으로
 * 계산한다 — 표와 계산기 결과가 어긋나지 않게.
 */
import { num } from "@/lib/format";
import { simulateRepayment } from "@/lib/loan";
import type { RepayRules } from "@/lib/calc-rules";

export interface ExampleRate {
  rate: number;
  label: string;
}

export default function RepayExamples({ rules, rates }: { rules: RepayRules; rates: ExampleRate[] }) {
  const amounts = [30_000_000, 50_000_000, 100_000_000];
  const grace = rules.standard.graceYears;
  const term = rules.standard.termYears - rules.standard.graceYears;
  const split = Math.round(rules.standard.splitRatio * 100);

  return (
    <section className="card border border-[var(--border)] p-5">
      <h2 className="text-[16px] font-extrabold">대출금·금리별 월 납부액 예시</h2>
      <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-subtle)]">
        소진공 표준 상환구조({rules.standard.termYears}년·거치 {grace}년 포함·원금 {split}%는{" "}
        {rules.standard.splitIntervalMonths}개월마다 분할, {100 - split}%는 만기)로 계산한 월 평균 납부액입니다.
        보증료는 넣지 않았습니다.
      </p>
      <div className="table-wrap mt-3">
        <table className="data-table">
          <caption className="sr-only">대출금·금리별 월 평균 납부액과 총 이자</caption>
          <thead>
            <tr>
              <th scope="col">대출금</th>
              {rates.map((item) => (
                <th key={item.rate} scope="col" className="num">
                  연 {item.rate}%
                  <span className="block text-[11px] font-normal text-[var(--text-subtle)]">{item.label}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {amounts.map((principal) => (
              <tr key={principal}>
                <th scope="row" className="font-semibold">
                  {num(principal)}원
                </th>
                {rates.map((item) => {
                  const result = simulateRepayment({
                    principal,
                    annualRate: item.rate,
                    graceYears: grace,
                    repayYears: term,
                    method: "split70",
                    guaranteeFeeRate: 0,
                  });
                  return (
                    <td key={item.rate} className="num">
                      {num(result.monthlyAverage)}원
                      <span className="block text-[11px] font-normal text-[var(--text-subtle)]">
                        총 이자 {num(result.totalInterest)}원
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
        실제 납부액은 달마다 다르고, 은행 전산의 일수 계산·인지세 등으로 몇 천원 차이가 납니다. 내 대출금·금리로
        계산하려면 위 입력칸에 값을 넣어 보세요.
      </p>
    </section>
  );
}
