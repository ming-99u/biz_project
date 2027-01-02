/**
 * 목록 화면·목록 API·llms.txt 가 함께 쓰는 **카드 목록** — 모듈이 처음 로드될 때 한 번만 만든다.
 *
 * 왜 (2026-12-16 통합 점검 → P0)
 *  `/programs` 가 500(그 뒤엔 간헐 503)으로 끊겼다. 캐시(R2)가 빈 요청은 Worker 가 그 자리에서
 *  다시 그리는데, 그 한 번이 Workers 무료 플랜 CPU 10ms 를 크게 넘겼기 때문이다. 넘긴 일은 셋이다.
 *   1) `getPrograms()` 가 매 요청 Supabase 를 읽고 337행을 다시 다듬었다 — 실측 **63ms**
 *      (lib/text.ts 의 반복 문구 접기·글꼴 깨짐 걷어내기가 행마다 돈다).
 *   2) 그 337행을 카드 202장으로 만들어 **306KB** 를 브라우저로 넘겼다(HTML 569KB 의 대부분).
 *   3) `worker.ts` 가 그 큰 HTML 을 캐시에 담느라 같은 일을 한 번 더 했다.
 *
 *  그래서 목록에 필요한 값은 **시작할 때 한 번** 만들어 두고(요청마다 다시 하지 않는다), 요청 때는
 *  잘라서 넘기기만 한다. 데이터는 저장소 스냅샷(`data/programs.json`)을 쓴다 — DB 와 같은 수집·
 *  가공 결과이고, AI 반영 직후 `ai-snapshot` 이 맞춘 뒤 배포하므로 배포 시점에는 DB 와 같다
 *  (docs/isr-cache.md).
 *
 *  요청 때 하는 일: 자르기 + 날짜로 마감 세기(수백 건 Date 비교, 1ms 이하).
 */
import seed from "@/data/programs.json";
import type { Program } from "./programs";
import type { ApiProgramItem, ProgramCardItem } from "./card-item";
import { DEFAULT_SORT, cleanApplyNote, facets, isExpired, isOffTopic, primeSearchText, sortPrograms, statusOf, todayKst } from "./program-filter";
import { listBlurb } from "./blurb";
import { cleanNoticeText } from "./text";
import { limitAmount } from "./limit-amount";
import { isDesignationOrAward, isLoanRate, isRateText } from "./fact-labels";
import { updatedOn, needsNoticeCheck, deadlineTimeOf } from "./programs";
import { amendmentMap } from "./amendments";
import { SITE_URL } from "./site";

/**
 * 카드 한 장에 필요한 값만 남긴다 — 해설 본문·첨부 본문·후기는 목록에 싣지 않는다.
 * 다듬기(글꼴 깨짐·반복 문구)는 **여기서 한 번** 한다(요청마다 하지 않는다).
 */
function cardOf(program: Program): ProgramCardItem {
  const guide = program.guide;
  const summary = cleanNoticeText(program.summary);
  const limitText = cleanNoticeText(guide?.limit_text || program.limit_text || "");
  // 2027-01-02: `17:00 마감 · 17:00 마감` 처럼 같은 조각이 두 번 붙은 기간 한 줄을 하나로 — 카드·API·llms 공통
  const applyNote = cleanApplyNote(guide?.apply_note);
  return {
    id: program.id,
    name: program.name,
    category: program.category,
    region: program.region,
    provider: program.provider,
    agency: program.agency,
    summary,
    blurb: listBlurb({
      name: program.name,
      summary,
      headline: guide?.headline,
      attachmentSummary: guide?.attachment_summary || program.attachment_summary,
    }),
    apply_start: program.apply_start,
    apply_end: program.apply_end,
    hashtags: program.hashtags ?? [],
    views: program.views ?? 0,
    // 마감 판정의 이중 방어 — 날짜뿐 아니라 DB 상태도 카드로 넘긴다
    status: program.status,
    updated_at: program.updated_at,
    // 공고문에서 뽑은 마감 시각(HH:MM) — 카드 기간 문구에 병기 (2026-12-21)
    ...(deadlineTimeOf(program) ? { deadline_time: deadlineTimeOf(program) } : {}),
    // 공고문에서 뽑은 기간 한 줄 — 자금별 접수일·사업별 상이 안내에 쓴다 (2027-01-01)
    ...(applyNote ? { apply_note: applyNote } : {}),
    limit_text: limitText,
    hasDocuments: Boolean(program.documents?.length || guide?.documents?.length),
    // 금액·기간·문서를 못 뽑은 공고 — 카드에 '확인 필요' (2026-12-10). 규칙은 programs.ts 한 곳에 둔다
    needsCheck: needsNoticeCheck(program),
    // 금액이 없는 지정·포상 공고 — '지정·포상(금액 없음)' 배지 (2026-12-20)
    awardOnly:
      !limitText &&
      isDesignationOrAward({
        name: program.name,
        hashtags: program.hashtags,
        headline: guide?.headline,
        summary: program.summary,
      }),
    // 수정·재공고가 따로 공개돼 있는 원 공고 — 카드에 '수정 공고 있음' 배지 (2026-12-26)
    ...(program.supersededBy ? { superseded: true } : {}),
  };
}

