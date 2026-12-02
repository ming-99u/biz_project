/**
 * 지금 신청할 수 있는 관련 공고 고르기 — 계산기 결과 아래·서식 다운로드 페이지에서 쓴다.
 *
 * 목적은 두 가지다.
 *  - 계산기·서식만 보고 나가는 사람에게 "이 조건으로 지금 신청할 수 있는 공고"를 이어 준다
 *    (애드센스 노출이 1페이지에서 끝나지 않게)
 *  - 공고 상세·서식 페이지에서 자금 상품(계산기)으로 되돌아오는 길을 만든다
 *
 * 규칙
 *  - 마감된 공고는 넣지 않는다(`statusOf` 가 open·soon 인 것만). 기간 미상(unknown)도 뺀다 —
 *    "지금 신청 가능"이라고 말할 수 없는 공고를 그 자리에 두지 않는다.
 *  - 같은 분야를 먼저, 그다음 제목·요약·해시태그에 조건 낱말이 걸리는 공고.
 *  - 순수 함수만 둔다(테스트에서 스냅샷으로 바로 부른다).
 */
import { Program, statusOf, todayKst } from "./programs";

export interface RelatedQuery {
  /** 같은 분야를 우선한다 (예: 금융) */
  category?: string;
  /** 제목·요약·해시태그에서 찾을 낱말 (예: 대환, 청년, 경영안정) */
  keywords?: string[];
  /** 이 공고는 빼고 고른다(지금 보고 있는 글) */
  excludeId?: string;
  limit?: number;
  today?: string;
}

const KEYWORD_WEIGHT = 3;
const CATEGORY_WEIGHT = 2;

/** 관련 공고 고르기 — 점수 높은 순, 같으면 마감 임박·조회수 순 */
export function pickRelated(programs: Program[], query: RelatedQuery = {}): Program[] {
  const today = query.today ?? todayKst();
  const keywords = (query.keywords ?? []).map((word) => word.trim().toLowerCase()).filter(Boolean);
  const limit = Math.max(1, Math.min(query.limit ?? 4, 8));

  const scored = programs
    .filter((program) => program.id !== query.excludeId)
    .filter((program) => {
      const status = statusOf(program, today);
      return status === "open" || status === "soon";
    })
    .map((program) => {
      const haystack = `${program.name} ${program.summary ?? ""} ${program.target ?? ""} ${(program.hashtags ?? []).join(" ")}`.toLowerCase();
      let score = 0;
      for (const word of keywords) {
        if (haystack.includes(word)) score += KEYWORD_WEIGHT;
      }
      if (query.category && program.category === query.category) score += CATEGORY_WEIGHT;
      if (statusOf(program, today) === "soon") score += 1;
      return { program, score };
    });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const endA = a.program.apply_end ?? "9999-12-31";
    const endB = b.program.apply_end ?? "9999-12-31";
    if (endA !== endB) return endA.localeCompare(endB);
    return (b.program.views ?? 0) - (a.program.views ?? 0);
  });

  const picked = scored.slice(0, limit).map((item) => item.program);
  // 분야·낱말이 하나도 안 걸리면(점수 0) 그래도 모집 중인 공고를 채운다 — 빈 자리보다 낫다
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
