/**
 * 공고 통계 (분야별·지역별·상태별 건수) — `/api/stats` 가 쓴다 (2026-12-17).
 *
 * 왜
 *  네 사이트를 같은 규칙으로 점검하는데 biz 만 `/api/stats` 가 404 였다(2026-12-17 4개 사이트 통합 점검).
 *  에이전트·대시보드가 사이트마다 다른 방법으로 건수를 세야 했고, 다른 세 사이트 응답과 모양도 달랐다.
 *
 * 어떻게
 *  목록(`/programs`)·API(`/api/programs`)와 **같은 카드 목록**(lib/program-list.ts `CARD_ITEMS`)을 센다 —
 *  화면에 보이는 공고와 통계가 갈라지지 않게. DB 를 다시 읽지 않으므로 요청 CPU 는 1ms 아래다.
 *  `total` 은 **지금 신청 가능한 공고 수**(마감 제외)다 — 다른 세 사이트의 `/api/stats` `total` 과 같은 뜻이다.
 *
 * 모양은 복지모아·교원모아·공공임대모아와 같게 두고(`total`·`byCategory`·`byRegion`·`byRegionByCategory`),
 * biz 에만 있는 값(마감 건수·상태별 건수)은 뒤에 덧붙인다 — 기존 키를 읽던 쪽이 깨지지 않는다.
 */
import { CARD_ITEMS } from "./program-list";
import { isExpired, statusOf, todayKst } from "./program-filter";

export interface ProgramStats {
  total: number;
  byCategory: Record<string, number>;
  byRegion: Record<string, number>;
  byRegionByCategory: Record<string, Record<string, number>>;
  /** 마감된 공고 수 — 목록에서 '마감 n건 제외' 로 보이는 값과 같다 */
  closed: number;
  /** 상태별 건수 — `open`·`upcoming`·`soon`·`always`·`firstcome`·`unknown`(마감 제외) */
  byStatus: Record<string, number>;
  /** 오늘 날짜(KST) — 마감 판정의 기준일 */
  asOf: string;
}

export function programStats(today: string = todayKst()): ProgramStats {
  const byCategory: Record<string, number> = {};
  const byRegion: Record<string, number> = {};
  const byRegionByCategory: Record<string, Record<string, number>> = {};
  const byStatus: Record<string, number> = {};
  let total = 0;
  let closed = 0;

  for (const program of CARD_ITEMS) {
    if (isExpired(program, today)) {
      closed += 1;
      continue;
    }
    total += 1;
    const category = program.category || "";
    const region = program.region || "";
    if (category) {
      byCategory[category] = (byCategory[category] ?? 0) + 1;
      byRegionByCategory[category] = byRegionByCategory[category] ?? {};
      if (region) byRegionByCategory[category][region] = (byRegionByCategory[category][region] ?? 0) + 1;
    }
    if (region) byRegion[region] = (byRegion[region] ?? 0) + 1;
    const status = statusOf(program, today);
    byStatus[status] = (byStatus[status] ?? 0) + 1;
  }

  return { total, byCategory, byRegion, byRegionByCategory, closed, byStatus, asOf: today };
}
