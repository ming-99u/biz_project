/**
 * 지원사업 공고 읽기.
 *
 * 1순위: Supabase `biz_programs` (환경변수 NEXT_PUBLIC_SUPABASE_URL·ANON_KEY 가 있을 때)
 * 2순위: 저장소에 함께 커밋한 `data/programs.json` (수집 파이프라인이 만든 실제 공고 스냅샷)
 *
 * 어느 쪽이든 화면이 받는 모양은 같다 — 파이프라인 models.NormalizedProgram.to_dict() 와 필드 이름을 맞춘다.
 */
import seed from "@/data/programs.json";
import { PUBLIC_REVALIDATE } from "./supabase";

export interface ProgramGuideSection {
  title: string;
  lines: string[];
}

/**
 * 웹에 공개된 신청 후기를 우리 말로 다시 쓴 것 — 규칙 7항(docs/refine-rules.md).
 * 후기 1건은 한 사람의 1인칭 경험이다. 화면에는 작성자를 "웹 후기" 로 적고 원문 링크는 싣지 않는다.
 */
export interface ProgramReview {
  /** 원문의 경험을 우리 말로 다시 쓴 글 (인용 아님, 700자까지) */
  summary: string;
  /** 그 후기에서 뽑은 제목 한 줄 — 후기 게시판 글의 제목과 같다 (2026-11-30 이전 후기에는 없다) */
  headline?: string;
  /** 원문 사이트 이름 (예: 네이버 블로그) — 화면에 내보내지 않는다 */
  site: string;
  /** 원문 주소 — 화면에 링크로 싣지 않는다 */
  url: string;
  /** 작성 연월 YYYY-MM */
  date: string;
}

/** 2차 가공 결과 — 공고문 첨부에서 뽑은 조건·서류·함정과 해설(pipeline/refine.py) */
export interface ProgramGuide {
  version?: number;
  generated_at?: string;
  headline?: string;
  attachment_summary?: string;
  limit_text?: string;
  rate_text?: string;
  targets?: string[];
  exclusions?: string[];
  documents?: string[];
  pitfalls?: string[];
  guide_text?: string;
  sections?: ProgramGuideSection[];
  evidence?: string[];
  missing?: string[];
  source?: string;
  attachment_chars?: number;
  attachment_files?: string[];
  attachment_hash?: string;
  /** 내려받을 서식 — 2차 가공(pipeline/refine.py)이 첨부에서 뽑아 둔다 (최대 8개) */
  forms?: ProgramForm[];
  /** 웹 후기 — 후기 1건이 게시판 글 1건이다 (아래 reviewsOf 로 거른 값만 화면에 쓴다) */
  reviews?: ProgramReview[];
  /** 후기를 마지막으로 찾아본 날 YYYY-MM-DD */
  reviews_checked?: string;
  /**
   * 2차 가공 검증 결과 (pipeline/quality.py). `ok: false` 면 공개하지 않는다.
   * 검증 기록이 없는 옛 글(공개 게이트 도입 전, 2026-12-01)은 그대로 공개한다.
   */
  quality?: GuideQuality;
}

/** 해설 검증 결과 — 왜 공개하지 않았는지 읽을 수 있게 사유를 함께 둔다 */
export interface GuideQuality {
  ok: boolean;
  problems?: string[];
  filled?: number;
  attachment_chars?: number;
  checked_at?: string;
}

/** 서식 파일 하나 — 이름과 공식(https) 주소 */
export interface ProgramForm {
  name: string;
  url: string;
}

/** 첨부 추출 정보 — 형식·방법·글자수·주의 */
export interface AttachmentMeta {
  name?: string;
  url?: string;
  kind?: string;
  method?: string;
  chars?: number;
  tables?: number;
  bytes?: number;
  warning?: string;
  warnings?: string[];
}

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
  /** 첨부에서 뽑은 본문(있으면 화면에 발췌로 보여 준다) */
  attachment_text?: string;
  attachment_meta?: AttachmentMeta[];
  attachment_hash?: string;
  /** 2차 가공 컬럼 — guide 안에도 같은 값이 들어 있다 */
  attachment_summary?: string;
  limit_text?: string;
  rate_text?: string;
  exclusions?: string[];
  documents?: string[];
  pitfalls?: string[];
  guide?: ProgramGuide | null;
}

const SEED: Program[] = seed as Program[];

const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

/** 목록·카드에 쓰는 컬럼 — 첨부 본문(attachment_text)은 무겁기 때문에 빼고, 상세에서만 가져온다. */
const LIST_COLUMNS = [
  "id", "source", "source_id", "name", "url", "category", "subcategory", "region", "provider", "agency",
  "contact", "target", "summary", "apply_method", "apply_start", "apply_end", "status", "views",
  "hashtags", "attachments", "updated_at", "attachment_summary", "limit_text", "rate_text",
  "exclusions", "documents", "pitfalls", "guide",
].join(",");

