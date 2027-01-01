/**
 * 목록 카드 한 장이 쓰는 값 — 서버(lib/program-list.ts)와 브라우저(components/ProgramsBrowser.tsx)가
 * **같은 모양**을 쓴다.
 *
 * 왜 따로 두나 (2026-12-16 CPU 대응)
 *  `/programs` 가 카드 202장을 한 HTML 에 담아 569KB 를 내보내고, 그 대부분이 브라우저로 넘기는
 *  카드 JSON(실측 306KB)이었다. 그래서 서버는 **첫 20장만** 카드로 넘기고, 나머지는 브라우저가
 *  `/api/programs` 에서 받아 이 모양으로 바꿔 그린다(docs/isr-cache.md).
 *
 * 이 파일은 import 가 없다 — 브라우저 번들에도, node 테스트에도 그대로 들어간다.
 */
import type { FilterableProgram } from "./program-filter";

/** 목록 카드가 그리는 값 — 카드에 쓰는 것만 넘긴다(상세용 첨부 본문·해설 전문은 싣지 않는다) */
export interface ProgramCardItem extends FilterableProgram {
  id: string;
  views: number;
  /** 한도 문구(해설에서 뽑은 값 포함) — 없으면 빈 문자열 */
  limit_text: string;
  /** 카드 소개문 — 원문 요약을 다듬은 값(lib/blurb.ts). 없으면 summary 로 대신한다 */
  blurb?: string;
  /** 공고문을 정리해 뒀는지(첨부에서 뽑은 서류·조건) — 한도 문구가 없을 때 대신 보여 준다 */
  hasDocuments: boolean;
  /** 금액도 기간도 문서도 못 뽑은 공고 — '확인 필요' 배지 (2026-12-10) */
  needsCheck?: boolean;
  /** 금액이 없는 지정·포상 공고 — '지정·포상(금액 없음)' 배지 (2026-12-20) */
  awardOnly?: boolean;
  /** 수정·재공고가 따로 공개돼 있는 원 공고 — '수정 공고 있음' 배지 (2026-12-26) */
  superseded?: boolean;
}

/**
 * `/api/programs` 목록 응답 한 건 — 카드로 바꿀 수 있는 값까지 함께 싣는다.
 *
 * 2026-12-16: 화면이 나머지 카드를 이 응답으로 그리게 되면서 `summary`·`blurb`·`views`·
 * `updated_at`·`hashtags`·`hasDocuments`·`needsCheck` 를 더했다(전에는 기계용 필드만 있었다).
 * 기존 필드는 그대로라 이 API 를 쓰던 스크립트는 고칠 것이 없다.
 */
export interface ApiProgramItem {
  id: string;
  name: string;
  category: string | null;
  subcategory: string | null;
  region: string | null;
  provider: string | null;
  agency: string | null;
  target: string | null;
  /** 한도 문구 — 금액이면 `1,000만원`, 비율·조건이면 그 문구 그대로. 한도 칸이 비었으면 null */
  limitText: string | null;
  /** `limitText` 의 생김새 — 금액/비율/기타 문구 (2026-12-17: 비율형 공고는 금액으로 읽히지 않아 null 이었다) */
  limitKind?: "amount" | "rate" | "text" | null;
  /** 한도 칸의 원문 그대로 — 금액이 아닌 조건 문구도 카드가 그대로 보여 준다 */
  limitRaw?: string | null;
  rateText: string | null;
  rateKind: "loan_rate" | "support_rate" | null;
  applyStart: string | null;
  applyEnd: string | null;
  status: string;
  checkedOn: string | null;
  detailUrl: string;
  sourceUrl: string | null;
  attachments: number;
  summary?: string;
  blurb?: string;
  views?: number;
  updatedAt?: string | null;
  hashtags?: string[];
  hasDocuments?: boolean;
  needsCheck?: boolean;
  awardOnly?: boolean;
  /** 공고문에서 뽑은 마감 시각 HH:MM — 카드 기간 문구에 붙는다 (2026-12-21) */
  deadlineTime?: string | null;
  /** 공고문에서 뽑은 기간 한 줄(guide.apply_note) — 자금별 일정·사업별 상이 안내 (2027-01-01) */
  applyNote?: string | null;
  /** 수정·재공고가 따로 공개돼 있음 (2026-12-26) */
  superseded?: boolean;
}

/** 응답 한 건을 카드 값으로 — 값이 빠진 옛 응답(또는 다른 사이트 API)도 화면이 깨지지 않게 채운다 */
export function cardFromApiItem(row: ApiProgramItem): ProgramCardItem {
  return {
    id: row.id,
    name: row.name ?? "",
    category: row.category ?? "",
    region: row.region ?? "",
    provider: row.provider ?? "",
    agency: row.agency ?? "",
    summary: row.summary ?? row.target ?? "",
    blurb: row.blurb || undefined,
    apply_start: row.applyStart ?? null,
    apply_end: row.applyEnd ?? null,
    status: row.status ?? null,
    updated_at: row.updatedAt ?? null,
    views: row.views ?? 0,
    hashtags: Array.isArray(row.hashtags) ? row.hashtags : [],
    limit_text: row.limitRaw ?? row.limitText ?? "",
    hasDocuments: Boolean(row.hasDocuments),
    ...(row.needsCheck ? { needsCheck: true } : {}),
    ...(row.awardOnly ? { awardOnly: true } : {}),
    ...(row.superseded ? { superseded: true } : {}),
    ...(row.deadlineTime ? { deadline_time: row.deadlineTime } : {}),
    ...(row.applyNote ? { apply_note: row.applyNote } : {}),
  };
}
