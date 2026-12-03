"use client";

/**
 * 계산기·자가진단의 **URL 파라미터(`?type=retail&principal=…`)로 정해지는 초기값만** 브라우저가 읽는다.
 *
 * 왜: 이 화면들이 `searchParams` 를 서버에서 읽으면 요청마다 SSR 이 되어 Workers 무료 플랜 CPU 10ms 를
 * 넘겼다(503 error code 1102, docs/isr-cache.md). 이제 서버는 기본값으로 그려 두고, 브라우저가 주소를
 * 읽어 입력칸을 채운다 — 홈의 `?q=` 와 같은 방식(app/useUrlParams.ts: `useSearchParams` 는 정적 HTML 에서
 * 그 트리를 클라이언트에서만 그려 화면이 서버 HTML 에서 사라진다).
 *
 * 검사 규칙은 그대로다 — 모르는 값·범위 밖 값은 버리고 화면 기본값을 쓴다(lib/prefill.ts).
 * 화면의 입력 상태는 처음 값으로 한 번 정해지므로, 주소 조건이 바뀌면 `key` 로 다시 마운트해 채운다
 * (사용자가 입력칸을 고쳐도 주소는 바뀌지 않아 입력이 지워지지 않는다).
 */
import { useMemo } from "react";
import { useUrlParams } from "@/app/useUrlParams";
import {
  fundFilterPrefill,
  refinancePrefill,
  repayPrefill,
  selfCheckPrefill,
  type SearchParamsLike,
} from "@/lib/prefill";
import SelfCheck from "@/components/SelfCheck";
import FundExplorer from "@/components/FundExplorer";
import RepayCalculator, { type RatePreset } from "@/components/RepayCalculator";
import RefinanceCalculator from "@/components/RefinanceCalculator";
import type { RefinanceRules, RepayRules, SelfCheckRules } from "@/lib/calc-rules";
import type { FundProduct } from "@/lib/funds";

/** 주소 문자열 → 파서가 보는 모양 (여러 번 온 키는 첫 값만) */
export function queryRecord(params: URLSearchParams): SearchParamsLike {
  const out: SearchParamsLike = {};
  for (const [key, value] of params.entries()) {
    if (key in out) continue;
    out[key] = value;
  }
  return out;
}

/** 주소를 읽어 (조건, 조건 문자열) 을 준다 — 조건이 바뀌면 화면을 다시 마운트하는 데 key 로 쓴다 */
export function useQueryPrefill<T>(parse: (params: SearchParamsLike) => T): { key: string; initial: T } {
  const [params] = useUrlParams();
  const qs = params.toString();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- qs 가 같으면 주소도 같다
  const initial = useMemo(() => parse(queryRecord(params)), [qs]);
  return { key: qs, initial };
}

export function SelfCheckWithQuery({
  rules,
  products,
}: {
  rules: SelfCheckRules;
  products: FundProduct[];
}) {
  const { key, initial } = useQueryPrefill(selfCheckPrefill);
  return <SelfCheck key={key} rules={rules} products={products} initial={initial} />;
}

export function FundExplorerWithQuery({
  products,
  maxPreferentialRate,
}: {
  products: FundProduct[];
  maxPreferentialRate?: number;
}) {
  const { key, initial } = useQueryPrefill(fundFilterPrefill);
  return <FundExplorer key={key} products={products} maxPreferentialRate={maxPreferentialRate} initial={initial} />;
}

export function RepayCalculatorWithQuery({
  rules,
  presets,
}: {
  rules: RepayRules;
  presets: RatePreset[];
}) {
  const { key, initial } = useQueryPrefill(repayPrefill);
  return <RepayCalculator key={key} rules={rules} presets={presets} initial={initial} />;
}

export function RefinanceCalculatorWithQuery({ rules }: { rules: RefinanceRules }) {
  const { key, initial } = useQueryPrefill(refinancePrefill);
  return <RefinanceCalculator key={key} rules={rules} initial={initial} />;
}