/** 스냅샷 전체 → 카드 목록(기본 정렬) — 모듈 로드 때 한 번 */
function buildCards(rows: Program[]): ProgramCardItem[] {
  const usable = rows.filter((program) => !isOffTopic(program));
  // 목록 카드도 수정 공고 연결을 안다 — 제목 비교는 여기서 한 번만 돈다 (2026-12-26)
  const amendments = amendmentMap(usable);
  const withAmendments = usable.map((program) => {
    const ref = amendments.get(program.id);
    return ref ? { ...program, supersededBy: ref } : program;
  });
  return sortPrograms(withAmendments.map(cardOf), DEFAULT_SORT);
}

/** 목록·API·llms.txt 가 함께 쓰는 카드 목록 (마감임박순, 마감된 공고 포함) */
export const CARD_ITEMS: ProgramCardItem[] = buildCards(seed as Program[]);

// 검색어가 들어가는 칸(이름·요약·기관·해시태그·지역)의 소문자 한 줄을 시작할 때 만들어 둔다 —
// `?q=` 요청마다 316장을 다시 이어 붙이지 않게(lib/program-filter.ts `primeSearchText`).
primeSearchText(CARD_ITEMS);

/** 분야·지역 칩 — 실제 데이터에 있는 값만 */
export const CARD_FACETS: { categories: string[]; regions: string[] } = facets(CARD_ITEMS);

/**
 * 유사 공고 후보·아는 id — 상세 화면만 쓰는 값이라 `lib/program-pool.ts` 에 따로 둔다(2026-12-17).
 * 여기서 다시 내보내는 것은 예전 import 경로를 깨지 않기 위해서다. 상세 라우트는 program-pool 을 직접
 * 불러 카드 목록을 만드는 비용을 내지 않는다.
 */
export { KNOWN_IDS, RELATED_POOL } from "./program-pool";

/** 화면에 처음 그리는 카드 수 — 브라우저의 LIST_PAGE 와 같아야 첫 화면이 그대로 유지된다 */
export const FIRST_PAGE = 20;

/** 지금 신청 가능한 공고 수와 마감된 공고 수 — 요청 시점 날짜로 센다 */
export function listCounts(today: string = todayKst()): { total: number; expired: number; live: number } {
  let expired = 0;
  for (const program of CARD_ITEMS) if (isExpired(program, today)) expired += 1;
  return { total: CARD_ITEMS.length, expired, live: CARD_ITEMS.length - expired };
}

/**
 * 목록 첫 화면에 그릴 카드 — **마감되지 않은 공고**를 마감임박순으로.
 *
 * 2026-12-16: 처음에는 마감 글까지 섞은 순서의 앞 20장을 넘겼는데, 마감임박순은 마감일이 이른 글부터라
 * 앞쪽이 **이미 마감된 글**이었다. 화면은 마감 글을 기본 목록에서 빼므로 첫 화면이 비어 버렸다
 * (빌드 확인: "목록을 불러오고 있어요"만 나옴). 브라우저가 목록 전체를 받아 거를 때와 같은 결과가
 * 되도록 서버도 같은 규칙으로 걸러 앞에서 자른다.
 */
export function firstPage(today: string = todayKst(), size: number = FIRST_PAGE): ProgramCardItem[] {
  return CARD_ITEMS.filter((program) => !isExpired(program, today)).slice(0, size);
}

/**
 * 목록 API 가 내려 주는 한 줄 — 화면이 카드로 바꿔 그릴 수 있는 값까지 함께 담는다.
 * 스냅샷에서 만들 수 있는 값(한도·금리 종류·최종 확인일)은 여기서 한 번만 계산한다.
 */
interface ApiRow extends Omit<ApiProgramItem, "status"> {
  /** 요청 시점 날짜로 상태를 다시 세기 위해 원본 행을 들고 있는다 */
  program: Program;
}

