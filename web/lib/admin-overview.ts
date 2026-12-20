/**
 * 운영자 홈(/admin) 집계 — 비즈모아 DB(`biz_*` 테이블)만 읽는다. 서버 전용.
 *
 * 원칙
 *  - 캐시 없음: 운영자는 "지금" 숫자를 본다(db() = no-store). 요청마다 조회한다.
 *  - DB 가 없거나(로컬·DB 미연결) 첫 조회(공고 표)가 실패하면 null — 화면은 안내 문구만 보여 준다.
 *  - 일부 표만 없는 경우(예: 004 SQL 전 = biz_calc_rules 없음)는 그 칸만 비우고 경고를 남긴다.
 *  - 세는 규칙(상태·첨부·해설)은 lib/admin-stats.ts 한 곳에 있다 — 테스트가 그 함수를 직접 검사한다.
 */
import { summarizePrograms, type AdminProgramRow, type ProgramStats } from "./admin-stats";
import { db, isDbConfigured } from "./supabase";

export interface CollectRun {
  source: string;
  started_at: string;
  finished_at: string | null;
  fetched: number | null;
  inserted: number | null;
  updated: number | null;
  skipped: number | null;
  ok: boolean | null;
  message: string | null;
}

export interface CalcRuleRow {
  slug: string;
  effective_from: string | null;
  verified_at: string | null;
  updated_at: string | null;
  note: string | null;
}

export interface AdminOverview {
  fetchedAt: string;
  programs: ProgramStats;
  /** 첨부 본문을 뽑아 둔 공고 수 (attachment_text <> '') — head 조회라 rows 에는 없다 */
  attachmentText: number;
  /** 최근 해설 반영 — refined_at 내림차순 */
  recentRefined: { id: string; name: string | null; refined_at: string | null; limit_text: string | null }[];
  collect: CollectRun[];
  members: { total: number; active: number; admin: number; weekNew: number };
  community: { reviews: number; webReviews: number; suggestions: number; comments: number; hidden: number };
  calcRules: CalcRuleRow[];
  funds: { quarter: string | null; count: number; updatedAt: string | null };
  /** 일부 표를 읽지 못했을 때의 사유 — 화면 아래 작게 보여 준다 */
  warnings: string[];
}

// 2026-12-20: summary 를 더한다 — statusOf 가 본문의 '상시 모집'·'소진 시까지'를 읽는데 빠져 있어
// 선착순 19↔21·기간확인 56↔53 어긋났다. 목록 스냅샷과 같은 공개 상태(비공개 pending·skipped 제외)만 센다.
const PROGRAM_COLUMNS =
  "id,name,category,apply_start,apply_end,status,views,attachments,attachment_summary,limit_text,refined_at,updated_at,hashtags,summary";

/** 오류 메시지 짧게 — 화면 아래 경고 줄에 쓴다 */
function shortError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err ?? "");
  return message.slice(0, 160);
}

