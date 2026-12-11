/**
 * 유사 공고 추천 — **4개 사이트가 같은 점수제**를 쓴다(2026-12-03 통일).
 *
 * 목적은 두 가지다.
 *  - 계산기·서식·상세만 보고 나가는 사람에게 "이 조건으로 지금 신청할 수 있는 공고"를 이어 준다
 *    (애드센스 노출이 1페이지에서 끝나지 않게)
 *  - 공고 상세·서식 페이지에서 자금 상품(계산기)으로 되돌아오는 길을 만든다
 *
 * 규칙 (biz_project · home_project 공통)
 *  - 후보: 지금 신청 가능한 공고만(`open`·`soon`·상시=`always`/`unknown`). 마감·마감 지난 공고는 제외.
 *  - 점수
 *      1) 같은 지역(시·도) 일치 +3 · 후보가 전국 공통 사업이면 +1
 *      2) 같은 분야(카테고리) 일치 +2
 *      3) 제목·요약·대상·해시태그에서 핵심 낱말이 겹칠 때마다 +2
 *      4) 마감 임박(7일 안, `soon`) +1
 *  - 동점: 마감 임박순 → 인기순(조회수) → 최신순
 *  - 3건에 못 미치면 지금 신청 가능한 공고를 마감임박·인기 순으로 채워 빈칸을 만들지 않는다.
 *
 * 순수 함수만 둔다(테스트에서 스냅샷으로 바로 부른다).
 */
import { Program, isExpired, statusOf, todayKst } from "./programs";

export interface RelatedQuery {
  /** 같은 분야를 우선한다 (예: 금융) */
  category?: string;
  /** 지금 보고 있는 공고의 지역 (예: 서울·경기·전국) — 같은 지역이면 가점 */
  region?: string;
  /** 제목·요약·대상·해시태그에서 찾을 낱말 (예: 대환, 청년, 경영안정) */
  keywords?: string[];
  /** 이 공고는 빼고 고른다(지금 보고 있는 글) */
  excludeId?: string;
  /** 몇 건 — 기본 3건 */
  limit?: number;
  today?: string;
}

/** 점수 가중치 — 사이트 공통 */
export const RELATED_WEIGHTS = {
  /** 같은 시·도 */
  region: 3,
  /** 후보가 전국 공통 사업 */
  nationwide: 1,
  /** 같은 분야 */
  category: 2,
  /** 겹치는 핵심 낱말 하나당 */
  keyword: 2,
  /** 마감 임박(7일 안) */
  soon: 1,
} as const;

/** 지역 이름 비교용 — "광주·전남" 처럼 묶인 표기는 한쪽만 같아도 같은 지역으로 본다 */
function regionParts(value: string | null | undefined): string[] {
  return String(value ?? "")
    .replace(/^\[|\]$/g, "")
    .split(/[·,/]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function sameRegion(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = regionParts(a);
  const right = regionParts(b);
  if (!left.length || !right.length) return false;
  if (left.includes("전국") || right.includes("전국")) return false; // 전국은 따로 가점한다
  return left.some((part) => right.includes(part));
}

function isNationwide(region: string | null | undefined): boolean {
  return regionParts(region).includes("전국");
}

/** 지금 신청 가능한 후보인가 — 마감됐거나 마감일이 지났으면 후보가 아니다 */
export function isOpenCandidate(program: Program, today = todayKst()): boolean {
  if (isExpired(program, today)) return false;
  const status = statusOf(program, today);
  return status === "open" || status === "soon" || status === "always" || status === "firstcome" || status === "unknown";
}

/** 동점 정렬 — 마감 임박(날짜 있는 것 먼저, 가까운 순) → 인기(조회수) → 최신 */
function compareCandidates<T extends Program>() {
  return (a: T, b: T): number => {
    const endA = a.apply_end ?? "9999-12-31";
    const endB = b.apply_end ?? "9999-12-31";
    if (endA !== endB) return endA.localeCompare(endB);
    const views = (b.views ?? 0) - (a.views ?? 0);
    if (views !== 0) return views;
    const latestA = (a.updated_at ?? "").slice(0, 10);
    const latestB = (b.updated_at ?? "").slice(0, 10);
    if (latestA !== latestB) return latestB.localeCompare(latestA);
    return 0;
  };
}

/** 공고 하나의 점수 — 화면·테스트가 같은 숫자를 본다 */
export function scoreRelated(
  program: Program,
  query: RelatedQuery = {},
  today = query.today ?? todayKst(),
): number {
  const keywords = (query.keywords ?? []).map((word) => word.trim().toLowerCase()).filter(Boolean);
  const haystack = `${program.name} ${program.summary ?? ""} ${program.target ?? ""} ${(program.hashtags ?? []).join(" ")}`.toLowerCase();
  let score = 0;
  if (query.region) {
    if (sameRegion(program.region, query.region)) score += RELATED_WEIGHTS.region;
    else if (isNationwide(program.region)) score += RELATED_WEIGHTS.nationwide;
  }
  if (query.category && program.category === query.category) score += RELATED_WEIGHTS.category;
  for (const word of keywords) {
    if (haystack.includes(word)) score += RELATED_WEIGHTS.keyword;
  }
  if (statusOf(program, today) === "soon") score += RELATED_WEIGHTS.soon;
  return score;
}

/**
 * 유사 공고 고르기 — 점수 높은 순, 동점이면 마감 임박 → 인기 → 최신.
 * 점수가 0인 공고도 **모자란 자리를 채우는 데만** 쓴다(최소 3건 보장).
 */
export function pickRelated(programs: Program[], query: RelatedQuery = {}): Program[] {
  const today = query.today ?? todayKst();
  const limit = Math.max(1, Math.min(query.limit ?? 3, 8));
  const candidates = programs
    .filter((program) => program.id !== query.excludeId)
    .filter((program) => isOpenCandidate(program, today));

  const scored = candidates.map((program) => ({ program, score: scoreRelated(program, query, today) }));
  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : compareCandidates()(a.program, b.program)));

  const picked: Program[] = [];
  const seen = new Set<string>();

  // 1) 점수가 있는 공고부터
  for (const item of scored) {
    if (picked.length >= limit) break;
    if (item.score <= 0 || seen.has(item.program.id)) continue;
    seen.add(item.program.id);
    picked.push(item.program);
  }

  // 2) 모자라면 지금 신청 가능한 공고를 마감임박·인기 순으로 채운다 — 빈칸보다는 낫다
  if (picked.length < limit) {
    const fill = candidates.filter((program) => !seen.has(program.id)).sort(compareCandidates());
    for (const program of fill) {
      if (picked.length >= limit) break;
      seen.add(program.id);
      picked.push(program);
    }
  }

  return picked;
}

/** 화면에 쓸 한 줄 요약 — "대상 · 금액 · 마감" 중 있는 것만 */
export function relatedLine(program: Program): { target: string; limit: string; end: string } {
  const limit = program.limit_text || program.guide?.limit_text || "";
  return {
    target: (program.target || "").slice(0, 40),
    limit,
    end: program.apply_end ?? "",
  };
}