async function dbGet(query: URLSearchParams): Promise<Program[] | null> {
  if (!SUPABASE_URL || !SUPABASE_KEY) return null;
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/biz_programs?${query}`, {
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
      // 화면과 같은 기준 — 캐시는 다음 배포까지(docs/isr-cache.md). 짧은 TTL 이 섮이면 페이지 캐시가 그쪽으로 깎인다.
      next: { revalidate: PUBLIC_REVALIDATE },
    });
    if (!response.ok) return null;
    const rows = (await response.json()) as Program[];
    return Array.isArray(rows) ? rows : null;
  } catch {
    return null;
  }
}

/** Supabase 가 설정돼 있으면 DB 를, 아니면 커밋된 스냅샷을 읽는다 */
async function loadFromDb(): Promise<Program[] | null> {
  const rows = await dbGet(
    new URLSearchParams({ select: LIST_COLUMNS, deleted_at: "is.null", order: "views.desc", limit: "300" }),
  );
  return rows && rows.length > 0 ? rows : null;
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

/** 해설(guide)이 있으면 항목별 값을 guide 에서, 없으면 컬럼에서 읽는다 */
export function guideOf(program: Program): ProgramGuide | null {
  const guide = program.guide;
  const hasGuide = guide && (guide.headline || guide.limit_text || guide.documents?.length || guide.pitfalls?.length);
  const hasColumns = program.limit_text || program.documents?.length || program.pitfalls?.length || program.attachment_summary;
  if (hasGuide) return guide;
  if (!hasColumns) return null;
  return {
    limit_text: program.limit_text,
    rate_text: program.rate_text,
    attachment_summary: program.attachment_summary,
    exclusions: program.exclusions,
    documents: program.documents,
    pitfalls: program.pitfalls,
  };
}

/**
 * 해설의 웹 후기를 화면에 쓸 모양으로 거른다 — 규격(규칙 7항)을 벗어난 후기는 화면에 내보내지 않는다.
 *
 * 서버(API)가 이미 거른 값을 주지만, 스냅샷(programs.json)처럼 사람이 고친 값도 화면으로 들어오므로
 * 여기서 한 번 더 본다: summary ≤700, headline ≤50, https 주소, 연월, 같은 원문 중복 없음. 최대 3건.
 */
export function reviewsOf(guide: ProgramGuide | null | undefined): ProgramReview[] {
  if (!guide || !Array.isArray(guide.reviews)) return [];
  const out: ProgramReview[] = [];
  const seen = new Set<string>();
  for (const raw of guide.reviews) {
    if (!raw || typeof raw !== "object") continue;
    const summary = String(raw.summary ?? "").replace(/\s+/g, " ").trim();
    const headline = String(raw.headline ?? "").replace(/\s+/g, " ").trim();
    const site = String(raw.site ?? "").trim().slice(0, 30);
    const url = String(raw.url ?? "").trim();
    const date = String(raw.date ?? "").trim().slice(0, 7);
    if (!summary || summary.length > 700) continue;
    if (headline.length > 50) continue;
    if (!site || !url.startsWith("https://") || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(date)) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    out.push({ summary, ...(headline ? { headline } : {}), site, url, date });
    if (out.length >= 3) break;
  }
  return out;
}

/** 첨부에서 뽑은 발췌 — 문단 단위로 잘라 화면에 보여 준다 */
export function excerpt(program: Program, limit = 3): string[] {
  const text = (program.attachment_text || "").replace(/^\[[^\]]+\]\s*$/gm, "").trim();
  if (!text) return [];
  const lines = text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 12 && !/^[|\s\-–—]+$/.test(line));
  return lines.slice(0, limit);
}

export async function getProgram(id: string): Promise<Program | undefined> {
  // 상세는 첨부 본문까지 필요하다 — 한 건만 따로 가져와 목록 조회를 가볍게 유지한다
  if (SUPABASE_URL && SUPABASE_KEY) {
    const byId = await dbGet(new URLSearchParams({ select: "*", id: `eq.${id}`, limit: "1" }));
    if (byId?.length) return byId[0];
    const bySource = await dbGet(new URLSearchParams({ select: "*", source_id: `eq.${id}`, limit: "1" }));
    if (bySource?.length) return bySource[0];
  }
  return SEED.find((p) => p.id === id || p.source_id === id);
}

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
export function filterPrograms(rows: Program[], filter: ProgramFilter, today = todayKst()): Program[] {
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