export async function getAdminOverview(): Promise<AdminOverview | null> {
  if (!isDbConfigured()) return null;
  const d = db();
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 864e5).toISOString();
  const warnings: string[] = [];

  const [
    programs,
    attachmentText,
    collect,
    members,
    membersActive,
    membersAdmin,
    membersNew,
    reviews,
    webReviews,
    suggestions,
    hidden,
    comments,
    calcRules,
  ] = await Promise.all([
    d.from("biz_programs").select(PROGRAM_COLUMNS).is("deleted_at", null).not("status", "in", "(pending,skipped)").limit(5000),
    d.from("biz_programs").select("id", { count: "exact", head: true }).is("deleted_at", null).neq("attachment_text", ""),
    d
      .from("biz_collect_runs")
      .select("source,started_at,finished_at,fetched,inserted,updated,skipped,ok,message")
      .order("started_at", { ascending: false })
      .limit(6),
    d.from("biz_members").select("id", { count: "exact", head: true }),
    d.from("biz_members").select("id", { count: "exact", head: true }).eq("active", true),
    d.from("biz_members").select("id", { count: "exact", head: true }).eq("is_admin", true),
    d.from("biz_members").select("id", { count: "exact", head: true }).gte("created_at", weekAgo),
    d.from("biz_community_posts").select("id", { count: "exact", head: true }).eq("is_hidden", false).eq("category", "review"),
    d
      .from("biz_community_posts")
      .select("id", { count: "exact", head: true })
      .eq("is_hidden", false)
      .eq("source_type", "web_summary"),
    d.from("biz_community_posts").select("id", { count: "exact", head: true }).eq("is_hidden", false).eq("category", "suggestion"),
    d.from("biz_community_posts").select("id", { count: "exact", head: true }).eq("is_hidden", true),
    d.from("biz_community_comments").select("id", { count: "exact", head: true }).eq("is_hidden", false),
    // 금리표도 biz_calc_rules 의 `funds` 행이 정본이다 — biz_funds 는 만들기만 하고 아무도 채우지 않아
    // /admin 이 늘 "금리표: DB 없음" 이었다(2026-12-19). /funds 화면과 같은 출처를 본다.
    d.from("biz_calc_rules").select("slug,effective_from,verified_at,updated_at,note,payload").order("slug", { ascending: true }),
  ]);

  // 공고 표를 못 읽으면 운영자 화면의 핵심 숫자가 전부 빈다 — 이때는 null 로 돌려 안내만 보여 준다
  if (programs.error) return null;
  const rows = (programs.data ?? []) as unknown as AdminProgramRow[];

  if (attachmentText.error) warnings.push(`첨부 본문 수를 세지 못했어요: ${shortError(attachmentText.error.message)}`);
  if (collect.error) warnings.push(`수집 기록을 읽지 못했어요: ${shortError(collect.error.message)}`);
  if (calcRules.error) warnings.push(`계산기 기준값 표(biz_calc_rules)를 읽지 못했어요: ${shortError(calcRules.error.message)}`);
  // 003 SQL(source_type 칸) 전 DB 에서는 웹 후기 수를 셀 수 없다 — 0 이 정상이다
  if (webReviews.error) warnings.push(`웹 후기 수를 세지 못했어요(003 SQL 전이면 0이 정상): ${shortError(webReviews.error.message)}`);

  const refined = rows
    .filter((r) => r.refined_at)
    .sort((a, b) => String(b.refined_at).localeCompare(String(a.refined_at)))
    .slice(0, 6)
    .map((r) => ({ id: r.id, name: r.name, refined_at: r.refined_at, limit_text: r.limit_text }));

  // 금리표 — biz_calc_rules 의 `funds` 행(payload)에서 분기 라벨·상품 수를 읽는다(화면 /funds 와 같은 값)
  const ruleRows = (calcRules.error ? [] : (calcRules.data ?? [])) as unknown as (CalcRuleRow & { payload?: unknown })[];
  const fundsRule = ruleRows.find((rule) => rule.slug === "funds");
  const fundsPayload = (fundsRule?.payload ?? {}) as {
    quarterLabel?: string;
    quarter?: number;
    year?: number;
    products?: unknown[];
  };
  const quarter =
    fundsPayload.quarterLabel?.trim() ||
    (fundsPayload.year && fundsPayload.quarter ? `${fundsPayload.year}년 ${fundsPayload.quarter}분기` : null);
  const fundsCount = Array.isArray(fundsPayload.products) ? fundsPayload.products.length : 0;
  const updatedAt = fundsRule?.updated_at ?? null;

  return {
    fetchedAt: now.toISOString(),
    programs: summarizePrograms(rows),
    attachmentText: attachmentText.count ?? 0,
    recentRefined: refined,
    collect: (collect.data ?? []) as unknown as CollectRun[],
    members: {
      total: members.count ?? 0,
      active: membersActive.count ?? 0,
      admin: membersAdmin.count ?? 0,
      weekNew: membersNew.count ?? 0,
    },
    community: {
      reviews: reviews.count ?? 0,
      webReviews: webReviews.count ?? 0,
      suggestions: suggestions.count ?? 0,
      comments: comments.count ?? 0,
      hidden: hidden.count ?? 0,
    },
    // 화면은 slug·적용일·확인일만 쓴다 — payload(상품표)는 응답에 싣지 않는다
    calcRules: ruleRows.map((rule) => ({
      slug: rule.slug,
      effective_from: rule.effective_from,
      verified_at: rule.verified_at,
      updated_at: rule.updated_at,
      note: rule.note,
    })),
    funds: { quarter, count: quarter ? fundsCount : 0, updatedAt },
    warnings,
  };
}