function apiRowOf(program: Program, card: ProgramCardItem): ApiRow {
  const rate = (program.guide?.rate_text || program.rate_text || "").trim();
  // 한도 칸 — 금액이면 금액 문구를, 지원 비율(`50~100%`·`60%`)이면 그 문구를 그대로 싣는다(2026-12-17).
  // 예전에는 금액으로 읽히지 않으면 null 이라, 128308·128396·128332 같은 비율형 공고가 `limitText` 만 비었다.
  const limit = limitAmount(card.limit_text);
  const limitText = limit?.text ?? (card.limit_text ? card.limit_text : null);
  const limitKind: ApiRow["limitKind"] = limitText ? (limit ? "amount" : isRateText(limitText) ? "rate" : "text") : null;
  return {
    id: program.id,
    name: program.name,
    category: program.category ?? null,
    subcategory: program.subcategory ?? null,
    region: program.region ?? null,
    provider: program.provider ?? null,
    agency: program.agency ?? null,
    target: program.target ?? null,
    limitText,
    limitKind,
    limitRaw: card.limit_text,
    // 금리 칸에 지원 비율(이차보전·이자 지원)이 들어 있으면 금리로 부르지 않는다(2026-12-14)
    rateText: rate || null,
    rateKind: rate ? (isLoanRate(rate) ? "loan_rate" : "support_rate") : null,
    applyStart: program.apply_start ?? null,
    applyEnd: program.apply_end ?? null,
    checkedOn: updatedOn(program, program.guide),
    detailUrl: `${SITE_URL}/programs/${encodeURIComponent(program.id)}`,
    sourceUrl: program.url ?? null,
    attachments: Array.isArray(program.attachments) ? program.attachments.length : 0,
    summary: card.summary,
    blurb: card.blurb || undefined,
    views: card.views,
    updatedAt: program.updated_at ?? null,
    hashtags: card.hashtags,
    hasDocuments: card.hasDocuments,
    deadlineTime: card.deadline_time ?? null,
    applyNote: card.apply_note ?? null,
    ...(card.needsCheck ? { needsCheck: true } : {}),
    ...(card.awardOnly ? { awardOnly: true } : {}),
    ...(card.superseded ? { superseded: true } : {}),
    program,
  };
}

/**
 * API 목록 — 카드와 같은 순서(마감임박순). 카드에 없는 글(소상공인 무관)은 API 에서도 뺀다.
 * `program` 은 상태 계산용으로만 들고 있고 응답에는 싣지 않는다(`apiItems`).
 */
const API_ROWS: ApiRow[] = (() => {
  const byId = new Map((seed as Program[]).map((program) => [program.id, program]));
  return CARD_ITEMS.flatMap((card) => {
    const program = byId.get(card.id);
    return program ? [apiRowOf(program, card)] : [];
  });
})();

/**
 * API 응답 한 건 — `program` 을 떼고 상태만 요청 날짜로 다시 센다.
 * `offset` 은 **응답에 실제로 들어가는 목록**의 시작 위치다 — 마감 제외 목록에서 offset=20 은
 * ‘신청 가능한 공고의 21번째’, `include_closed=1` 이면 **신청 가능한 공고를 모두 지난 뒤** 마감된 공고로 넘어간다
 * (2026-12-16 정리, 같은 날 오후 순서 교정).
 *
 * 2026-12-16 오후 — `include_closed=1` 일 때도 **신청 가능한 공고를 앞, 마감된 공고를 뒤**에 놓는다.
 *   카드 순서(마감임박순)에는 이미 마감된 글이 앞에 오기 때문에, 예전에는 `include_closed=1` 의 첫 청크가
 *   통째로 ‘마감’이었다. 화면이 그 첫 청크만 받고 멈추자 기본 목록(마감 숨김)이 0건이 되어 /programs 가
 *   비어 보였다(배포 뒤 실측). 이제 부분 로드로 멈춰도 화면에는 신청 가능한 공고가 남는다.
 */
export function apiItems(offset: number, take: number, includeClosed: boolean, today: string): ApiProgramItem[] {
  // 신청 가능한 공고와 마감된 공고를 나눠 — 신청 가능한 것부터 내보낸다(각 묶음 안은 마감임박순 그대로)
  const live: ApiRow[] = [];
  const expired: ApiRow[] = [];
  for (const row of API_ROWS) (isExpired(row.program, today) ? expired : live).push(row);
  const ordered = includeClosed ? [...live, ...expired] : live;

  const out: ApiProgramItem[] = [];
  for (let position = offset; position < ordered.length; position += 1) {
    if (out.length >= take) break;
    const { program, ...rest } = ordered[position];
    out.push({ ...rest, status: statusOf(program, today) });
  }
  return out;
}

/** 신청 가능한 공고 수(마감 제외) — API 의 `total` */
export function apiTotal(includeClosed: boolean, today: string): number {
  if (includeClosed) return API_ROWS.length;
  let open = 0;
  for (const row of API_ROWS) if (!isExpired(row.program, today)) open += 1;
  return open;
}
