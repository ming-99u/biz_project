"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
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
/** 일반 자금 / 특수자금 / 전체 — 첫 화면은 일반 소상공인 자금부터 */
type Scope = "general" | "special" | "all";

/** 정책자금 18개 상품 비교표 — 방식·자금군·정렬·우대금리 반영 토글
 *
 * initial: URL 파라미터(`?channel=대리대출&sort=rate`)로 미리 고른 필터 — 에이전트·공유 링크용.
 * 특수자금(재해·호우피해·장애인·홈플러스피해)은 기본 화면에서 빼고 탭으로 나눈다(2026-12-04).
 * 좁은 화면에서는 표 대신 카드로 — 적용금리·한도가 스크롤 없이 바로 보이게 한다.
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
  const hasSpecial = products.some((fund) => fund.special);
  const [scope, setScope] = useState<Scope>(initial?.scope ?? (hasSpecial ? "general" : "all"));
  const [channel, setChannel] = useState<string>(initial?.channel ?? "전체");
  const [group, setGroup] = useState<string>(initial?.group ?? "전체");
  const [applyPreference, setApplyPreference] = useState(initial?.prefer ?? false);
  const [sort, setSort] = useState<SortKey>(initial?.sort ?? "official");
  const [query, setQuery] = useState(initial?.q ?? "");

  const scoped = useMemo(
    () => products.filter((fund) => (scope === "all" ? true : scope === "special" ? !!fund.special : !fund.special)),
    [products, scope],
  );

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = scoped.filter((fund) => {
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
  }, [products, scoped, channel, group, applyPreference, sort, query, maxPreferentialRate]);

  const generalCount = products.filter((fund) => !fund.special).length;
  const specialCount = products.length - generalCount;
  const shownRate = (fund: FundProduct) => (applyPreference ? rateWithPreference(fund, maxPreferentialRate) : fund.rate);

  return (
    <div>
      {/* 일반 / 특수자금 탭 — 재해·장애인 자금이 1면을 차지하지 않게 */}
      {hasSpecial && (
        <div className="mb-3 flex flex-wrap items-center gap-1.5" role="tablist" aria-label="자금 구분">
          {(
            [
              { value: "general", label: `일반 자금 ${generalCount}` },
              { value: "special", label: `특수자금 ${specialCount}` },
              { value: "all", label: `전체 ${products.length}` },
            ] as { value: Scope; label: string }[]
          ).map((tab) => (
            <button
              key={tab.value}
              type="button"
              className="chip"
              aria-pressed={scope === tab.value}
              onClick={() => setScope(tab.value)}
            >
              {tab.label}
            </button>
          ))}
          <span className="text-[12px] text-[var(--text-subtle)]">
            {scope === "special" ? "재해·호우피해·장애인·홈플러스피해 확인이 필요한 자금입니다." : ""}
          </span>
        </div>
      )}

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

      {/* 좁은 화면 — 표를 옆으로 밀지 않아도 적용금리·한도가 바로 보이는 카드 */}
      <ul className="mt-3 grid gap-2 md:hidden">
        {rows.map((fund) => {
          const shown = shownRate(fund);
          const discounted = shown < fund.rate;
          return (
            <li key={fund.id} className="card border border-[var(--border)] p-3.5">
              <div className="flex items-start justify-between gap-2">
                <Link href={`/funds/${encodeURIComponent(fund.id)}`} className="min-w-0 text-[14.5px] font-extrabold leading-snug text-[var(--text)] underline-offset-2 hover:underline">
                  {fund.name}
                </Link>
                <span className="shrink-0 text-right">
                  <span className="figure-inline block text-[1.15rem] font-extrabold">{rateText(shown)}</span>
                  <span className="block text-[11px] font-semibold text-[var(--text-subtle)]">
                    {discounted ? `우대 · 원 ${rateText(fund.rate)}` : fund.rateType}
                  </span>
                </span>
              </div>
              <dl className="mt-2 divide-y divide-[var(--border)] text-[12.5px]">
                <div className="flex gap-2 py-1.5">
                  <dt className="w-10 shrink-0 font-bold text-[var(--text-subtle)]">한도</dt>
                  <dd className="min-w-0 font-semibold leading-snug">{fund.limitText}</dd>
                </div>
                <div className="flex gap-2 py-1.5">
                  <dt className="w-10 shrink-0 font-bold text-[var(--text-subtle)]">기간</dt>
                  <dd className="min-w-0 leading-snug text-[var(--text-muted)]">{fund.termText}</dd>
                </div>
              </dl>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className={`badge ${fund.channel === "직접대출" ? "badge-accent" : "badge-muted"}`}>{fund.channel}</span>
                {fund.special ? <span className="badge badge-muted">특수자금</span> : null}
                <Link href={`/calculator/repay?fund=${encodeURIComponent(fund.id)}`} className="ml-auto text-[12px] font-bold text-[var(--accent-dark)] underline underline-offset-2">
                  상환액 계산 →
                </Link>
              </div>
            </li>
          );
        })}
      </ul>

      {/* 넓은 화면 — 표 */}
      <div className="table-wrap card mt-3 hidden border border-[var(--border)] md:block">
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
              const shown = shownRate(fund);
              const discounted = shown < fund.rate;
              return (
                <tr key={fund.id}>
                  <td>
                    <Link href={`/funds/${encodeURIComponent(fund.id)}`} className="font-bold text-[var(--text)] underline-offset-2 hover:underline">
                      {fund.name}
                    </Link>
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
                  <td className="max-w-[220px] text-[var(--text-muted)]">
                    <span className="block leading-snug">{fund.limitText}</span>
                    {fund.limitNote ? <span className="mt-0.5 block text-[11.5px] text-[var(--text-subtle)]">{fund.limitNote}</span> : null}
                  </td>
                  <td className="max-w-[220px] text-[12px] leading-relaxed text-[var(--text-muted)]">
                    <span className="block">{fund.termText}</span>
                    {fund.repayText !== "공고 확인" ? <span className="block text-[var(--text-subtle)]">{fund.repayText}</span> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--text-subtle)]">
        한도·기간은 「2026년 소상공인 정책자금 융자사업」 공고(중소벤처기업부 공고 제2026–616호)의 자금별 조건을 그대로 옮겼습니다.
        이름을 누르면 그 자금의 대상·절차·계산기로 이어집니다. 기업당 한도는 운전자금 5억원(시설자금 포함 10억원) 이내이고,
        긴급경영안정자금은 이와 별도로 운용됩니다.
      </p>
    </div>
  );
}
