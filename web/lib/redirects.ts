/**
 * 옛 주소 → 지금 주소 — 2026-12-11 점검.
 *
 *  · `/login`  — 비즈모아의 로그인 화면은 `/auth/login` 인데, 옛 링크·검색 결과·외부 안내가
 *               `/login` 으로 들어와 404 를 받았다(색인 유입 손실).
 *  · `/search` — 검색은 홈에서 `/?q=` 로 한다. 복지모아와 같은 규칙으로 301 한다.
 *
 * 판단은 이 파일(순수 함수)이 하고, 라우트(`app/login/route.ts`·`app/search/route.ts`)는
 * 결과를 301 로 돌려주기만 한다 — 규칙을 테스트에서 그대로 확인할 수 있게.
 */

/** "/search?q=운전자금&page=2" → "/?q=운전자금" · 검색어가 없으면 "/" */
export function searchRedirectPath(search: string): string {
  const raw = String(search ?? "");
  const params = new URLSearchParams(raw.startsWith("?") ? raw.slice(1) : raw);
  const q = (params.get("q") ?? "").trim();
  return q ? `/?q=${encodeURIComponent(q)}` : "/";
}

/**
 * "/login?callbackUrl=/mypage" → "/auth/login?callbackUrl=%2Fmypage"
 * 로그인 뒤 돌아갈 곳(callbackUrl)은 그대로 넘긴다 — 로그인 링크에서 가장 중요한 값이다.
 */
export function loginRedirectPath(search: string): string {
  const raw = String(search ?? "");
  const params = new URLSearchParams(raw.startsWith("?") ? raw.slice(1) : raw);
  const callback = (params.get("callbackUrl") ?? params.get("callbackURL") ?? "").trim();
  return callback ? `/auth/login?callbackUrl=${encodeURIComponent(callback)}` : "/auth/login";
}
