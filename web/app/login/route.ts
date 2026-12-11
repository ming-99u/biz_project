import { NextResponse, type NextRequest } from "next/server";
import { loginRedirectPath } from "@/lib/redirects";

/**
 * `/login` → `/auth/login` 영구 이동(301).
 *
 * 로그인 화면은 `/auth/login` 인데 `/login` 으로 들어오는 옛 링크·검색 결과가 404 였다
 * (2026-12-11 점검, 두 뷰포트 모두). callbackUrl 은 그대로 넘긴다.
 */
export function GET(request: NextRequest) {
  const url = new URL(request.url);
  const target = new URL(loginRedirectPath(url.search), url.origin);
  return NextResponse.redirect(target, 301);
}
