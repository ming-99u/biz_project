/**
 * 지원사업 검색·목록 API — ① 게시판 글쓰기의 `지원사업` 고르기 ② 에이전트가 읽는 기계용 목록.
 *
 * ① GET /api/programs?q=운전자금&pageSize=8 → { items: [{ id, name, category, region, provider }] }
 *    공개 정보만 내려간다(공고 이름·분야·지역·기관). 2글자 미만은 빈 목록 —
 *    타이핑마다 전체를 훑지 않게 하고, 게시판 작성 화면도 2글자부터 부른다.
 *
 * ② GET /api/programs?limit=50&offset=0 → { total, limit, offset, site, items: [...] }
 *    (2026-12-14) llms.txt 가 "API 로 목록을 받아 가라"고 안내하는데 실제로는 검색 전용이라
 *    기계가 쓸 수 있는 목록 경로가 없었다(`/api/stats` 404). 지금 신청 가능한 공고를 마감임박순으로
 *    내려주고, 상세 주소·기간·한도·금리까지 함께 싣는다.
 *    - `limit` 상한 100(한 번에 100건), `offset` 상한 2,000 — 과도한 부하를 막는다.
 *    - 캐시: 브라우저 5분·CDN 1시간(공고는 하루 한 번 바뀐다).
 *    - `include_closed=1` 이면 마감된 공고도 함께(기본은 신청 가능한 것만).
 */
import { NextRequest, NextResponse } from "next/server";
import { filterPrograms, getPrograms, isExpired, statusOf, updatedOn, todayKst } from "@/lib/programs";
import { limitAmount } from "@/lib/limit-amount";
import { isLoanRate } from "@/lib/fact-labels";
import { SITE_URL } from "@/lib/site";
import { corsHeaders, guardRequestBurst } from "@/lib/api-guard";

export const dynamic = "force-dynamic";

/** 목록 응답 상한 — 한 번에 내려가는 건수와 시작 위치 */
const MAX_LIMIT = 100;
const MAX_OFFSET = 2_000;

function clampNumber(value: string | null, fallback: number, min: number, max: number): number {
  const parsed = Number(value ?? "");
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.trunc(parsed), min), max);
}

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const q = (p.get("q") ?? "").trim().slice(0, 60);
  const pageSize = Math.min(Math.max(Number(p.get("pageSize") ?? 8) || 8, 1), 20);

  // 같은 IP 가 1분에 100번 넘게 부르면 막는다 — 게시판 글쓰기의 검색은 250ms 디바운스라 정상 타이핑은 걸리지 않는다
  const limit = guardRequestBurst(req);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "요청이 너무 잦습니다. 잠시 뒤 다시 시도해 주세요", code: "RATE_LIMITED", items: [] },
      {
        status: 429,
        headers: { ...corsHeaders(req), "Retry-After": String(limit.retryAfter), "Cache-Control": "no-store" },
      }
    );
  }

  // ── ① 검색(게시판 글쓰기) — 2글자부터, 최대 20건
  if (q.length >= 2) {
    try {
      const all = await getPrograms();
      const items = filterPrograms(all, { q })
        .slice(0, pageSize)
        .map((program) => ({
          id: program.id,
          name: program.name,
          category: program.category,
          region: program.region,
          provider: program.provider,
        }));
      return NextResponse.json(
        { items },
        {
          // 2026-12-12: 공개 정보(이름·분야·지역·기관)만 내려가므로 CDN·브라우저에 둘 수 있다.
          // 공고는 하루 한 번만 바뀌므로 1시간이면 충분하고, 짧은 캐시는 같은 검색어를 거듭 부르는
          // 자동 트래픽이 매번 테이블을 다시 읽게 만들었다(Supabase 전송량).
          headers: { ...corsHeaders(req), "Cache-Control": "public, max-age=60, s-maxage=3600, stale-while-revalidate=86400" },
        }
      );
    } catch (err) {
      console.error("[api/programs GET]", err);
      return NextResponse.json({ items: [] }, { headers: { "Cache-Control": "no-store" } });
    }
  }

  // ── ② 목록(기계용) — q 없이 부르면 지금 신청 가능한 공고를 마감임박순으로
  const take = clampNumber(p.get("limit"), 20, 1, MAX_LIMIT);
  const offset = clampNumber(p.get("offset"), 0, 0, MAX_OFFSET);
  const includeClosed = ["1", "true", "yes"].includes((p.get("include_closed") ?? "").toLowerCase());
  try {
    const all = await getPrograms();
    const rows = includeClosed ? all : all.filter((program) => !isExpired(program));
    const today = todayKst();
    const items = rows.slice(offset, offset + take).map((program) => {
      const amount = limitAmount(program.guide?.limit_text || program.limit_text || "");
      const rate = (program.guide?.rate_text || program.rate_text || "").trim();
      return {
        id: program.id,
        name: program.name,
        category: program.category ?? null,
        subcategory: program.subcategory ?? null,
        region: program.region ?? null,
        provider: program.provider ?? null,
        agency: program.agency ?? null,
        target: program.target ?? null,
        limitText: amount?.text ?? null,
        // 금리 칸에 지원 비율(이차보전·이자 지원)이 들어 있으면 금리로 부르지 않는다(2026-12-14)
        rateText: rate || null,
        rateKind: rate ? (isLoanRate(rate) ? "loan_rate" : "support_rate") : null,
        applyStart: program.apply_start ?? null,
        applyEnd: program.apply_end ?? null,
        status: statusOf(program, today),
        checkedOn: updatedOn(program, program.guide),
        detailUrl: `${SITE_URL}/programs/${encodeURIComponent(program.id)}`,
        sourceUrl: program.url ?? null,
        attachments: Array.isArray(program.attachments) ? program.attachments.length : 0,
      };
    });
    return NextResponse.json(
      {
        site: SITE_URL,
        notice: "민간 정보 서비스입니다. 접수·자격은 공고 원문과 담당 기관 안내를 따르세요.",
        total: rows.length,
        limit: take,
        offset,
        includeClosed,
        items,
      },
      { headers: { ...corsHeaders(req), "Cache-Control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400" } }
    );
  } catch (err) {
    console.error("[api/programs GET list]", err);
    return NextResponse.json({ error: "목록을 불러오지 못했어요", items: [] }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
