"use client";

import { useMemo, useState } from "react";
import { num, withCommas, digits } from "@/lib/format";
import { simulateRepayment, RepayMethod } from "@/lib/loan";
import type { RepayRules } from "@/lib/calc-rules";
import type { RepayPrefill } from "@/lib/prefill";

/** 금리 프리셋 — 어느 상품을 보여 줄지는 payloade(repay.ratePresetFundIds)가 정한다 */
export interface RatePreset {
  rate: number;
  label: string;
}

/**
 * 상환 계산기 — 상환구조·금리 프리셋·일반경영안정자금 한도는 서버가 DB(biz_calc_rules)에서 읽어 넘긴다.
 * 넘기지 않으면 lib/calc-rules.ts 기본값(2026년 4분기)을 쓴다.
 *
 * initial: URL 파라미터(`?principal=…&rate=…`)로 미리 채운 값 — 에이전트가 링크에 조건을 담아 보낼 때 쓴다.
 */
export default function RepayCalculator({
  rules,
  presets,
  initial,
}: {
  rules: RepayRules;
  presets: RatePreset[];
  initial?: RepayPrefill;
}) {
  const splitPercent = Math.round(rules.standard.splitRatio * 100);
  const remainPercent = 100 - splitPercent;
  const METHODS: { id: RepayMethod; label: string; help: string }[] = [
    {
      id: "split70",
      label: `${splitPercent}% 분할 + ${remainPercent}% 만기 (소진공 표준)`,
      help: `거치 뒤 원금의 ${splitPercent}%를 ${rules.standard.splitIntervalMonths}개월마다 나눠 갚고, ${remainPercent}%는 마지막에 한 번에 갚습니다.`,
    },
    { id: "equal-payment", label: "원리금균등", help: "매달 같은 금액을 갚습니다(원금+이자 합계 일정)." },
    { id: "equal-principal", label: "원금균등", help: "매달 같은 원금을 갚고 이자는 줄어듭니다. 첫 달이 가장 많습니다." },
  ];
  const defaultRate = presets.find((p) => p.label.includes("일반경영안정"))?.rate ?? presets[0]?.rate ?? 4.72;
  const [principal, setPrincipal] = useState(initial?.principal ?? "50000000");
  const [rate, setRate] = useState(initial?.rate ?? String(defaultRate));
  const [grace, setGrace] = useState(initial?.grace ?? String(rules.standard.graceYears));
  const [term, setTerm] = useState(initial?.term ?? String(rules.standard.termYears - rules.standard.graceYears));
  const [method, setMethod] = useState<RepayMethod>(initial?.method ?? "split70");
  const [fee, setFee] = useState(initial?.fee ?? "0");

  const result = useMemo(
    () =>
      simulateRepayment({
        principal: Number(digits(principal) || 0),
        annualRate: Number(rate.replace(/[^\d.]/g, "")) || 0,
        graceYears: Number(grace.replace(/[^\d.]/g, "")) || 0,
        repayYears: Number(term.replace(/[^\d.]/g, "")) || 0,
        method,
        guaranteeFeeRate: Number(fee.replace(/[^\d.]/g, "")) || 0,
      }),
    [principal, rate, grace, term, method, fee],
  );

  // 연도별 합계 — 표가 60줄씩 길어지지 않게
  const yearly = useMemo(() => {
    const buckets = new Map<number, { payment: number; interest: number; principal: number; fee: number }>();
    for (const row of result.rows) {
      const year = Math.ceil(row.month / 12);
      const bucket = buckets.get(year) ?? { payment: 0, interest: 0, principal: 0, fee: 0 };
      bucket.payment += row.payment;
      bucket.interest += row.interest;
      bucket.principal += row.principal;
      bucket.fee += row.fee;
      buckets.set(year, bucket);
    }
    return [...buckets.entries()].map(([year, value]) => ({ year, ...value }));
  }, [result]);

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-[380px_minmax(0,1fr)] lg:items-start">
      {/* 입력 */}
      <form className="card w-full min-w-0 border border-[var(--border)] p-5" onSubmit={(event) => event.preventDefault()}>
        <h2 className="text-[15px] font-extrabold">대출 조건</h2>

        <div className="mt-4 space-y-4">
          <label className="field">
            <span>대출금</span>
            <div className="relative">
              <input
                className="input pr-9 text-right"
                inputMode="numeric"
                value={withCommas(principal)}
                onChange={(event) => setPrincipal(digits(event.target.value))}
                aria-describedby="principal-help"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-[var(--text-subtle)]">원</span>
            </div>
            <p id="principal-help" className="hint">일반경영안정자금은 연 {rules.generalLimitManwon.toLocaleString("ko-KR")}만원까지입니다.</p>
          </label>

          <label className="field">
            <span>연 금리</span>
            <div className="relative">
              <input
                className="input pr-8 text-right"
                inputMode="decimal"
                value={rate}
                onChange={(event) => setRate(event.target.value)}
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-[var(--text-subtle)]">%</span>
            </div>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {presets.map((preset) => (
                <button
                  key={preset.rate}
                  type="button"
                  className="chip h-7 text-[12px]"
                  aria-pressed={Number(rate) === preset.rate}
                  onClick={() => setRate(String(preset.rate))}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="field">
              <span>거치기간</span>
              <div className="relative">
                <input className="input pr-7 text-right" inputMode="decimal" value={grace} onChange={(event) => setGrace(event.target.value)} />
                <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[13px] text-[var(--text-subtle)]">년</span>
              </div>
            </label>
            <label className="field">
              <span>상환기간</span>
              <div className="relative">
                <input className="input pr-7 text-right" inputMode="decimal" value={term} onChange={(event) => setTerm(event.target.value)} />
                <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[13px] text-[var(--text-subtle)]">년</span>
              </div>
            </label>
          </div>
          <p className="hint -mt-2">소진공 기본은 &lsquo;{rules.standard.termYears}년 이내(거치 {rules.standard.graceYears}년 포함)&rsquo;이라 거치 {rules.standard.graceYears}년 + 상환 {rules.standard.termYears - rules.standard.graceYears}년입니다.</p>

          <label className="field">
            <span>상환 방식</span>
            <select className="select" value={method} onChange={(event) => setMethod(event.target.value as RepayMethod)}>
              {METHODS.map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
            <p className="hint">{METHODS.find((item) => item.id === method)?.help}</p>
          </label>

          <label className="field">
            <span>보증료율 (연, 선택)</span>
            <div className="relative">
              <input className="input pr-8 text-right" inputMode="decimal" value={fee} onChange={(event) => setFee(event.target.value)} />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-[var(--text-subtle)]">%</span>
            </div>
            <p className="hint">보증서부 대리대출은 보증기관 보증료가 따로 붙습니다. 은행·보증기관 안내 값을 넣어 보세요.</p>
          </label>
        </div>
      </form>

      {/* 결과 */}
      <div className="min-w-0">
        <div className="result-hero">
          <p className="result-label">월 평균 납부액</p>
          <p className="result-value mt-1">{num(result.monthlyAverage)}원</p>
          <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">
            {result.months}개월(거치 {result.graceMonths}개월 포함) 기준 평균입니다. 실제 납부액은 달마다 다릅니다.
          </p>

          <dl className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {[
              { label: "거치 중 납부", value: `${num(result.gracePayment)}원`, note: "이자(+보증료)" },
              { label: "첫 상환 회차", value: `${num(result.firstRepayment)}원`, note: "거치 끝난 뒤" },
              { label: "가장 많은 달", value: `${num(result.peakPayment)}원`, note: `${result.peakMonth}개월차` },
              { label: "총 상환액", value: `${num(result.totalPayment)}원`, note: "원금+이자+보증료" },
            ].map((item) => (
              <div key={item.label} className="rounded-[var(--r-md)] border border-[var(--border)] bg-white px-3 py-2">
                <dt className="text-[11.5px] font-bold text-[var(--text-subtle)]">{item.label}</dt>
                <dd className="text-[14px] font-extrabold tabular-nums">{item.value}</dd>
                <dd className="text-[11px] text-[var(--text-subtle)]">{item.note}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
          <div className="stat-card">
            <span className="text-[12px] font-bold text-[var(--text-subtle)]">총 이자</span>
            <span className="figure-inline text-[1.15rem]">{num(result.totalInterest)}원</span>
          </div>
          <div className="stat-card">
            <span className="text-[12px] font-bold text-[var(--text-subtle)]">총 보증료</span>
            <span className="figure-inline text-[1.15rem]">{num(result.totalFee)}원</span>
          </div>
          <div className="stat-card">
            <span className="text-[12px] font-bold text-[var(--text-subtle)]">원금</span>
            <span className="figure-inline text-[1.15rem]">{num(result.totalPrincipal)}원</span>
          </div>
        </div>

        <div className="table-wrap card mt-4 border border-[var(--border)]">
          <table className="data-table">
            <caption className="sr-only">연도별 납부 요약</caption>
            <thead>
              <tr>
                <th scope="col">연차</th>
                <th scope="col" className="num">납부액</th>
                <th scope="col" className="num">이자</th>
                <th scope="col" className="num">원금</th>
                <th scope="col" className="num">남은 원금</th>
              </tr>
            </thead>
            <tbody>
              {yearly.map((row) => {
                const lastMonth = Math.min(row.year * 12, result.months);
                const balance = result.rows[lastMonth - 1]?.balance ?? 0;
                return (
                  <tr key={row.year}>
                    <td className="font-semibold">{row.year}년차</td>
                    <td className="num">{num(row.payment)}원</td>
                    <td className="num">{num(row.interest)}원</td>
                    <td className="num">{num(row.principal)}원</td>
                    <td className="num">{num(balance)}원</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <details className="mt-4 rounded-[var(--r-md)] border border-[var(--border)] bg-white p-4">
          <summary className="cursor-pointer text-[13.5px] font-bold">월별 납부 내역 {result.months}개월 펼쳐 보기</summary>
          <div className="table-wrap mt-3 max-h-[420px] overflow-y-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">회차</th>
                  <th scope="col" className="num">납부액</th>
                  <th scope="col" className="num">원금</th>
                  <th scope="col" className="num">이자</th>
                  <th scope="col" className="num">남은 원금</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => (
                  <tr key={row.month}>
                    <td>{row.month}</td>
                    <td className="num">{num(row.payment)}</td>
                    <td className="num">{num(row.principal)}</td>
                    <td className="num">{num(row.interest)}</td>
                    <td className="num">{num(row.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>

        <p className="mt-3 text-[12px] leading-relaxed text-[var(--text-subtle)]">
          월 단위 단리(잔액 × 연이율 ÷ 12)로 계산했습니다. 실제 대출은 은행 전산의 일수 계산·휴일 이자·인지세 등으로 몇 천원 차이가 날 수 있습니다.
          원금 70%는 3개월마다 12회 분할하고 30%는 만기에 갚는 구조로 계산합니다.
        </p>
      </div>
    </div>
  );
}
