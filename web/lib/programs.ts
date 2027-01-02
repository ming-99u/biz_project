/**
 * 지원사업 공고 읽기.
 *
 * 1순위: Supabase `biz_programs` (환경변수 NEXT_PUBLIC_SUPABASE_URL·ANON_KEY 가 있을 때)
 * 2순위: 저장소에 함께 커밋한 `data/programs.json` (수집 파이프라인이 만든 실제 공고 스냅샷)
 *
 * 어느 쪽이든 화면이 받는 모양은 같다 — 파이프라인 models.NormalizedProgram.to_dict() 와 필드 이름을 맞춘다.
 */
import { cache } from "react";
import seed from "@/data/programs.json";
import { amendmentMap, type AmendmentRef } from "./amendments";
import { DEFAULT_SORT, cleanApplyNote, isOffTopic, sortPrograms, todayKst } from "./program-filter";
import { cleanNoticeText, cleanGuideList, fixSourceTypos } from "./text";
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
  /** AI 가 해설을 다시 쓴 날 — 수정 공고의 '최종 확인' 날을 updatedOn 이 본다 (2026-12-22) */
  refined_at?: string;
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
  /** 2차 가공 결과의 서식 목록을 이름만 불리언으로 남겼는지 (스냅샷 trim, 2026-12-20) */
  hasForms?: boolean;
  /** 웹 후기 — 후기 1건이 게시판 글 1건이다 (아래 reviewsOf 로 거른 값만 화면에 쓴다) */
  reviews?: ProgramReview[];
  /** 후기를 마지막으로 찾아본 날 YYYY-MM-DD */
  reviews_checked?: string;
  /**
   * 2차 가공 검증 결과 (pipeline/quality.py). `ok: false` 면 공개하지 않는다.
   * 검증 기록이 없는 옛 글(공개 게이트 도입 전, 2026-12-01)은 그대로 공개한다.
   */
  quality?: GuideQuality;
  /** 마감 칸에 함께 보여 줄 한 줄 — `17:00 마감` · `1회차 2027-01-04~2027-01-22, …` (2026-12-21) */
  apply_note?: string;
  /** 공고문에서 뽑은 마감 시각 HH:MM — 날짜 칸 apply_end 와 따로 (2026-12-21) */
  deadline_time?: string;
  /** 회차별 신청기간 — 여러 회차를 합쳐 받는 공고(128425)의 전체 일정 (2026-12-21) */
  apply_rounds?: { round: number; start: string; end: string }[];
  /** 이 공고의 수정(재)공고 id — 교정 SQL·파이프라인이 넣어 두면 제목 비교보다 먼저 믿는다 (2026-12-26) */
  superseded_by?: string;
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
  /** 글꼴 인코딩이 깨져 읽을 수 없는 글자가 많다 (2026-12-19) */
  garbled?: boolean;
  /** 글자는 읽히지만 줄이 토막나 문장이 이어지지 않는다 (2026-12-20) */
  partial?: boolean;
  ok?: boolean;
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
  /** 공고문에서 뽑은 마감 시각 HH:MM — guide.deadline_time / extra.deadline_time 에서 채운다 (2026-12-21) */
  deadline_time?: string | null;
  /** 초기 source 메타 — extra.deadline_time 에 마감 시각이 사본으로 들어온다 (2026-12-21) */
  extra?: Record<string, unknown> | null;
  /** 수정·재공고가 따로 공개돼 있으면 그 공고 (2026-12-26 — lib/amendments.ts) */
  supersededBy?: AmendmentRef | null;
  guide?: ProgramGuide | null;
}

const SEED: Program[] = seed as Program[];

const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

/**
 * AI 가 쓴 뒤에만 공개 — 새 공고는 `status='pending'` 으로 들어오고, AI 가 쓴 해설이 검사를 통과해야
 * 공고 상태(open·soon·always·unknown)가 된다. `skipped` 는 올리지 않기로 한 공고다(docs/ai-refine.md).
 * DB 를 읽는 **모든** 조회에 이 조건을 건다 — 목록·상세·사이트맵·RSS·추천이 전부 여기를 거친다.
 */
export const VISIBLE_STATUS_FILTER = "not.in.(pending,skipped)";

/** 목록·카드에 쓰는 컬럼 — 첨부 본문(attachment_text)은 무겁기 때문에 빼고, 상세에서만 가져온다. */
const LIST_COLUMNS = [
  "id", "source", "source_id", "name", "url", "category", "subcategory", "region", "provider", "agency",
  "contact", "target", "summary", "apply_method", "apply_start", "apply_end", "status", "views",
  "hashtags", "attachments", "updated_at", "attachment_summary", "limit_text", "rate_text",
  "exclusions", "documents", "pitfalls",
].join(",");

