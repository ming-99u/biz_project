/**
 * 운영자 화면 숫자 — 공고 목록을 세는 순수 함수.
 *
 * lib/admin-overview.ts 가 DB(`biz_*`)에서 읽은 줄을 여기로 넘겨 숫자로 만든다.
 * 이 파일은 DB·Next 없이 돌아간다 — tests/admin-overview.test.cjs 가 그대로 불러 검사한다.
 *
 * 상태(접수중·마감)는 DB `status` 칸이 아니라 **날짜로 다시 계산**한다. 파이프라인이 마감 공고를
 * 내려도 status 칸이 늦게 따라오기 때문에 화면과 같은 규칙(lib/programs.ts statusOf)을 쓴다.
 * 다만 마감일이 없는 공고(`always`·`firstcome`)는 날짜로 가릴 수 없어 저장된 status 를 넘겨야 한다 —
 * 2026-12-12 이 값을 넘기지 않아 /admin 선착순이 늘 0 이었다.
 */
import { statusOf, todayKst, type Program } from "./programs";
import { isOffTopic } from "./program-filter";
import { cleanNoticeText } from "./text";

/** 공고 한 줄 — 무거운 칸(attachment_text·guide·extra)은 빼고 운영자 화면에 필요한 것만 */
export interface AdminProgramRow {
  id: string;
  name: string | null;
  /** 이름과 함께 '상시 모집' 판정에 쓰는 사업개요 — 없으면 null */
  summary?: string | null;
  category: string | null;
  apply_start: string | null;
  apply_end: string | null;
  /**
   * DB status 칸 — 날짜가 없을 때(`always`·`firstcome`)만 판정에 쓴다.
   * 2026-12-12: 이 값을 넘기지 않아 저장된 `firstcome` 분기를 탈 수 없었고, /admin 선착순이 늘 0 이었다.
   */
  status?: string | null;
  /** 소상공인 무관 판정에 쓰는 해시태그 — 목록(lib/program-list.ts)과 같은 기준으로 거르려고 넘긴다(2026-12-19) */
  hashtags?: string[] | null;
  views: number | null;
  attachments: { name?: string; url?: string }[] | null;
  attachment_summary: string | null;
  limit_text: string | null;
  refined_at: string | null;
  updated_at: string | null;
}

export interface ProgramStats {
  total: number;
  /** 소상공인과 무관해 목록에서 빠지는 공고 — total 에는 들어가지 않는다(/admin 이 "공개 N / 범위 외 M"으로 보여 준다) */
  offTopic: number;
  open: number;
  /** 시작일이 아직 오지 않은 공고 — 접수 중과 구분해 센다(2026-12-17) */
  upcoming: number;
  soon: number;
  closed: number;
  /** 이름·본문에 '상시 모집'처럼 적힌 공고 — 날짜 없이 늘 접수 중 */
  always: number;
  /** 선착순·예산 소진 시까지 — 날짜는 없지만 지금 접수 중(2026-12-11) */
  firstcome: number;
  unknown: number;
  /** 첨부 파일이 1개 이상 달린 공고 */
  withAttachment: number;
  /** 해설(2차 가공)이 반영된 공고 — refined_at 또는 attachment_summary 가 있는 것 */
  withGuide: number;
  /** 지원 한도 문구(limit_text)가 있는 공고 */
  withLimit: number;
  /** 분야별 공고 수 — 빈 분야는 "(미분류)". 많은 분야부터 */
  byCategory: Record<string, number>;
}

export const UNCATEGORIZED = "(미분류)";

/** 오늘 날짜(한국) — 테스트가 날짜를 고정할 수 있게 인자로 받는다 */
export function summarizePrograms(rows: AdminProgramRow[], today = todayKst()): ProgramStats {
  const stats: ProgramStats = {
    total: 0,
    offTopic: 0,
    open: 0,
    upcoming: 0,
    soon: 0,
    closed: 0,
    always: 0,
    firstcome: 0,
    unknown: 0,
    withAttachment: 0,
    withGuide: 0,
    withLimit: 0,
    byCategory: {},
  };
  for (const row of rows) {
    // 2026-12-19: 목록(/programs)은 소상공인 무관 공고(농림·어업·데이터센터…)를 빼는데 /admin 은 전부 세어,
    // 366 vs 목록 322 처럼 숫자가 어긋났다. 같은 기준(isOffTopic)으로 거르고, 빠진 수는 따로 센다.
    if (isOffTopic({ name: row.name ?? "", hashtags: row.hashtags ?? [] })) {
      stats.offTopic += 1;
      continue;
    }
    stats.total += 1;
    const state = statusOf(
      {
        apply_start: row.apply_start,
        apply_end: row.apply_end,
        name: row.name ?? "",
        // 2026-12-20: 목록(lib/program-list.ts cardOf)과 같은 다듬은 summary 로 판정한다 —
        // 원문 요약의 '소진 시까지'·'상시 모집'을 읽어야 선착순·기간확인이 목록과 같아진다.
        summary: cleanNoticeText(row.summary ?? ""),
        status: row.status ?? null,
      } as unknown as Program,
      today,
    );
    stats[state] += 1;
    if (Array.isArray(row.attachments) && row.attachments.length > 0) stats.withAttachment += 1;
    if (row.refined_at || row.attachment_summary) stats.withGuide += 1;
    if (row.limit_text) stats.withLimit += 1;
    const category = (row.category || "").trim() || UNCATEGORIZED;
    stats.byCategory[category] = (stats.byCategory[category] ?? 0) + 1;
  }
  stats.byCategory = Object.fromEntries(
    Object.entries(stats.byCategory).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko")),
  );
  return stats;
}

/** 분야별 목록에서 "(미분류)" 는 목록 링크를 만들 수 없다 — 화면이 그 판단에 쓴다 */
export function categoryHref(category: string): string {
  return category === UNCATEGORIZED ? "/programs" : `/programs?category=${encodeURIComponent(category)}`;
}
