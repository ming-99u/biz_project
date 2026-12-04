"use client";

import { useMemo, useState } from "react";
import { num, withCommas, digits } from "@/lib/format";
import { simulateRefinance } from "@/lib/loan";
import type { RefinanceRules } from "@/lib/calc-rules";
import type { RefinancePrefill } from "@/lib/prefill";

/**
 * 대환대출 절감 계산기.
 *  - 왼쪽: 지금 갚고 있는 고금리 대출
 *  - 오른쪽: 정책 대환대출(기본 연 4.50% 고정 — DB 규칙)로 바꿨을 때(같은 기간, 원리금균등)
 * 두 값을 나란히 놓고 월 납부액·총 이자·순 절감을 보여 준다.
 *
 * initial: URL 파라미터(`?balance=…&oldRate=…`)로 미리 채운 값.
 */
export default function RefinanceCalculator({ rules, initial }: { rules: RefinanceRules; initial?: RefinancePrefill }) {
  const [balance, setBalance] = useState(initial?.balance ?? "50000000");
  const [oldRate, setOldRate] = useState(initial?.oldRate ?? "9.5");
  const [years, setYears] = useState(initial?.years ?? "5");
  const [newRate, setNewRate] = useState(initial?.newRate ?? String(rules.rate));
  const [feeRate, setFeeRate] = useState(initial?.fee ?? "0");

  const result = useMemo(
    () =>
      simulateRefinance({
        balance: Number(digits(balance) || 0),
        oldRate: Number(oldRate.replace(/[^\d.]/g, "")) || 0,
        remainYears: Number(years.replace(/[^\d.]/g, "")) || 0,
        newRate: Number(newRate.replace(/[^\d.]/g, "")) || 0,
        prepayFeeRate: Number(feeRate.replace(/[^\d.]/g, "")) || 0,
      }),
    [balance, oldRate, years, newRate, feeRate],
  );

  const savingPositive = result.netSaving > 0;

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-[380px_minmax(0,1fr)] lg:items-start">
      <form className="card w-full min-w-0 border border-[var(--border)] p-5" onSubmit={(event) => event.preventDefault()}>
        <h2 className="text-[15px] font-extrabold">지금 대출과 바꿀 대출</h2>

        <div className="mt-4 space-y-4">
          <label className="field">
            <span>남은 대출 잔액</span>
            <div className="relative">
              <input className="input pr-9 text-right" inputMode="numeric" value={withCommas(balance)} onChange={(event) => setBalance(digits(event.target.value))} />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-[var(--text-subtle)]">원</span>
            </div>
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="field">
              <span>기존 금리</span>
              <div className="relative">
                <input className="input pr-7 text-right" inputMode="decimal" value={oldRate} onChange={(event) => setOldRate(event.target.value)} />
                <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[13px] text-[var(--text-subtle)]">%</span>
              </div>
            </label>
            <label className="field">
              <span>남은 기간</span>
              <div className="relative">
                <input className="input pr-7 text-right" inputMode="decimal" value={years} onChange={(event) => setYears(event.target.value)} />
                <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[13px] text-[var(--text-subtle)]">년</span>
              </div>
            </label>
          </div>

          <label className="field">
            <span>대환대출 금리</span>
            <div className="relative">
              <input className="input pr-7 text-right" inputMode="decimal" value={newRate} onChange={(event) => setNewRate(event.target.value)} />
              <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[13px] text-[var(--text-subtle)]">%</span>
            </div>
            <p className="hint">{rules.note}</p>
          </label>

          <label className="field">
            <span>중도상환수수료율</span>
            <div className="relative">
              <input className="input pr-7 text-right" inputMode="decimal" value={feeRate} onChange={(event) => setFeeRate(event.target.value)} />
              <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[13px] text-[var(--text-subtle)]">%</span>
            </div>
            <p className="hint">잔액의 몇 %를 수수료로 내는지 넣으세요. 정책 대환은 보통 없습니다(0).</p>
          </label>
        </div>
      </form>

      <div className="min-w-0">
        <div className={`result-hero ${savingPositive ? "" : "opacity-80"}`}>
          <p className="result-label">{savingPositive ? "바꾸면 아끼는 돈" : "바꿔도 줄지 않는 금액"}</p>
          <p className={`result-value mt-1 ${savingPositive ? "text-[var(--accent-dark)]" : "text-[var(--danger)]"}`}>
            {num(Math.abs(result.netSaving))}원
          </p>
          <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">
            총 이자 차이 {num(Math.abs(result.totalSaving))}원에서 중도상환수수료 {num(result.feeAmount)}원을 뺀 값입니다({result.months}개월 기준).
          </p>
          {!savingPositive ? (
            <p className="mt-2 rounded-[8px] bg-[var(--danger-soft)] px-3 py-2 text-[12.5px] font-semibold text-[var(--danger)]">
              지금 금리가 대환 금리보다 낮거나 수수료가 큽니다. 이 조건이면 갈아타는 이득이 없습니다.
            </p>
          ) : null}
        </div>

        <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
          <div className="stat-card">
            <span className="text-[12px] font-bold text-[var(--text-subtle)]">월 납부액 차이</span>
            <span className="figure-inline text-[1.15rem]">{num(result.monthlySaving)}원</span>
            <span className="text-[11.5px] text-[var(--text-subtle)]">
              {num(result.old.monthly)}원 → {num(result.next.monthly)}원
            </span>
          </div>
          <div className="stat-card">
            <span className="text-[12px] font-bold text-[var(--text-subtle)]">총 이자 차이</span>
            <span className="figure-inline text-[1.15rem]">{num(result.totalSaving)}원</span>
            <span className="text-[11.5px] text-[var(--text-subtle)]">
              {num(result.old.totalInterest)} → {num(result.next.totalInterest)}
            </span>
          </div>
          <div className="stat-card">
            <span className="text-[12px] font-bold text-[var(--text-subtle)]">수수료 회수</span>
            <span className="figure-inline text-[1.15rem]">
              {result.breakEvenMonths === null ? "—" : result.feeAmount === 0 ? "바로" : `${result.breakEvenMonths}개월`}
            </span>
            <span className="text-[11.5px] text-[var(--text-subtle)]">수수료 {num(result.feeAmount)}원</span>
          </div>
        </div>

        <div className="table-wrap card mt-4 border border-[var(--border)]">
          <table className="data-table">
            <caption className="sr-only">기존 대출과 대환대출 비교</caption>
            <thead>
              <tr>
                <th scope="col">구분</th>
                <th scope="col" className="num">금리</th>
                <th scope="col" className="num">월 납부액</th>
                <th scope="col" className="num">총 이자</th>
                <th scope="col" className="num">총 납부액</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="font-semibold">지금 대출</td>
                <td className="num">{oldRate}%</td>
                <td className="num">{num(result.old.monthly)}원</td>
                <td className="num">{num(result.old.totalInterest)}원</td>
                <td className="num">{num(result.old.totalPayment)}원</td>
              </tr>
              <tr>
                <td className="font-semibold">정책 대환대출</td>
                <td className="num">{newRate}%</td>
                <td className="num font-extrabold">{num(result.next.monthly)}원</td>
                <td className="num font-extrabold">{num(result.next.totalInterest)}원</td>
                <td className="num">{num(result.next.totalPayment)}원</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="mt-4 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface-subtle)] p-4 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
          <p className="font-bold text-[var(--text)]">대환대출 조건 (공식 안내)</p>
          <ul className="mt-1.5 space-y-1">
            <li>· 대상: 중·저신용 소상공인이 가진 은행권·비은행권 고금리 대출, 또는 만기연장에 어려움이 있는 대출</li>
            <li>· 금리: 연 {rules.rate}% 고정({rules.year}년 기준) · 우대금리 없음</li>
            <li>· 한도·기간은 공고에서 확인해야 합니다. 신청은 소상공인정책자금(ols.semas.or.kr) 온라인 접수입니다.</li>
            <li>· 기존 대출을 먼저 갚아야 하므로, 중도상환수수료와 대환 가능 여부를 은행에 먼저 확인하세요.</li>
          </ul>
        </div>

        <p className="mt-3 text-[12px] leading-relaxed text-[var(--text-subtle)]">
          두 대출을 같은 잔액·같은 남은 기간의 원리금균등으로 비교했습니다. 실제 대환은 기존 대출의 상환 방식(만기일시·원금균등)에 따라
          차이가 날 수 있습니다.
        </p>
      </div>
    </div>
  );
}
