/**
 * 계산기·금리표 기준값의 DB 판 — Supabase `biz_calc_rules` 를 읽어 기본값 위에 덮어쓴다.
 *
 * 원칙
 *  - **코드가 기본값**(lib/calc-rules.ts ← web/data/calc-rules.json), DB 는 덮어쓰기만 한다.
 *    표가 없거나(004 전)·DB 미연결·일시 장애에서는 기본값 그대로 계산기·금리표가 뜬다.
 *  - 캐시: 화면은 `revalidate = 300`(5분), DB 값은 publicDb 의 Data Cache(PUBLIC_REVALIDATE 30분) 동안 남는다.
 *  - 잘못된 값이 들어와도 계산이 깨지지 않는다 — 병합은 모양(mergeCalcRule)이 맞는 칸만 반영한다.
 *
 * 이 파일은 서버에서만 쓴다(service_role 키). 클라이언트 컴포넌트는 값을 prop 으로 받는다.
 */
import { DEFAULT_CALC_RULES, mergeCalcRules, type CalcRuleSlug, type CalcRules } from "./calc-rules";
import { isDbConfigured, publicDb } from "./supabase";

export async function loadCalcRules(): Promise<CalcRules> {
  if (!isDbConfigured()) return mergeCalcRules();
  try {
    const { data, error } = await publicDb().from("biz_calc_rules").select("slug,payload");
    if (error || !Array.isArray(data)) return mergeCalcRules();
    const overrides: Record<string, unknown> = {};
    for (const row of data as { slug?: string; payload?: unknown }[]) {
      if (!row.slug || !(row.slug in DEFAULT_CALC_RULES)) continue;
      if (row.payload && typeof row.payload === "object") overrides[row.slug] = row.payload;
    }
    return mergeCalcRules(overrides);
  } catch {
    // 표가 없거나 DB 가 잠깐 끊겨도 화면은 기본값으로 뜬다
    return mergeCalcRules();
  }
}

/** 규칙 하나 — 계산기 페이지 서버 컴포넌트가 읽어 클라이언트에 넘긴다 */
export async function loadCalcRule<S extends CalcRuleSlug>(slug: S): Promise<CalcRules[S]> {
  const all = await loadCalcRules();
  return all[slug];
}
