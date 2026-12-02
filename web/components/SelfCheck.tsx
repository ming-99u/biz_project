"use client";

import { useMemo, useState } from "react";
import { BUSINESS_TYPES, EMPTY_PROFILE, Profile, runSelfCheck, FundJudgement, preferenceSum } from "@/lib/self-check";
import { digits, withCommas, num } from "@/lib/format";
import { rateText, type FundProduct } from "@/lib/funds";
import type { SelfCheckRules } from "@/lib/calc-rules";
import type { SelfCheckPrefill } from "@/lib/prefill";

const FLAGS: { key: keyof Profile["flags"]; label: string; help?: string }[] = [
  { key: "isWoman", label: "여성기업", help: "우대 0.1%p" },
  { key: "hasDisability", label: "장애인기업(장애인복지카드·확인서)", help: "우대 0.1%p" },
  { key: "hasYouthWorker", label: "청년(만 39세 이하) 근로자를 1년 안에 고용하고 유지 중" },
  { key: "creditEducation", label: "소상공인 지식배움터 신용관리 교육 이수" },
  { key: "hasHighRateLoan", label: "7% 이상 고금리 대출이 있거나 만기연장이 어렵다" },
  { key: "hasRehabProgram", label: "희망리턴패키지 수료·재창업·채무조정 등 재도전 요건이 있다" },
  { key: "hasGrowthTrack", label: "수출·매출성장·스마트공장·백년가게·TOPS 등 성장 요건이 있다" },
  { key: "hasDisasterCert", label: "재해 중소기업(소상공인) 확인증이 있다" },
  { key: "hasHomeplusDamage", label: "홈플러스 입점·거래 피해가 확인된다" },
  { key: "hasGeojeDamage", label: "거제·통영 호우피해 확인증이 있다" },
  { key: "hasTaxDelinquency", label: "세금 체납 중이다" },
  { key: "isClosed", label: "휴업·폐업 중이다" },
];

function VerdictBadge({ verdict }: { verdict: FundJudgement["verdict"] }) {
  if (verdict === "eligible") return <span className="badge badge-ok">조건 충족</span>;
  if (verdict === "check") return <span className="badge badge-warn">확인 필요</span>;
  return <span className="badge badge-muted">제외</span>;
}

/**
 * initial: URL 파라미터(`?type=retail&revenue=80000000&flags=woman`)로 미리 채운 값.
 * 값은 서버(page.tsx)에서 검증해 넘긴다 — 여기서는 받은 것만 입력 상태에 넣는다.
 */
