import { NextResponse, type NextRequest } from "next/server";

/**
 * `/api/search?q=…` → `/api/programs?q=…` (307).
 *
 * 2026-12-30 통합 점검: 에이전트가 흔히 추측하는 경로가 `/api/search` 인데 여기만 404 였다
 * (`llms.txt` 는 `/api/programs?q=` 만 안내). 같은 검색을 두 이름으로 두면 응답 모양이 두 벌이 되므로,
 * 검색 구현은 `/api/programs` 한 곳에 두고 이 주소는 **주소만 넘긴다**. 검색어·건수·페이지 파라미터는
 * 그대로 넘어가고, 응답 모양도 `/api/programs?q=` 와 같다.
 *
 * 307 은 메서드와 본문을 유지한다(GET 만 받지만 301·308 은 브라우저·에이전트가 영구로 굳혀
 * 나중에 규칙을 바꾸기 어렵다). 캐시는 두지 않는다 — `/api/programs` 가 자기 캐시 헤더를 단다.
 */
export const dynamic = "force-dynamic";

export function GET(req: NextRequest) {
  const target = new URL("/api/programs", req.nextUrl.origin);
  target.search = req.nextUrl.search;
  return NextResponse.redirect(target, 307);
}