/**
 * 목록이 guide 에서 보는 칸만 꺼낸다 — 해설 본문(guide_text·sections·evidence·reviews)은 상세에만 둔다.
 *
 * biz_programs 행당 14KB 의 중심이 guide(해설 전문·근거·후기)였고, 목록 조회가 그걸 통째로 받았다.
 * 화면이 실제로 보는 다섯 칸만 JSON 경로로 꺼내면 같은 목록을 훨씬 적은 전송량으로 받는다.
 *  - headline    : guideOf 가 "해설 있음"을 판단하는 첫 신호
 *  - limit_text  : 카드 한도·금액, `서류` 배지, llms.txt 금액, 추천 점수
 *  - documents   : 카드의 `서류` 배지
 *  - forms       : 서식 다운로드 안내를 미리 그릴 대상 고르기(guideOf → formsOf)
 *  - generated_at: 사이트맵·구조화 데이터의 최종 수정일(updatedOn)
 * PostgREST 의 JSON 경로 선택(`칸->키`)이다 — 비즈 파이프라인 supabase.py 의 STATE_SELECT 와 같은 문법.
 */
const GUIDE_KEYS = [
  "headline:guide->>headline",
  "limit:guide->>limit_text",
  "doc_docs:guide->documents",
  "doc_forms:guide->forms",
  "doc_generated_at:guide->>generated_at",
  "doc_refined_at:guide->>refined_at",
  "deadline:guide->>deadline_time",
  "note:guide->>apply_note",
  "superseded:guide->>superseded_by",
].join(",");

/** 목록용 경량 select — 해설은 위 다섯 칸만 JSON 으로 꺼낸다 */
const LIST_SELECT = `${LIST_COLUMNS},${GUIDE_KEYS}`;
/** 예전 방식 — JSON 경로를 못 쓰는 DB(PostgREST 구버전)에서만 물러서는 경로 */
const LIST_SELECT_FULL = `${LIST_COLUMNS},guide`;

/** JSON 경로로 꺼낸 해설 조각이 붙은 행 */
type ListedProgram = Program & {
  headline?: string | null;
  limit?: string | null;
  doc_docs?: string[] | null;
  doc_forms?: ProgramForm[] | null;
  doc_generated_at?: string | null;
  doc_refined_at?: string | null;
  deadline?: string | null;
  note?: string | null;
  superseded?: string | null;
};

/**
 * JSON 으로 꺼낸 해설 조각을 `guide` 객체로 되돌린다 — 화면은 예전처럼 `program.guide?.limit_text` 를 본다.
 * 꺼낸 칸이 하나도 없으면 guide 는 null 이다(해설이 없는 공고).
 */
function attachGuideBits(row: ListedProgram): Program {
  const { headline, limit, doc_docs, doc_forms, doc_generated_at, doc_refined_at, deadline, note, superseded, ...rest } = row;
  const bits: ProgramGuide = {};
  if (headline) bits.headline = headline;
  if (limit) bits.limit_text = limit;
  if (Array.isArray(doc_docs) && doc_docs.length) bits.documents = doc_docs;
  if (Array.isArray(doc_forms) && doc_forms.length) bits.forms = doc_forms;
  if (doc_generated_at) bits.generated_at = doc_generated_at;
  if (doc_refined_at) bits.refined_at = doc_refined_at;
  if (deadline) bits.deadline_time = deadline;
  if (note) bits.apply_note = cleanApplyNote(note);
  if (superseded) bits.superseded_by = superseded;
  const guide = Object.keys(bits).length ? { ...(rest.guide ?? {}), ...bits } : rest.guide ?? null;
  return { ...rest, guide };
}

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

/**
 * Supabase 가 설정돼 있으면 DB 를, 아니면 커밋된 스냅샷을 읽는다.
 *
 * 마감 공고를 DB 에서 지우지 않고 남기므로(2026-12-03 통일), 한 번에 다 받으면 마감 글이 목록 자리를
 * 차지한다. 그래서 **지금 신청 가능한 글(마감일이 오늘 이후 또는 상시)** 과 **마감 글** 을 나눠 받는다.
 *  - 앞의 것: 마감임박순 기본 정렬이 그대로 이어지게 `apply_end` 오름차순(상시는 뒤)
 *  - 뒤의 것: "마감" 필터·상세의 참고용. 최근에 마감된 것부터
 * 어느 한 쪽만 성공해도 화면은 뜬다(부분 실패를 통째 실패로 만들지 않는다).
 */
async function loadFromDb(): Promise<Program[] | null> {
  const today = todayKst();
  /** 한 select 로 목록 두 번(접수 중·마감) — ok=false 는 '읽지 못했다'(환경변수 없음·HTTP 오류)만이다 */
  const read = async (select: string): Promise<{ ok: boolean; rows: Program[] }> => {
    const base = { select, deleted_at: "is.null", status: VISIBLE_STATUS_FILTER };
    const [open, closed] = await Promise.all([
      dbGet(
        new URLSearchParams({
          ...base,
          or: `(apply_end.gte.${today},apply_end.is.null)`,
          order: "apply_end.asc", // 기본이 nulls last — 상시·기간 미상은 뒤로
          limit: "500",
        }),
      ),
      dbGet(
        new URLSearchParams({ ...base, apply_end: `lt.${today}`, order: "apply_end.desc", limit: "200" }),
      ),
    ]);
    const rows = [...(open ?? []), ...(closed ?? [])];
    const seen = new Set<string>();
    return {
      ok: open !== null || closed !== null,
      rows: rows.filter((row) => (seen.has(row.id) ? false : (seen.add(row.id), true))),
    };
  };

  // 1) 경량 목록(guide 는 다섯 칸만) — 행당 14KB 의 중심이 해설 JSON 이었다
  const light = await read(LIST_SELECT);
  if (light.ok) return light.rows.length > 0 ? light.rows.map((row) => attachGuideBits(row as ListedProgram)) : null;
  // 2) JSON 경로를 못 쓰는 DB(PostgREST 구버전)에서만 예전처럼 guide 전문으로 물러선다
  const full = await read(LIST_SELECT_FULL);
  return full.ok && full.rows.length > 0 ? full.rows : null;
}

