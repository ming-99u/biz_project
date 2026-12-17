import { NextResponse } from "next/server";
import { programStats } from "@/lib/stats";
import { SITE_URL } from "@/lib/site";
import { corsHeaders, guardRequestBurst } from "@/lib/api-guard";

/**
 * `/api/stats` — 분야·지역·상태별 공고 수 (2026-12-17).
 *
 * 2026-12-17 4개 사이트 통합 점검: 복지모아·교원모아·공공임대모아는 200 인데 biz 만 404 였다.
 * 에이전트가 사이트마다 다른 방법으로 건수를 세지 않도록 같은 자리에 같은 모양으로 둔다.
 *
 * 목록과 같은 카드 목록(lib/stats.ts)을 세므로 DB 를 다시 읽지 않고, 요청 CPU 는 1ms 아래다.
 * 마감 판정이 오늘 날짜에 달려 있어 `force-dynamic` — 대신 CDN 에 5분 둔다(공고는 하루 한 번 바뀐다).
 */
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const limit = guardRequestBurst(req);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "요청이 너무 잦습니다. 잠시 뒤 다시 시도해 주세요", code: "RATE_LIMITED" },
      { status: 429, headers: { ...corsHeaders(req), "Retry-After": String(limit.retryAfter), "Cache-Control": "no-store" } },
    );
  }
  try {
    return NextResponse.json(
      {
        site: SITE_URL,
        notice: "민간 정보 서비스입니다. 접수·자격은 공고 원문과 담당 기관 안내를 따르세요.",
        ...programStats(),
      },
      { headers: { ...corsHeaders(req), "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=3600" } },
    );
  } catch (err) {
    console.error("[api/stats GET]", err);
    return NextResponse.json({ error: "통계를 불러오지 못했어요" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
