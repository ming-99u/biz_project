/**
 * 지원사업 공고 읽기.
 *
 * 1순위: Supabase `biz_programs` (환경변수 NEXT_PUBLIC_SUPABASE_URL·ANON_KEY 가 있을 때)
 * 2순위: 저장소에 함께 커밋한 `data/programs.json` (수집 파이프라인이 만든 실제 공고 스냅샷)
 *
 * 어느 쪽이든 화면이 받는 모양은 같다 — 파이프라인 models.NormalizedProgram.to_dict() 와 필드 이름을 맞춘다.
 */
import seed from "@/data/programs.json";

export interface Program {
  id: string;
  source: string;
  source_id: string;
  name: string;
  url: string;
  category: string;
  subcategory: string;
  region: string;
  provider: string;
  agency: string;
  contact: string;
  target: string;
  summary: string;
  apply_method: string;
  apply_start: string | null;
  apply_end: string | null;
  status: string;
  views: number;
  hashtags: string[];
  attachments: { name: string; url: string }[];
  updated_at: string | null;
  content_hash?: string;
}

const SEED: Program[] = seed as Program[];

const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

/** Supabase 가 설정돼 있으면 DB 를, 아니면 커밋된 스냅샷을 읽는다 */
async function loadFromDb(): Promise<Program[] | null> {
  if (!SUPABASE_URL || !SUPABASE_KEY) return null;
  try {
    const query = new URLSearchParams({
      select: "*",
      deleted_at: "is.null",
      order: "views.desc",
      limit: "300",
    });
    const response = await fetch(`${SUPABASE_URL}/rest/v1/biz_programs?${query}`, {
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
      next: { revalidate: 600 },
    });
    if (!response.ok) return null;
    const rows = (await response.json()) as Program[];
    return Array.isArray(rows) && rows.length > 0 ? rows : null;
  } catch {
    return null;
  }
}

/** 오늘 날짜(한국) — 빌드 시점이 아니라 요청 시점 기준으로 D-day 를 다시 계산하려고 문자열로 둔다 */
export function todayKst(): string {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

export function daysLeft(end: string | null, today = todayKst()): number | null {
  if (!end) return null;
  const diff = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  return Number.isFinite(diff) ? diff : null;
}

export function statusOf(program: Program, today = todayKst()): "open" | "soon" | "closed" | "unknown" {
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

export async function getPrograms(): Promise<Program[]> {
  const fromDb = await loadFromDb();
  const rows = fromDb ?? SEED;
  return [...rows].sort((a, b) => b.views - a.views);
}

export async function getProgram(id: string): Promise<Program | undefined> {
  const rows = await getPrograms();
  return rows.find((p) => p.id === id || p.source_id === id);
}

/** 목록 필터 — 분야·지역·검색어·상태 */
export interface ProgramFilter {
  category?: string;
  region?: string;
  status?: string;
  q?: string;
}

export function filterPrograms(rows: Program[], filter: ProgramFilter, today = todayKst()): Program[] {
  const q = (filter.q || "").trim().toLowerCase();
  return rows.filter((p) => {
    if (filter.category && p.category !== filter.category) return false;
    if (filter.region) {
      if (filter.region === "전국") {
        if (p.region !== "전국") return false;
      } else if (!p.region.includes(filter.region)) return false;
    }
    if (filter.status && statusOf(p, today) !== filter.status) return false;
    if (q) {
      const haystack = `${p.name} ${p.summary} ${p.provider} ${p.agency} ${p.hashtags.join(" ")} ${p.region}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

/** 목록에 쓰는 분야·지역 목록 — 실제 데이터에 있는 값만 */
export function facets(rows: Program[]): { categories: string[]; regions: string[] } {
  const categories = [...new Set(rows.map((p) => p.category).filter(Boolean))].sort();
  const regions = [...new Set(rows.map((p) => p.region).filter(Boolean))].sort((a, b) => (a === "전국" ? -1 : b === "전국" ? 1 : a.localeCompare(b, "ko")));
  return { categories, regions };
}

/** 기간 표시 — '2026-11-01 ~ 2026-11-30' */
export function periodText(p: Pick<Program, "apply_start" | "apply_end">): string {
  if (!p.apply_start && !p.apply_end) return "기간 확인(예산 소진 시 마감 등)";
  return `${p.apply_start ?? "?"} ~ ${p.apply_end ?? "?"}`;
}