/**
 * 공고 목록 — 기본은 **마감임박순**(2026-12-03 통일).
 * 마감된 공고도 들어 있지만(마감 필터·상세 참고용), 부르는 쪽은 `filterPrograms` 로 거르고
 * `sortPrograms` 로 정렬해 쓴다. 화면의 정렬 전환은 브라우저가 한다(ProgramsBrowser).
 */
export async function getPrograms(): Promise<Program[]> {
  const fromDb = await loadFromDb();
  const rows = fromDb ?? SEED;
  // 소상공인과 무관한 공고(농림·어업·데이터센터 등)는 목록·허브·사이트맵·추천에서 뺐다 —
  // 옛 DB 데이터까지 같은 기준으로 걸러낸다(2026-12-04, lib/program-filter.ts isOffTopic).
  // 글꼴 깨짐(`없ß¶ 으며`)은 화면에 나가기 전에 한 번에 걷어 낸다(lib/text.ts).
  const cleaned = rows.filter((program) => !isOffTopic(program)).map(cleanProgramText);
  const sorted = sortPrograms(cleaned, DEFAULT_SORT);
  // 수정·재공고가 따로 공개돼 있으면 원 공고에 연결한다 — 상세 배지·목록 카드가 "수정 공고 있음"을 보여 준다 (2026-12-26)
  const amendments = amendmentMap(sorted);
  return sorted.map((program) => {
    const ref = amendments.get(program.id);
    return ref ? { ...program, supersededBy: ref } : program;
  });
}

/** 공고의 마감 시각(HH:MM) — guide.deadline_time, 없으면 extra.deadline_time (2026-12-21) */
export function deadlineTimeOf(program: Pick<Program, "guide"> & { extra?: Record<string, unknown> | null }): string | null {
  const fromGuide = String(program.guide?.deadline_time ?? "").trim();
  if (fromGuide) return fromGuide;
  const extra = program.extra;
  const fromExtra = extra && typeof extra.deadline_time === "string" ? extra.deadline_time.trim() : "";
  return fromExtra || null;
}

/** 요약·대상·한도·리스트 칸만 다듬는다 — 이름·주소·기간은 건드리지 않는다 */
function cleanProgramText(program: Program): Program {
  const guide = program.guide;
  return {
    ...program,
    deadline_time: deadlineTimeOf(program),
    // 2026-12-19: 스냅샷을 덜 때 마감 글의 부가 칸(hashtags·attachments)을 버리므로 없을 수 있다 —
    // 화면·테스트가 늘 배열을 기대하도록 빈 배열로 채운다(값을 지어 내지 않고 "없음"을 표현).
    hashtags: Array.isArray(program.hashtags) ? program.hashtags : [],
    attachments: Array.isArray(program.attachments) ? program.attachments : [],
    summary: cleanNoticeText(program.summary),
    target: cleanNoticeText(program.target),
    // 원문 API 오타(128493 '중소기업기수개발사업' → '중소기업기술개발사업') — 상세 신청 방법·FAQ 에 같이 쓴다
    apply_method: fixSourceTypos(program.apply_method),
    limit_text: program.limit_text ? cleanNoticeText(program.limit_text) : program.limit_text,
    attachment_summary: program.attachment_summary ? cleanNoticeText(program.attachment_summary) : program.attachment_summary,
    // 해설 리스트도 공고문 표의 머리 기호·빠진 번호를 다듬어 보여 준다(2026-12-05)
    documents: program.documents ? cleanGuideList(program.documents, { limit: 12, numbered: true, documents: true }) : program.documents,
    exclusions: program.exclusions ? cleanGuideList(program.exclusions, { limit: 8 }) : program.exclusions,
    pitfalls: program.pitfalls ? cleanGuideList(program.pitfalls, { limit: 3 }) : program.pitfalls,
    ...(guide
      ? {
          guide: {
            ...guide,
            limit_text: guide.limit_text ? cleanNoticeText(guide.limit_text) : guide.limit_text,
            attachment_summary: guide.attachment_summary ? cleanNoticeText(guide.attachment_summary) : guide.attachment_summary,
            guide_text: guide.guide_text ? cleanNoticeText(guide.guide_text) : guide.guide_text,
            targets: cleanGuideList(guide.targets, { limit: 6, fieldLabels: true }),
            documents: cleanGuideList(guide.documents, { limit: 12, numbered: true, documents: true }),
            exclusions: cleanGuideList(guide.exclusions, { limit: 8 }),
            pitfalls: cleanGuideList(guide.pitfalls, { limit: 3 }),
          },
        }
      : {}),
  };
}

