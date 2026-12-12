/**
 * 지원사업 검색 API — 게시판 글쓰기의 `지원사업` 고르기(후기 쓸 때 어느 공고인지).
 *
 * GET /api/programs?q=운전자금&pageSize=8 → { items: [{ id, name, category, region, provider }] }
 *
 * 공개 정보만 내려간다(공고 이름·분야·지역·기관). 2글자 미만은 빈 목록 —
 * 타이핑마다 전체를 훑지 않게 하고, 게시판 작성 화면도 2글자부터 부른다.
 */
import { NextRequest, NextResponse } from "next/server";
import { filterPrograms, getPrograms } from "@/lib/programs";
import { corsHeaders, guardRequestBurst } from "@/lib/api-guard";

export const dynamic = "force-dynamic";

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

  if (q.length < 2) return NextResponse.json({ items: [] }, { headers: { ...corsHeaders(req), "Cache-Control": "no-store" } });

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