export default function SelfCheck({
  rules,
  products,
  initial,
}: {
  rules: SelfCheckRules;
  products: FundProduct[];
  initial?: SelfCheckPrefill;
}) {
  const [profile, setProfile] = useState<Profile>(() => ({
    ...EMPTY_PROFILE,
    ...(initial?.businessTypeId ? { businessTypeId: initial.businessTypeId } : {}),
    ...(initial?.years !== undefined ? { years: initial.years } : {}),
    ...(initial?.age !== undefined ? { age: initial.age } : {}),
    ...(initial?.annualRevenue !== undefined ? { annualRevenue: initial.annualRevenue } : {}),
    ...(initial?.employees !== undefined ? { employees: initial.employees } : {}),
    ...(initial?.creditScore !== undefined ? { creditScore: initial.creditScore } : {}),
    ...(initial?.region ? { region: initial.region } : {}),
    flags: { ...EMPTY_PROFILE.flags, ...(initial?.flags ?? {}) },
  }));
  const [revenue, setRevenue] = useState(
    initial?.annualRevenue !== undefined ? String(initial.annualRevenue) : "80000000",
  );
  const [showExcluded, setShowExcluded] = useState(false);

  const current: Profile = useMemo(() => ({ ...profile, annualRevenue: Number(digits(revenue) || 0) }), [profile, revenue]);
  const result = useMemo(() => runSelfCheck(current, rules, products), [current, rules, products]);
  const prefer = preferenceSum(current);

  const set = <K extends keyof Profile>(key: K, value: Profile[K]) => setProfile((prev) => ({ ...prev, [key]: value }));
  const toggle = (key: keyof Profile["flags"]) =>
    setProfile((prev) => ({ ...prev, flags: { ...prev.flags, [key]: !prev.flags[key] } }));

  return (
    <div className="grid gap-6 lg:grid-cols-[400px_minmax(0,1fr)] lg:items-start">
      {/* 입력 */}
      <form className="card border border-[var(--border)] p-5" onSubmit={(event) => event.preventDefault()}>
        <h2 className="text-[15px] font-extrabold">내 사업 조건</h2>
        <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">입력한 내용은 서버로 보내지 않습니다. 화면 안에서만 계산합니다.</p>

        <div className="mt-4 space-y-3.5">
          <label className="field">
            <span>업종</span>
            <select className="select" value={profile.businessTypeId} onChange={(event) => set("businessTypeId", event.target.value)}>
              {BUSINESS_TYPES.map((type) => (
                <option key={type.id} value={type.id}>{type.label}</option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="field">
              <span>업력</span>
              <div className="relative">
                <input className="input pr-7 text-right" inputMode="numeric" value={profile.years} onChange={(event) => set("years", Number(digits(event.target.value) || 0))} />
                <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[13px] text-[var(--text-subtle)]">년</span>
              </div>
            </label>
            <label className="field">
              <span>대표 나이</span>
              <div className="relative">
                <input className="input pr-7 text-right" inputMode="numeric" value={profile.age} onChange={(event) => set("age", Number(digits(event.target.value) || 0))} />
                <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[13px] text-[var(--text-subtle)]">세</span>
              </div>
            </label>
          </div>

          <label className="field">
            <span>연매출</span>
            <div className="relative">
              <input className="input pr-9 text-right" inputMode="numeric" value={withCommas(revenue)} onChange={(event) => setRevenue(digits(event.target.value))} />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-[var(--text-subtle)]">원</span>
            </div>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="field">
              <span>상시근로자</span>
              <div className="relative">
                <input className="input pr-6 text-right" inputMode="numeric" value={profile.employees} onChange={(event) => set("employees", Number(digits(event.target.value) || 0))} />
                <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[13px] text-[var(--text-subtle)]">인</span>
              </div>
            </label>
            <label className="field">
              <span>NCB 신용점수</span>
              <input className="input text-right" inputMode="numeric" value={profile.creditScore} onChange={(event) => set("creditScore", Math.min(1000, Number(digits(event.target.value) || 0)))} />
            </label>
          </div>
          <p className="hint -mt-2">대표·무급 가족·3개월 이내 단기 근로자는 빼고 셉니다. 제조·건설·운수·광업은 10인, 그 밖은 5인 미만이 소상공인입니다.</p>

          <fieldset className="field">
            <legend className="text-[var(--fs-sm)] font-bold text-[var(--text-muted)]">지역</legend>
            <div className="flex gap-2">
              {(["수도권", "비수도권"] as const).map((value) => (
                <button key={value} type="button" className="chip" aria-pressed={profile.region === value} onClick={() => set("region", value)}>
                  {value}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-[var(--fs-sm)] font-bold text-[var(--text-muted)]">해당하는 항목</legend>
            <div className="mt-2 grid gap-1.5">
              {FLAGS.map((flag) => (
                <label key={flag.key} className="flex items-start gap-2 text-[13px] leading-snug text-[var(--text-muted)]">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
                    checked={profile.flags[flag.key]}
                    onChange={() => toggle(flag.key)}
                  />
                  <span>
                    {flag.label}
                    {flag.help ? <span className="ml-1 text-[11.5px] text-[var(--ok)]">{flag.help}</span> : null}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      </form>

      {/* 결과 */}
      <div>
        <div className="result-hero">
          <p className="result-label">진단 결과</p>
          <p className="mt-1 text-[clamp(1.3rem,3.2vw,1.65rem)] font-extrabold tracking-[-0.03em]">
            조건 충족 <span className="text-[var(--ok)]">{result.eligible.length}</span>개 · 확인 필요{" "}
            <span className="text-[var(--warn)]">{result.check.length}</span>개 · 제외 {result.excluded.length}개
          </p>
          <p className="mt-1.5 text-[13px] text-[var(--text-muted)]">
            {result.estimatedAnnualLimitManwon > 0 ? (
              <>
                지금 조건으로 받을 수 있는 자금의 연간 한도 합계는 <strong className="text-[var(--text)]">{num(result.estimatedAnnualLimitManwon)}만원</strong>
                {result.hasUnknownLimit ? "(한도를 공고에서 확인해야 하는 상품은 빠진 값입니다)" : ""}입니다.
              </>
            ) : (
              "조건 충족 상품이 없습니다. 확인 필요 항목을 먼저 살펴보세요."
            )}
          </p>
          {prefer > 0 ? <p className="mt-1 text-[12.5px] text-[var(--ok)]">우대금리 예상 {prefer}%p (비수도권·여성·장애인 항목)</p> : null}
        </div>

        {result.blockingReasons.length > 0 ? (
          <div className="mt-3 rounded-[var(--r-md)] border border-[var(--danger-border)] bg-[var(--danger-soft)] p-4">
            <p className="text-[13.5px] font-extrabold text-[var(--danger)]">공통 요건에서 걸립니다</p>
            <ul className="mt-1.5 space-y-1 text-[13px] leading-relaxed text-[var(--danger)]">
              {result.blockingReasons.map((reason) => (
                <li key={reason}>· {reason}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {/* 조건 충족 */}
        <section className="mt-5">
          <h2 className="text-[16px] font-extrabold">받을 수 있는 자금</h2>
          {result.eligible.length === 0 ? (
            <p className="mt-2 text-[13.5px] text-[var(--text-muted)]">조건 충족 상품이 없습니다.</p>
          ) : (
            <ul className="mt-2 grid gap-2">
              {result.eligible.map((item) => (
                <li key={item.fund.id} className="card border border-[var(--ok-border)] bg-[var(--ok-soft)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[14.5px] font-extrabold">{item.fund.name}</p>
                    <div className="flex items-center gap-1.5">
                      <span className="badge badge-muted">{item.fund.channel}</span>
                      <VerdictBadge verdict={item.verdict} />
                    </div>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-[var(--text-muted)]">
                    <span>적용금리 <strong className="text-[var(--text)]">{rateText(item.fund.rate)}</strong>{item.rateAfterPreference < item.fund.rate ? ` → 우대 시 ${rateText(item.rateAfterPreference)}` : ""}</span>
                    <span>한도 <strong className="text-[var(--text)]">{item.limitLabel}</strong></span>
                    <span>기간 {item.fund.termText}</span>
                  </div>
                  <p className="mt-1 text-[12px] leading-relaxed text-[var(--text-subtle)]">{item.fund.target}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 확인 필요 */}
        <section className="mt-5">
          <h2 className="text-[16px] font-extrabold">확인해 볼 자금</h2>
          {result.check.length === 0 ? (
            <p className="mt-2 text-[13.5px] text-[var(--text-muted)]">없습니다.</p>
          ) : (
            <ul className="mt-2 grid gap-2">
              {result.check.map((item) => (
                <li key={item.fund.id} className="card border border-[var(--warn-border)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[14px] font-bold">{item.fund.name}</p>
                    <VerdictBadge verdict={item.verdict} />
                  </div>
                  <ul className="mt-1.5 space-y-1 text-[12.5px] leading-relaxed text-[var(--warn)]">
                    {item.reasons.map((reason) => (
                      <li key={reason}>· {reason}</li>
                    ))}
                  </ul>
                  <p className="mt-1 text-[12px] text-[var(--text-subtle)]">
                    적용금리 {rateText(item.fund.rate)} · 한도 {item.limitLabel}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 제외 */}
        <section className="mt-5">
          <button
            type="button"
            className="btn btn-ghost h-9 text-[13.5px]"
            aria-expanded={showExcluded}
            onClick={() => setShowExcluded((value) => !value)}
          >
            제외된 {result.excluded.length}개 상품과 사유 {showExcluded ? "접기" : "보기"}
          </button>

          {showExcluded ? (
            <ul className="mt-2 grid gap-2">
              {result.excluded.map((item) => (
                <li key={item.fund.id} className="card border border-[var(--border)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[13.5px] font-bold text-[var(--text-muted)]">{item.fund.name}</p>
                    <VerdictBadge verdict={item.verdict} />
                  </div>
                  <ul className="mt-1.5 space-y-1 text-[12.5px] leading-relaxed text-[var(--text-subtle)]">
                    {item.reasons.map((reason) => (
                      <li key={reason}>· {reason}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <p className="mt-6 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface-subtle)] p-4 text-[12px] leading-relaxed text-[var(--text-muted)]">
          이 진단은 공고의 신청대상·융자제한을 규칙으로 옮긴 참고 결과입니다. 실제 지원 여부·한도·금리는 소진공 심사(직접대출)와
          보증기관·은행 심사(대리대출)에서 정해집니다. 확인 필요로 표시된 항목은 공고문의 세부 요건을 꼭 확인하세요.
        </p>
      </div>
    </div>
  );
}
