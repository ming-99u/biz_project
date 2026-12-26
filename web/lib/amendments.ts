/**
 * 수정·재공고 연결 — 같은 사업명으로 원 공고와 수정 공고가 따로 공개된 경우 (2026-12-26).
 *
 * 2026-12-26 점검: `128085`(2027년 스마트공장 구축지원사업 모집 공고 — 회당 2억원·40~70%)와
 * `128526`(같은 사업 모집 **수정 공고** — 과제당 최대 12억원·50~70%)가 같은 기간에 둘 다 공개돼
 * 옛 숫자를 인용하는 글이 그대로 남았다. 128085 상세에는 수정 공고 안내가 0건이었다.
 *
 * 규칙
 *  · 이름에 수정 표시(`수정 공고`·`재공고`·`변경 공고`·`정정 공고`)가 있는 공고만 "수정 공고"로 본다.
 *    (`2027년 스마트공장… 모집 공고` ↔ `… 모집 수정 공고` 처럼 한쪽에만 표시가 있으면 짝이다)
 *  · 짝은 `baseNoticeName` 이 같아야 한다 — 수정 표시와 `공고` 낱말만 걷어 낸 사업명.
 *    지역 표시(`[경기]`·`[충남]`)와 괄호 주석은 남긴다 — 다른 지역의 같은 사업이 짝이 되면 안 된다.
 *  · DB 가 알려 준 연결(`guide.superseded_by`, 교정 SQL·파이프라인)이 있으면 그것을 먼저 믿는다.
 */
import type { Program } from "./programs";

export interface AmendmentRef {
  /** 수정 공고 id */
  id: string;
  /** 수정 공고 이름 */
  name: string;
}

/** 수정·정정·변경·재공고 표시 */
export const AMENDMENT_MARK = /(?:수정|정정|변경|재)\s*공고/;

/** 제목 비교용 사업명 — 수정 표시·`공고` 낱말만 걷어 낸다 (띄어쓰기 무시) */
export function baseNoticeName(name: string | null | undefined): string {
  return String(name ?? "")
    .replace(/\s+/g, "")
    .replace(/[([【<]\s*(?:수정|정정|변경|재)\s*(?:공고)?\s*[)\]】>]/g, "")
    .replace(/(?:수정|정정|변경|재)\s*공고/g, "")
    .replace(/공고/g, "");
}

/** 원 공고 id → 나중에 나온 수정 공고 */
export function amendmentMap(programs: Program[]): Map<string, AmendmentRef> {
  const byBase = new Map<string, Program[]>();
  for (const program of programs) {
    const base = baseNoticeName(program.name);
    if (!base || base.length < 8) continue;
    const list = byBase.get(base);
    if (list) list.push(program);
    else byBase.set(base, [program]);
  }
  const out = new Map<string, AmendmentRef>();
  for (const program of programs) {
    if (!AMENDMENT_MARK.test(program.name || "")) continue;
    const peers = (byBase.get(baseNoticeName(program.name)) ?? []).filter((p) => p.id !== program.id);
    if (!peers.length) continue;
    // 원 공고 — 수정 표시가 없는 쪽을 먼저, 없으면 더 오래된(updated_at) 쪽
    const old =
      peers.find((p) => !AMENDMENT_MARK.test(p.name || "")) ??
      [...peers].sort((a, b) => String(a.updated_at ?? "").localeCompare(String(b.updated_at ?? "")))[0];
    if (old && !out.has(old.id)) out.set(old.id, { id: program.id, name: program.name });
  }
  // DB·SQL 이 알려 준 연결이 있으면 그것을 우선한다
  for (const program of programs) {
    const marker = program.guide?.superseded_by;
    if (typeof marker === "string" && marker && marker !== program.id) {
      out.set(program.id, { id: marker, name: programs.find((p) => p.id === marker)?.name ?? "수정 공고" });
    }
  }
  return out;
}

/** 이 공고 하나에 연결된 수정 공고 — 없으면 null */
export function amendmentOf(program: Pick<Program, "id" | "guide">, pool: Program[]): AmendmentRef | null {
  const marker = program.guide?.superseded_by;
  if (typeof marker === "string" && marker && marker !== program.id) {
    return { id: marker, name: pool.find((p) => p.id === marker)?.name ?? "수정 공고" };
  }
  return amendmentMap(pool).get(program.id) ?? null;
}
