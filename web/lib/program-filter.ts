/**
 * 공고 목록의 **거르기·표시 규칙** — DB·Next 를 모르는 순수 함수만 둔다.
 *
 * 서버(lib/programs.ts)와 브라우저(components/ProgramsBrowser.tsx)가 같은 규칙을 쓴다.
 * 목록 화면이 `searchParams` 를 서버에서 읽으면 요청마다 SSR 이 되어 Workers 무료 플랜 CPU 10ms 를 넘겼기
 * 때문에, 거르는 일은 브라우저가 하게 옮겼다(docs/isr-cache.md). 규칙이 두 벌이 되지 않도록 여기 한 곳에 둔다.
 *
 * 그래서 이 파일은 `Program` 전체가 아니라 **목록 카드에 필요한 필드만** 받는다 — 브라우저로 보내는 JSON 을
 * 카드에 쓰는 값으로 줄이기 위해서다.
 */

/** 목록 카드가 쓰는 최소 필드 — 카드의 배지·기간·검색어 판정에 필요한 값만 */
export interface FilterableProgram {
  category: string;
  region: string;
  apply_start: string | null;
  apply_end: string | null;
  name: string;
  summary: string;
  provider: string;
  agency: string;
  hashtags: string[];
}

/** 오늘 날짜(한국) — 빌드 시점이 아니라 그리는 시점 기준으로 D-day 를 다시 계산하려고 문자열로 둔다 */
export function todayKst(): string {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

export function daysLeft(end: string | null, today = todayKst()): number | null {
  if (!end) return null;
  const diff = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  return Number.isFinite(diff) ? diff : null;
}

export function statusOf(
  program: Pick<FilterableProgram, "apply_start" | "apply_end">,
  today = todayKst(),
): "open" | "soon" | "closed" | "unknown" {
  const left = daysLeft(program.apply_end, today);
  if (left === null) {
    if (!program.apply_start) return "unknown";
    return "open";
  }
  if (left < 0) return "closed";
  return left <= 7 ? "soon" : "open";
}

export const STATUS_LABEL: Record<string, string> = {
  open: "접수중",
  soon: "마감임박",
  closed: "마감",
  unknown: "기간 확인",
};

/** 목록 필터 조건 */
export interface ProgramFilter {
  category?: string;
  region?: string;
  status?: string;
  q?: string;
}

/** 목록 필터 — 분야·지역·검색어·상태
 *
 * 마감된 공고(statusOf === "closed")는 상태를 고르지 않은 기본 목록에 내보내지 않는다 —
 * 파이프라인이 마감 공고를 자동으로 내려도 DB 의 status 가 늦게 따라오므로 날짜로 판단한다.
 * 상세·서식 페이지는 참고용으로 남기고, 상태=마감을 고르면 목록에서도 볼 수 있다.
 */
export function filterPrograms<T extends FilterableProgram>(
  rows: T[],
  filter: ProgramFilter,
  today = todayKst(),
): T[] {
  const q = (filter.q || "").trim().toLowerCase();
  return rows.filter((p) => {
    if (filter.category && p.category !== filter.category) return false;
    if (filter.region) {
      if (filter.region === "전국") {
        if (p.region !== "전국") return false;
      } else if (!p.region.includes(filter.region)) return false;
    }
    if (filter.status) {
      if (statusOf(p, today) !== filter.status) return false;
    } else if (statusOf(p, today) === "closed") {
      return false;
    }
    if (q) {
      const haystack = `${p.name} ${p.summary} ${p.provider} ${p.agency} ${p.hashtags.join(" ")} ${p.region}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

/** 목록에 쓰는 분야·지역 목록 — 실제 데이터에 있는 값만 */
export function facets(rows: Pick<FilterableProgram, "category" | "region">[]): { categories: string[]; regions: string[] } {
  const categories = [...new Set(rows.map((p) => p.category).filter(Boolean))].sort();
  const regions = [...new Set(rows.map((p) => p.region).filter(Boolean))].sort((a, b) => (a === "전국" ? -1 : b === "전국" ? 1 : a.localeCompare(b, "ko")));
  return { categories, regions };
}

/** 기간 표시 — '2026-11-01 ~ 2026-11-30' */
export function periodText(p: Pick<FilterableProgram, "apply_start" | "apply_end">): string {
  if (!p.apply_start && !p.apply_end) return "기간 확인(예산 소진 시 마감 등)";
  return `${p.apply_start ?? "?"} ~ ${p.apply_end ?? "?"}`;
}