/** 해설(guide)이 있으면 항목별 값을 guide 에서, 없으면 컬럼에서 읽는다 */
export function guideOf(program: Program): ProgramGuide | null {
  const guide = program.guide;
  const hasGuide = guide && (guide.headline || guide.limit_text || guide.documents?.length || guide.pitfalls?.length);
  const hasColumns = program.limit_text || program.documents?.length || program.pitfalls?.length || program.attachment_summary;
  if (hasGuide) {
    // 2027-01-02: `17:00 마감 · 17:00 마감` 처럼 같은 조각이 두 번 붙은 기간 한 줄은 화면·FAQ 에도 하나만 보여 준다
    return guide.apply_note ? { ...guide, apply_note: cleanApplyNote(guide.apply_note) } : guide;
  }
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
 * 소상공인은 이 공고에서 빠진다 — 상세 '지원 제외 대상' 아래에 소진공 소상공인 정책자금 안내를 붙인다 (2026-12-25, 128512).
 *
 * 중진공(중소벤처기업진흥공단) 중소기업 정책자금은 소상공인을 원칙적으로 제외한다 — 소진공(소상공인시장진흥공단)
 * 소상공인 정책자금과는 운영 기관·대상이 다르다. 제외·함정 문구가 "소상공인 … 제외"를 말할 때만 참이다.
 */
const SME_EXCLUDED = /소상공인[^.\n]{0,30}?(?:제외|빠(?:진|집|져|지)|지원\s*대상\s*아님)|(?:제외|빠(?:진|집|져|지))[^.\n]{0,20}?소상공인/;

export function excludesSmallBusiness(guide: ProgramGuide | null | undefined): boolean {
  const texts = [...(guide?.exclusions ?? []), ...(guide?.pitfalls ?? [])];
  return texts.some((line) => SME_EXCLUDED.test(String(line ?? "")));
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

/**
 * ISO 시각·날짜 문자열 → **한국 날짜**(YYYY-MM-DD) (2026-12-14).
 *
 * 왜: `String(value).slice(0,10)` 은 UTC 문자열을 그대로 자른다. Supabase 는 timestamptz 를
 * `2026-12-13T16:00:00+00:00` 처럼 주므로, 한국 시각 12-14 01:00 에 갱신된 글이 "2026-12-13" 이 됐다.
 * 2026-12-14 라이브: 오늘 공개한 7건이 모두 "최종 확인 2026-12-13", 사이트맵 lastmod 도 하루 전이었다.
 * 시간이 붙은 값은 +9시간해서 날짜를 쓰고, 날짜만 있는 값(`2026-12-13`)은 그대로 둔다.
 */
export function kstDate(value?: string | null): string | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const time = Date.parse(raw);
  if (!Number.isFinite(time)) return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : null;
  return new Date(time + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

/**
 * 글이 마지막으로 바뀐 날(YYYY-MM-DD) — 원문 수정일과 해설(2차 가공) 생성일 중 더 최근 것.
 *
 * 2026-12-09 통합 점검: 화면의 '최종 확인'은 해설 생성일(12-08)인데 JSON-LD dateModified 는 원문 수정일(11-20)이라
 * 같은 페이지가 서로 다른 날짜를 말했고, 오늘 재작성한 글도 옛 날짜로 남았다. 표시·구조화·사이트맵이 모두
 * 이 함수를 쓰면 재작성할 때 함께 갱신된다.
 *
 * 2026-12-14: 날짜는 **한국 기준**(kstDate)으로 계산한다. 예전에는 UTC ISO 를 `slice(0,10)` 해서
 * KST 09시 이전 갱신분이 하루 앞당겨졌다(라이브: 오늘 공개 7건이 "최종 확인 2026-12-13").
 */
export function updatedOn(
  program: Pick<Program, "updated_at">,
  guide?: ProgramGuide | null,
): string | null {
  // 2026-12-22: 수정 공고(128431)를 다시 해설했는데도 최종 확인일이 옛 생성일(12-19)로 남았다 —
  // AI 가 해설을 다시 쓴 날(guide.refined_at)을 후보로 둔다.
  const dates = [kstDate(program.updated_at), kstDate(guide?.generated_at), kstDate(guide?.refined_at)]
    .filter((value): value is string => Boolean(value))
    .sort();
  return dates.length ? dates[dates.length - 1] : null;
}

/**
 * 글이 **공개된** 날(YYYY-MM-DD) — AI 해설을 써서 공개한 시각, 없으면 원문 수정일.
 *
 * 2026-12-18: RSS 는 "새 공고"를 보여 주는 곳인데 `updated_at`(기업마당 **원문 수정일**)으로 정렬해
 * 오늘 공개한 글(128330 12-10 · 128312 12-09 · 128065 11-23 · 127812 11-18)이 탑30 밖으로 밀렸다.
 * 구독기에서 "새 글"은 우리가 공개한 시점이다 — `updatedOn`(둘 중 최신)과 달리 생성일을 먼저 본다.
 */
export function publishedOn(
  program: Pick<Program, "updated_at"> & { guide?: ProgramGuide | null },
): string | null {
  return kstDate(program.guide?.generated_at) ?? kstDate(program.updated_at);
}

/**
 * 공고문을 직접 봐야 하는 공고인가 — 금액도 기간도 못 뽑은 글 (2026-12-10).
 *
 * 라이브 사례(127845·127749): 첨부가 0바이트로 내려와 `지원 금액`이 문자 그대로 '공고 확인',
 * 마감이 '기간 확인'인 채 공개됐다. 목록 카드에는 '확인 필요' 배지를 달아, 숫자를 보러 들어온
 * 사람이 빈 칸만 보는 일을 줄인다. **재수집에서 금액·기간이 채워지면 자동으로 사라진다** —
 * 값이 아니라 저장된 공고 데이터로 판단하기 때문이다(B1-c).
 */
export function needsNoticeCheck(
  program: Pick<Program, "limit_text" | "apply_start" | "apply_end"> & {
    guide?: ProgramGuide | null;
    documents?: string[];
  },
): boolean {
  const amount = (program.guide?.limit_text || program.limit_text || "").trim();
  const hasPeriod = Boolean(program.apply_start || program.apply_end);
  const hasDocs = Boolean(program.documents?.length || program.guide?.documents?.length);
  return !amount && !hasPeriod && !hasDocs;
}

/** 첨부 공고문 글자가 깨졌거나 토막나 '일부 내용만' 믿을 수 있는가 (2026-12-20 — 128438 PDF) */
export function partialExtraction(program: Pick<Program, "attachment_text" | "attachment_meta">): boolean {
  const metas = Array.isArray(program.attachment_meta) ? program.attachment_meta : [];
  if (metas.some((m) => m && (m.garbled || m.partial))) return true;
  if (
    metas.some(
      (m) =>
        m &&
        Array.isArray(m.warnings) &&
        m.warnings.some((w) => /글자가 깨|토막|깨져|부분 추출|배포용|암호화/.test(String(w ?? "")))
    )
  ) {
    return true;
  }
  return looksFragmentedText(program.attachment_text ?? "");
}

/** 기호만 있는 줄(`❍`)·8자 이하 짧은 줄이 많은지 — pipeline attachments.looks_fragmented 와 같은 규칙 */
const BULLET_ONLY = /^\s*(?:[❍○●◎◇◆□■△▲▽▼※★☆▶▷◀◁•·‣◦]|[「」『』\[\]()]+)\s*$/;
/** 기호만 있는 줄 비율 기준 — pipeline attachments.FRAGMENT_BULLET_RATIO 와 같은 값 (2026-12-24: 0.04 → 0.06) */
const FRAGMENT_BULLET_RATIO = 0.06;

export function looksFragmentedText(text: string): boolean {
  const lines = String(text ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 20) return false;
  const short = lines.filter((line) => line.length <= 8).length;
  const bullets = lines.filter((line) => BULLET_ONLY.test(line)).length;
  return (bullets >= 5 && bullets / lines.length >= FRAGMENT_BULLET_RATIO) || (short / lines.length >= 0.45 && bullets >= 3);
}

/**
 * 이어지는 줄 — 앞 줄이 문장 중간에서 끊기고 이 낱말로 시작하면 같은 문장이다 (2026-12-24 128388).
 * PDF 가 "…단계별·기술별 육성을" / "위한 맞춤형 기업지원서비스를 …" 처럼 줄을 나눠 놓으면
 * 발췌 첫 줄이 "위한 맞춤형…" 처럼 문장 중간부터 시작한다.
 */
const CONTINUES_PREVIOUS = /^(?:위한|위해|통해|통한|및|등|등의|으로|에서|에는|또는|하고|하며|하여)(?:\s|$)/;

/**
 * 파이프(`|`)가 든 줄에서 문장부만 살린다 (2026-12-26 128373).
 *
 * hwpx 표 머리글이 문단 끝에 한 줄로 붙어 `…공고합니다. … 1. 신청자격 … 연번 | 사업명 | 지원규모` 처럼
 * 되면, 전에는 `|` 가 있다는 이유로 **줄 전체**(762자 첫 문단)를 버렸다.
 * 첫 `|` 앞 토막이 문장처럼 길면(40자 이상) 그것만 남기고 옽 표 토막은 버린다.
 */
const PIPE_SENTENCE_MIN = 40;

function salvagePipeLine(line: string): string | null {
  const at = line.indexOf("|");
  if (at < 0) return line;
  const head = line.slice(0, at).trim();
  return head.length >= PIPE_SENTENCE_MIN ? head : null;
}

function joinWrappedLines(text: string): string[] {
  const merged: string[] = [];
  for (const line of text.split(/\n+/).map((part) => part.trim()).filter(Boolean)) {
    if (merged.length && CONTINUES_PREVIOUS.test(line)) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${line}`.replace(/\s+/g, " ");
    } else {
      merged.push(line);
    }
  }
  return merged;
}

/** 첨부에서 뽑은 발췌 — 문단 단위로 잘라 화면에 보여 준다 */
export function excerpt(program: Program, limit = 3): string[] {
  const text = (program.attachment_text || "").trim();
  if (!text) return [];
  // 2026-12-25: PDF 글자 순서가 문서 전체에 퍼져 뒤섞인 글(128504)은 걸러 낸 나머지 줄도 읽을 수 없다 — 발췌를 보여 주지 않는다
  if (looksScrambledDocument(text)) return [];
  const title = (program.name || "").replace(/\s+/g, "").slice(0, 40);
  const lines = dropTocLines(joinWrappedLines(text))
    // 파일명 머리 — `[공고문.hwp]`, `[[지방특화] 2026년 ....pdf]` 처럼 대괄호가 두 겹인 것까지 뺀다
    .filter((line) => !FILE_HEAD.test(line))
    // 표 행 조각·가로줄만 있는 줄은 문장이 아니라 표다 — 문장처럼 보이지 않게 뺀다
    // 2026-12-26 128373: `|` 가 있다고 줄 전체를 버리지 않고, 첫 `|` 앞의 문장부(40자 이상)는 살린다
    .map(salvagePipeLine)
    .filter((line): line is string => line !== null && !/^[\s\-–—]+$/.test(line))
    // 20자 미만 짧은 조각은 제목·머리말 쓰레기일 때가 많다
    .filter((line) => line.length >= 20)
    // HWP 표를 글자로 풀면 같은 어구·숫자가 여러 번 이어 붙는다 — 문장이 아니므로 뺀다(2026-12-09)
    .filter((line) => !looksLikeTableJunk(line))
    // 공고문 머리말·깨진 글자 — `제 목 … 「 」`, `기원합니다1. .`, `구 인ß¶ 테리어` (2026-12-10 128274)
    .filter((line) => !isNoticeNoise(line))
    // PDF 글자 순서가 뒤섞인 줄 — `…모집공고2027`, `바우처( ( ) )`, `차( 1 )`, `소 중견 기업이 …` (2026-12-23 128485·128484)
    // · `상담회2026 · K-`, `(KBIZ)❍`, `중소기업2「 」`, `제 조에 따른` (2026-12-25 128504)
    .filter((line) => !looksScrambled(line))
    // 제목과 같은 줄·제목으로 시작하는 머리말은 본문이 아니다
    .filter((line) => {
      const compact = line.replace(/\s+/g, "");
      if (!title) return true;
      return !(compact === title || (compact.startsWith(title) && compact.length <= title.length + 12));
    });
  return lines.slice(0, limit);
}

/**
 * 목차 한 줄을 걷어 낸다 — 2026-12-25 128470.
 *
 * hwp 목차가 `< 목 차 > 1. 사업개요 1-1. 사업목적 … 10. 문의처 [별첨1] …` 처럼 점선 없이 한 줄로 풀렸다.
 * pipeline quality.display_lines 의 toc_line 과 같은 규칙이다.
 */
const TOC_TITLE_ONLY = /^[<[\]()\s]*목\s*차[<[\]()\s]*$/;
const TOC_NUMBERED = /\d{1,2}(?:-\d{1,2})?\.\s/g;
const TOC_ENTRY = /^\d{1,2}(?:-\d{1,2})?\.\s/;
// 점선 목차 한 줄 — `사업개요1. ······· 1` (2026-12-31 128589). pipeline quality._TOC_DOTS 와 같은 규칙이다.
const TOC_DOTS = /[·ㆍ]{3,}/;
// 문장이 끝나는 자리 — 목차는 제목 나열이라 문장 끝이 없고, 번호가 섞인 본문 문단은 문장 끝이 있다
// (2026-12-26 128373: 762자 첫 문단이 "1. 신청자격 … 2. 지원 대상 … 2026. 12. 11." 같은 번호·날짜로 목차로 오인됐다)
const TOC_SENTENCE_END = /[가-힣]{2}(?:다|요|함|음|죠)[.!?]?\s/;

function isTocLine(line: string): boolean {
  const text = line.trim();
  if (!text) return false;
  if (/<\s*목\s*차\s*>/.test(text) || TOC_TITLE_ONLY.test(text)) return true;
  if (TOC_SENTENCE_END.test(text)) return false;
  return (text.match(TOC_NUMBERED) ?? []).length >= 4;
}

function dropTocLines(lines: string[]): string[] {
  const out: string[] = [];
  let skipNext = false;
  for (const line of lines) {
    if (skipNext) {
      skipNext = false;
      if (TOC_ENTRY.test(line) || isTocLine(line) || TOC_DOTS.test(line) || line.length <= 30) continue;
    }
    if (TOC_TITLE_ONLY.test(line.trim())) {
      skipNext = true;
      continue;
    }
    if (isTocLine(line) || TOC_DOTS.test(line)) continue;
    out.push(line);
  }
  return out;
}

/**
 * 표·글꼴 조각처럼 사람이 읽을 문장이 아닌 줄인가 — 발췌에서 뺀다(2026-12-09).
 *
 * 라이브 사례(128291): `노원 청년가게 호점 및 호점 카페노원 청년가게 호점 및 호점 카페… 카페2 16 < > 2 16 < >`
 * 처럼 같은 어구가 붙어 늘어나거나, 꾺쇠·숫자만 남은 표 조각이 발췌로 나갔다. 문장이 아니면
 * 보여 주지 않고 원문(첨부)으로 넘긴다 — 발췌가 이상하면 읽는 사람은 내용 전체를 의심한다.
 */
function looksLikeTableJunk(line: string): boolean {
  // 같은 어구가 3번 이상 이어지는 줄 — `호점 및 호점 카페` · `2 16 < >` · `청년창업자 모집 공고`
  if (/(.{2,40}?)\1{2,}/.test(line)) return true;
  const compact = line.replace(/\s+/g, "");
  if (!compact) return true;
  // 저장소·게시 번호만 있는 머리줄 — `서울특별시 노원구 공고 제 호2026-1971`
  if (/공고\s*제\s*\S{0,3}호\s*\d{0,6}/.test(line) && compact.length < 30) return true;
  const hangul = (compact.match(/[가-힣]/g) ?? []).length;
  // 한글이 거의 없으면 표·숫자 조각이다
  if (hangul / compact.length < 0.35) return true;
  // 꾺쇠·특수문자 비중이 높으면 표 조각이다(보통 괄호는 문장부호로 보고 세지 않는다)
  const junk = (compact.match(/[<>|\\[\]{}_=+*~^`]/g) ?? []).length;
  if (junk / compact.length > 0.12) return true;
  // 같은 낱말이 세 번 이상 되풀이되면 문장이 아니다
  const words = line.split(/\s+/).filter((word) => word.length >= 2);
  if (words.length >= 6) {
    const counts = new Map<string, number>();
    for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
    const top = Math.max(...counts.values());
    if (top >= 3 && top / words.length >= 0.3) return true;
  }
  return false;
}

/**
 * PDF 글자 순서가 뒤섞여 나온 줄인가 — 2026-12-23 라이브 128485·128484.
 *
 * pypdf 가 칸·상자를 읽는 순서를 놓치면 숫자·괄호가 엉뚱한 자리로 간다. 그 줄을 발췌로 보여 주면
 * 읽는 사람은 공고 전체를 의심하고 AI 는 깨진 문장을 그대로 인용한다. pipeline quality.py 의
 * `scrambled_line` 과 같은 규칙이다.
 */
function looksScrambled(line: string): boolean {
  const text = line.trim();
  if (!text) return false;
  // 해(2027)가 낱말 끝에 붙음 — `년도 수출지원기반활용사업 참여기업 모집공고2027`
  if (/[가-힣]\d{4}\s*$/.test(text)) return true;
  // 빈 괄호·안쪽이 공백으로 뜬 괄호·겹친 괄호 — `( )` · `( 1 )` · `( ( ) )`
  if (/\(\s*\)|\(\s+\S{1,4}\s+\)|\(\s*\(/.test(text)) return true;
  // 공고 번호가 뒤집힘 — `공고 제 호2026-757`
  if (/제\s*호\s*\d/.test(text)) return true;
  // 2026-12-25 128504 — 번호 빠진 `제 조`, 빈 인용 `「 」`, 숫자가 낱말 안에 낀 `중소기업2「`, 끝 불릿 `(KBIZ)❍`, `상담회2026 · K-`
  if (/제\s+조\s/.test(text)) return true;
  if (/[「『]\s*[」』]/.test(text)) return true;
  if (/[가-힣]\d+[「(]/.test(text)) return true;
  if (/[)\]]\s*[❍○]\s*$/.test(text)) return true;
  if (/[가-힣]\d{4}\s*[·ㆍ]\s*[A-Za-z]-?(?:\s|$)/.test(text)) return true;
  // ❍ 불릿이 줄 앞이 아닌 중간에 — `지원대상 ❍ : …` · `모집규모 ❍ : …`
  if (/^\S.*❍/.test(text)) return true;
  // 낱말 중간에서 잘린 한 글자로 시작 — `소 중견 기업이 …` (원문 `중 / 소 중견 기업이 …`)
  const first = text.match(/^([가-힣])\s+\S/);
  if (first && !"이 그 각 매 본 위 동 제 현 구 신 총 약 단 즉 및 또 한 두 세".split(" ").includes(first[1])) return true;
  return false;
}

/** PDF 글자 순서 뒤섞임이 문서 전체에 퍼졌는가 — 2026-12-25 128504 (105줄 중 38줄이 뒤섞임) */
const SCRAMBLED_SHARE = 0.15;
const SCRAMBLED_MIN_LINES = 8;

export function looksScrambledDocument(text: string): boolean {
  const lines = String(text ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < SCRAMBLED_MIN_LINES) return false;
  const scrambled = lines.filter(looksScrambled).length;
  return scrambled >= SCRAMBLED_MIN_LINES && scrambled / lines.length >= SCRAMBLED_SHARE;
}

/**
 * 공고문 PDF/HWP 머리말·깨진 글자인가 — 발췌에 남기면 글이 깨졌다고 느끼게 된다(2026-12-10).
 *
 * 라이브 사례(128274): 첫 줄이 `제 목 아랍에미리트 두바이 가구 … 2027 「 」`, 다음 줄이
 * `귀 사의 무궁한 발전을 기원합니다1. .`, 본문 중간에 `구 인ß¶ 테리어`(한글 인코딩이 깨진 조각).
 */
function isNoticeNoise(line: string): boolean {
  const text = line.trim();
  if (!text) return true;
  // 문서 머리표 — `제 목`, `제목`, `문서번호`, `시행일자` 로 시작하는 줄
  if (/^(?:제\s*목|제목|문서\s*번호|시행\s*일자|접수\s*번호)\s*[:：]?/.test(text)) return true;
  // 인사말·서식 문구
  if (/기원합니다|무궁한\s*발전을|아래와\s*같이\s*공고(?:합니다|하오니)/.test(text)) return true;
  // 빈 인용부호만 남은 줄 — `「 」`
  if (/^[\s「」『』\[\]()<>·ㆍ,.\-ー~]*$/.test(text)) return true;
  // 한글 인코딩이 깨진 조각 — 라틴 보충문자(ß ¶ Ã Â)가 한글 문장에 섞인 줄
  // 2026-12-24: `\u00A0-\u00FF` 전체를 보면 가운뎃점 `·`(U+00B7)·`×`·`°` 같은 정상 문장부호까지 잡아
  // 128388 첫 줄("ㅇ 전북특별자치도 내 첨단바이오기업의 단계별·기술별 육성을")을 지웠다.
  // 깨진 글자로 보이는 라틴 문자(À-Ö·Ø-ö·ø-ÿ)와 ¶ 만 본다.
  if (/[\u00B6\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF]/.test(text) && /[가-힣]/.test(text)) return true;
  if (/[\uFFFD]/.test(text)) return true;
  return false;
}

const FILE_HEAD = /^\[{1,2}[^\n]{0,100}\.(hwp|hwpx|pdf|docx?|xlsx?|pptx?)\]{1,2}$/i;

/**
 * 한 공고의 전 칸 — 상세·서식 화면이 쓴다.
 *
 * 2026-12-21: 상세 화면은 generateMetadata 와 본문이 같은 글을 따로 불러, 배포 때 글마다 같은 전 칸 조회
 * (첨부 본문·guide 포함, 행당 약 12KB)가 두 번씩 나갔다(Supabase 로그: 빌드 한 번에 372건 × 2). React cache 로
 * 한 렌더 안의 같은 id 조회를 한 번으로 합친다. 공유 DB 의 전송량(무료 5GB)을 줄이려는 것이다.
 */
export const getProgram = cache(async (id: string): Promise<Program | undefined> => {
  // 상세는 첨부 본문까지 필요하다 — 한 건만 따로 가져와 목록 조회를 가볍게 유지한다
  if (SUPABASE_URL && SUPABASE_KEY) {
    // 아래 스냅샷(SEED)으로 넘어가도 안전하다 — 스냅샷에는 공개된 글만 들어 있다(pipeline ai_refine.snapshot)
    const byId = await dbGet(new URLSearchParams({ select: "*", id: `eq.${id}`, status: VISIBLE_STATUS_FILTER, limit: "1" }));
    if (byId?.length) return withAmendment(cleanProgramText(byId[0]));
    const bySource = await dbGet(
      new URLSearchParams({ select: "*", source_id: `eq.${id}`, status: VISIBLE_STATUS_FILTER, limit: "1" }),
    );
    if (bySource?.length) return withAmendment(cleanProgramText(bySource[0]));
  }
  const seedRow = SEED.find((p) => p.id === id || p.source_id === id);
  return seedRow ? withAmendment(cleanProgramText(seedRow)) : undefined;
});

/** 스냅샷에서 한 번만 계산하는 수정 공고 연결 — 상세를 그릴 때마다 400여 건을 다시 훑지 않는다 */
let seedAmendments: Map<string, AmendmentRef> | null = null;

function withAmendment(program: Program): Program {
  const marker = program.guide?.superseded_by;
  if (typeof marker === "string" && marker && marker !== program.id) {
    const newer = SEED.find((p) => p.id === marker);
    return { ...program, supersededBy: { id: marker, name: newer?.name ?? "수정 공고" } };
  }
  if (!seedAmendments) seedAmendments = amendmentMap(SEED as Program[]);
  const ref = seedAmendments.get(program.id);
  return ref ? { ...program, supersededBy: ref } : program;
}

// 목록의 거르기·표시 규칙은 lib/program-filter.ts 에 있다 — 서버와 브라우저가 같은 규칙을 쓴다.
// (목록 화면이 searchParams 를 서버에서 읽지 않게 되면서 브라우저도 이 규칙이 필요해졌다)
export {
  DEFAULT_SORT,
  SORT_OPTIONS,
  daysLeft,
  daysLeftLabel,
  deadlineBadgeText,
  deadlineText,
  facets,
  filterPrograms,
  isAlwaysOpen,
  isExpired,
  isStaleFirstCome,
  parseSort,
  periodText,
  sortPrograms,
  statusBadgeClass,
  statusOf,
  STATUS_LABEL,
  STALE_FIRSTCOME_LABEL,
  todayKst,
} from "./program-filter";
export type { FilterableProgram, ProgramFilter, ProgramSort, ProgramStatus } from "./program-filter";
