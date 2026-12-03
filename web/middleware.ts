import { NextResponse, type NextRequest } from "next/server";

/**
 * 조회 조건이 붙은 목록 주소를 **조건 없는 정적 페이지로 다시 쓴다**(rewrite).
 *
 * 왜 (2026-12-04)
 *  - `/programs`·`/open` 은 서버가 `searchParams` 를 읽지 않는다 — 조건은 브라우저가 읽어 거른다
 *    (`components/ProgramsBrowser.tsx`). 그래서 어떤 조건이든 배포 때 만든 HTML 하나면 된다.
 *  - 그런데 캐시 키가 주소 그대로라 `?q=…&region=…&status=…` 조합마다 새 항목이 생기고, 처음 보는
 *    조합은 서버가 목록(공고 150여 건)을 다시 그린다. Cloudflare Workers 무료 플랜은 요청당 CPU 10ms 라
 *    그 렌더가 그대로 `Worker exceeded CPU time limit`(503)이 된다.
 *    실제로 Anthropic(클로드) 크롤러가 조건 URL 을 5초에 하나씩 24시간 넘게 훑어
 *    하루 2만 건 넘게 503 이 났다(2026-12-04 Workers 관측 로그).
 *  - 조건을 떼고 다시 쓰면 모든 조합이 이미 만들어 둔 정적 HTML 을 함께 쓴다(200, 캐시 HIT).
 *
 * 브라우저 주소창은 그대로다 — 리라이트는 서버 안에서만 일어나므로 화면은 예전처럼 조건을 읽는다.
 * 조건을 서버에서 읽는 화면(`/me`, `/admin`, `/mypage`, `/auth/*`)은 여기에 넣지 않는다.
 */
const STATIC_LIST_PATHS = ["/programs", "/open", "/funds", "/compare", "/community"];

export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (!search) return;

  const bare = pathname.length > 1 && pathname.endsWith("/") ? pathname.replace(/\/+$/, "") : pathname;
  if (!STATIC_LIST_PATHS.includes(bare)) return;

  const url = request.nextUrl.clone();
  url.search = "";
  return NextResponse.rewrite(url);
}

export const config = {
  // 목록·허브 화면만 — 상세(`/programs/[id]`)·계산기·개인 화면은 건드리지 않는다
  matcher: ["/programs", "/open", "/funds", "/compare", "/community"],
};
