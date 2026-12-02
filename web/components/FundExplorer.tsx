"use client";

import { useMemo, useState } from "react";
import {
  FUNDS,
  FUND_CHANNELS,
  FUND_GROUPS,
  FundProduct,
  MAX_PREFERENTIAL_RATE,
  rateText,
  rateWithPreference,
} from "@/lib/funds";
import type { FundFilterPrefill } from "@/lib/prefill";

type SortKey = "official" | "rate" | "name" | "channel";

/** 정책자금 18개 상품 비교표 — 방식·자금군·정렬·우대금리 반영 토글
 *
 * initial: URL 파라미터(`?channel=대리대출&sort=rate`)로 미리 고른 필터 — 에이전트·공유 링크용.
 */
export default function FundExplorer({
  products = FUNDS,
  maxPreferentialRate = MAX_PREFERENTIAL_RATE,
  initial,
}: {
  products?: FundProduct[];
  maxPreferentialRate?: number;
  initial?: FundFilterPrefill;
}) {
  const [channel, setChannel] = useState<string>(initial?.channel ?? "전체");
  const [group, setGroup] = useState<string>(initial?.group ?? "전체");
  const [applyPreference, setApplyPreference] = useState(initial?.prefer ?? false);
  const [sort, setSort] = useState<SortKey>(initial?.sort ?? "official");
  const [query, setQuery] = useState(initial?.q ?? "");

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = products.filter((fund) => {
      if (channel !== "전체" && fund.channel !== channel) return false;
      if (group !== "전체" && fund.group !== group) return false;
      if (q && !`${fund.name} ${fund.target}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const value = (fund: FundProduct) => (applyPreference ? rateWithPreference(fund, maxPreferentialRate) : fund.rate);
    return filtered.sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name, "ko");
      if (sort === "channel") return a.channel.localeCompare(b.channel, "ko") || value(a) - value(b);
      if (sort === "official") return products.indexOf(a) - products.indexOf(b);
      return value(a) - value(b);
    });
  }, [products, channel, group, applyPreference, sort, query, maxPreferentialRate]);

  return (
    <div>
      {/* 필터 */}
      <div className="flex flex-col gap-3 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 text-[12px] font-bold text-[var(--text-subtle)]">방식</span>
          {["전체", ...FUND_CHANNELS].map((value) => (
            <button
              key={value}
              type="button"
              className="chip"
              aria-pressed={channel === value}
              onClick={() => setChannel(value)}
            >
              {value}
            </button>
          ))}
          <span aria-hidden="true" className="mx-1 h-4 w-px bg-[var(--border-strong)]" />
          <span className="mr-0.5 text-[12px] font-bold text-[var(--text-subtle)]">자금</span>
          {["전체", ...FUND_GROUPS].map((value) => (
            <button
              key={value}
              type="button"
              className="chip"
              aria-pressed={group === value}
              onClick={() => setGroup(value)}
            >
              {value.replace("자금", "")}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="field min-w-[180px] flex-1">
            <span className="sr-only">상품 검색</span>
            <input
              className="input"
              placeholder="상품명·대상으로 찾기 (예: 청년, 대환, 재해)"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              inputMode="search"
            />
          </label>

          <label className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--text-muted)]">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--accent)]"
              checked={applyPreference}
              onChange={(event) => setApplyPreference(event.target.checked)}
            />
            우대 최대 {maxPreferentialRate}%p 반영
          </label>

          <label className="flex shrink-0 items-center gap-2 whitespace-nowrap text-[13.5px] font-semibold text-[var(--text-muted)]">
            정렬
            <select className="select w-auto" value={sort} onChange={(event) => setSort(event.target.value as SortKey)}>
              <option value="official">공식 표 순서</option>
              <option value="rate">금리 낮은 순</option>
              <option value="name">이름 순</option>
              <option value="channel">방식 순</option>
            </select>
          </label>
        </div>
      </div>

      <p className="mt-3 text-[13px] text-[var(--text-muted)]">
        <strong className="figure-inline">{rows.length}</strong>개 상품
        {applyPreference ? " · 우대금리를 모두 받았다고 가정한 금리입니다(고정금리 상품은 그대로)." : " · 공고에 적힌 적용금리입니다."}
      </p>

      {/* 표 */}
      <div className="table-wrap card mt-3 border border-[var(--border)]">
        <table className="data-table min-w-[860px]">
          <caption className="sr-only">소상공인 정책자금 상품별 금리·한도 비교</caption>
          <thead>
            <tr>
              <th scope="col">상품</th>
              <th scope="col">방식</th>
              <th scope="col" className="num">기준금리</th>
              <th scope="col" className="num">가산</th>
              <th scope="col" className="num">적용금리</th>
              <th scope="col">한도</th>
              <th scope="col">기간·상환</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((fund) => {
              const shown = applyPreference ? rateWithPreference(fund, maxPreferentialRate) : fund.rate;
              const discounted = shown < fund.rate;
              return (
                <tr key={fund.id}>
                  <td>
                    <p className="font-bold text-[var(--text)]">{fund.name}</p>
                    <p className="mt-0.5 max-w-[380px] text-[12px] leading-relaxed text-[var(--text-subtle)]">{fund.target}</p>
                    {fund.note ? <p className="mt-1 text-[12px] leading-relaxed text-[var(--warn)]">{fund.note}</p> : null}
                  </td>
                  <td>
                    <span className={`badge ${fund.channel === "직접대출" ? "badge-accent" : "badge-muted"}`}>{fund.channel}</span>
                  </td>
                  <td className="num text-[var(--text-muted)]">{fund.baseRate !== null ? rateText(fund.baseRate) : "고정"}</td>
                  <td className="num text-[var(--text-muted)]">
                    {fund.spread === null ? "—" : fund.spread === 0 ? "+0.0%p" : `+${fund.spread}%p`}
                  </td>
                  <td className="num">
                    <span className="text-[15px] font-extrabold">{rateText(shown)}</span>
                    {discounted ? <span className="ml-1 text-[11.5px] font-bold text-[var(--ok)]">우대</span> : null}
                    <span className="block text-[11.5px] font-medium text-[var(--text-subtle)]">{fund.rateType}</span>
                  </td>
                  <td className="text-[var(--text-muted)]">{fund.limitText}</td>
                  <td className="max-w-[200px] text-[12px] leading-relaxed text-[var(--text-muted)]">
                    {fund.termText === "공고 확인" ? "—" : fund.termText}
                    {fund.repayText !== "공고 확인" ? <span className="block text-[var(--text-subtle)]">{fund.repayText}</span> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--text-subtle)]">
        한도·기간이 &lsquo;공고 확인&rsquo;인 상품은 「2026년 소상공인 정책자금 융자사업」 공고문에서 자금별 조건을 확인해야 합니다.
        기업당 한도는 운전자금 5억원(시설자금 포함 10억원) 이내이고, 긴급경영안정자금은 이와 별도로 운용됩니다.
      </p>
    </div>
  );
}
