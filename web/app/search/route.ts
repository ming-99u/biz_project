import { NextResponse, type NextRequest } from "next/server";
import { searchRedirectPath } from "@/lib/redirects";

/**
 * `/search` → `/?q=` 영구 이동(301).
 *
 * 비즈모아는 검색을 홈에서 한다(`/?q=`). `/search` 로 들어오는 옛 링크·에이전트 호출이 404 였다
 * (2026-12-11 점검). q 만 넘기고 나머지 조건은 버린다.
 */
export function GET(request: NextRequest) {
  const url = new URL(request.url);
  const target = new URL(searchRedirectPath(url.search), url.origin);
  return NextResponse.redirect(target, 301);
}
