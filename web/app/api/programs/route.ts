/**
 * 지원사업 검색·목록 API — ① 게시판 글쓰기의 `지원사업` 고르기 ② 에이전트가 읽는 기계용 목록.
 *
 * ① GET /api/programs?q=운전자금&pageSize=8 → { items: [{ id, name, category, region, provider, detailUrl, limitText, applyStart, applyEnd, status, hasDocuments }], total, hasMore, pageSize }
 *    공개 정보만 내려간다(공고 이름·분야·지역·기관·상세 주소). 2글자 미만은 빈 목록 —
 *    타이핑마다 전체를 훑지 않게 하고, 게시판 작성 화면도 2글자부터 부른다.
 *    2026-12-22: 기본 8건만 주고 `total`·`hasMore` 가 없어 에이전트가 "마을기업은 8건"으로 잘못 답했다.
 *    전체 개수·다음 페이지 여부를 함께 싣고, `limit` 도 `pageSize` 별칭으로 받는다(최대 20).
 *
 * ② GET /api/programs?limit=50&offset=0 → { total, limit, offset, site, items: [...] }
 *    (2026-12-14) llms.txt 가 "API 로 목록을 받아 가라"고 안내하는데 실제로는 검색 전용이라
 *    기계가 쓸 수 있는 목록 경로가 없었다(`/api/stats` 404). 지금 신청 가능한 공고를 마감임박순으로
 *    내려주고, 상세 주소·기간·한도·금리까지 함께 싣는다.
 *    - `limit` 기본 20·상한 100(한 번에 100건), `offset` 상한 2,000 — 과도한 부하를 막는다.
 *      `pageSize` 는 목록에서도 `limit` 의 별칭이다(2026-12-30 — llms.txt 안내와 실제 동작을 맞춘다).
 *      값이 없거나 0 이면 기본값으로 돌아간다(2026-12-15 — 예전에는 파라미터 없이 부르면 1건만 나갔다).
 *    - 캐시: 브라우저 5분·CDN 1시간(공고는 하루 한 번 바뀐다).
 *    - `include_closed=1` 이면 마감된 공고도 함께(기본은 신청 가능한 것만).
 *      2026-12-16 오후 — 마감 포함 목록도 **신청 가능한 공고 → 마감된 공고** 순서로 내려간다.
 *      카드 순서(마감임박순)를 그대로 쓰면 첫 청크가 전부 마감이라, 화면이 첫 청크만 받고 멈출 때
 *      목록이 0건이 됐다(/programs 실측).
 *
 * 2026-12-16 — 목록을 **매 요청 DB 에서 읽지 않는다**(lib/program-list.ts).
 *  이 라우트가 `force-dynamic` 인 채로 요청마다 공고 337행을 DB 에서 읽고 다시 다듬어(실측 63ms),
 *  캐시가 빈 순간마다 503(error code: 1102 — 무료 플랜 CPU 10ms 초과)이 났다. 지금은 시작할 때 만든
 *  카드 목록에서 잘라 내보내므로 요청 처리에 드는 CPU 가 1ms 아래다. 데이터는 저장소 스냅샷이며,
 *  수집·AI 반영 뒤 재배포에서 갱신된다(docs/isr-cache.md).
 */
import { NextRequest, NextResponse } from "next/server";
import { filterPrograms, statusOf, todayKst } from "@/lib/program-filter";
import { CARD_ITEMS, apiItems, apiTotal } from "@/lib/program-list";
import { SITE_URL } from "@/lib/site";
import { corsHeaders, guardRequestBurst } from "@/lib/api-guard";
import { DEFAULT_LIST_LIMIT, paramInt } from "@/lib/api-params";

export const dynamic = "force-dynamic";

/** 목록 응답 상한 — 한 번에 내려가는 건수와 시작 위치 */
const MAX_LIMIT = 100;
const MAX_OFFSET = 2_000;

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const q = (p.get("q") ?? "").trim().slice(0, 60);
  // 2026-12-22: `limit` 도 검색 결과 건수 별칭으로 받는다(예전에는 pageSize 만 봤다)
  const pageSize = Math.min(Math.max(Number(p.get("pageSize") ?? p.get("limit") ?? 8) || 8, 1), 20);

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

  // ── ① 검색(게시판 글쓰기·AI 에이전트) — 2글자부터, 최대 20건
  if (q.length >= 2) {
    const today = todayKst();
    // 2026-12-19: 검색 응답이 6칸뿐이라 에이전트가 "얼마·언제까지"를 한 번에 읽지 못했다.
    // 목록 응답과 같은 이름으로 한도·상태·마감일·서류 여부를 더한다(기존 칸은 그대로).
    // 2026-12-22: 잘린 목록만 주지 않도록 total·hasMore·pageSize 를 함께 싣는다.
    const all = filterPrograms(CARD_ITEMS, { q });
    const picked = all.slice(0, pageSize);
    const items = picked.map((program) => ({
      id: program.id,
      name: program.name,
      category: program.category,
      region: program.region,
      provider: program.provider,
      // 2026-12-17 — 기계(에이전트)가 검색 결과로 링크를 만들 수 있게 상세 주소를 함께 싣는다.
      // 다른 세 사이트의 검색 응답과 모양을 맞춘다(복지모아 `/api/post/{slug}`).
      detailUrl: `${SITE_URL}/programs/${encodeURIComponent(program.id)}`,
      limitText: program.limit_text || null,
      applyStart: program.apply_start || null,
      applyEnd: program.apply_end || null,
      deadlineTime: program.deadline_time || null,
      status: statusOf(program, today),
      hasDocuments: Boolean(program.hasDocuments),
    }));
    return NextResponse.json(
      { items, total: all.length, hasMore: all.length > picked.length, pageSize },
      {
        // 2026-12-12: 공개 정보(이름·분야·지역·기관)만 내려가므로 CDN·브라우저에 둘 수 있다.
        // 공고는 하루 한 번만 바뀌므로 1시간이면 충분하고, 짧은 캐시는 같은 검색어를 거듭 부르는
        // 자동 트래픽이 매번 테이블을 다시 읽게 만들었다(Supabase 전송량).
        headers: { ...corsHeaders(req), "Cache-Control": "public, max-age=60, s-maxage=3600, stale-while-revalidate=86400" },
      }
    );
  }

  // ── ② 목록(기계용) — q 없이 부르면 지금 신청 가능한 공고를 마감임박순으로
  // 값이 없거나 0·음수면 기본값 — `Number("") === 0` 이라 예전에는 파라미터 없이 부르면 1건만 나갔다(2026-12-15)
  // 2026-12-30: 목록 분기에도 `pageSize` 별칭 — llms.txt 는 "pageSize(별칭 limit)" 라고 안내하는데
  //   예전에는 검색 분기만 pageSize 를 읽어 `?pageSize=50` 이 조용히 기본 20건으로 잘렸다(점검 실측 20행).
  const take = paramInt(p.get("limit") ?? p.get("pageSize"), DEFAULT_LIST_LIMIT, 1, MAX_LIMIT);
  const offset = paramInt(p.get("offset"), 0, 0, MAX_OFFSET);
  const includeClosed = ["1", "true", "yes"].includes((p.get("include_closed") ?? "").toLowerCase());
  try {
    const today = todayKst();
    const items = apiItems(offset, take, includeClosed, today);
    return NextResponse.json(
      {
        site: SITE_URL,
        notice: "민간 정보 서비스입니다. 접수·자격은 공고 원문과 담당 기관 안내를 따르세요.",
        total: apiTotal(includeClosed, today),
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
