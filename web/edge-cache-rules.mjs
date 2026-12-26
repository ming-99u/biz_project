/**
 * 엣지 캐시 **판단 규칙** — 어떤 요청을 캐시해도 되는지, 캐시 키를 어떻게 만드는지.
 *
 * 왜 파일을 나눴나 (2026-12-19, 복지모아 gov `edge-cache-rules.mjs` 포팅)
 *  biz Worker 는 2026-12-16 까지 **RSC(Next 클라이언트 프리페치) 요청을 일부러 캐시에서 뺐다** —
 *  프리페치가 캐시된 HTML 을 받아 화면 이동이 콘솔 오류로 끝났기 때문이다. 그 뒤 복지모아는 "공개 화면의
 *  RSC 응답은 방문자별로 다르지 않다"는 것을 확인하고 RSC 응답 자체를(HTML 이 아니라) 캐시하도록 고쳤고,
 *  Workers CPU 10ms 초과(503)가 사라졌다. biz 는 그 수정이 포팅되지 않아 24시간(12-18~12-19)에
 *  CPU 초과 196건·503 192건이 났고, 실패가 몰린 곳은 `/programs/…/download` 였다.
 *  판단만 순수 함수로 떼어 두면 tests/cpu-1219.test.cjs 가 실제로 확인할 수 있다.
 *
 * 지키는 선
 *  · 공개 화면(PUBLIC_PATH)만. 세션·회원 화면(/admin·/login·/auth·/mypage·/me·/api 쓰기)은 절대 캐시하지 않는다.
 *  · 조건별 주소(`?category=`·`?q=`·`?status=`)는 브라우저가 거르는 같은 HTML 이라 캐시하지 않는다
 *    (HTML 키에 쿼리를 넣으면 쓰레기 키가 늘고, 넣지 않으면 다른 조건의 화면이 나간다).
 *  · Origin 헤더가 붙은 요청(CORS)은 출처별로 답이 달라 캐시하지 않는다.
 *  · Set-Cookie 가 붙은 응답·200 이 아닌 응답은 담지 않는다(worker.ts).
 */

// ── 캐시 대상 ────────────────────────────────────────────────

/** 공개 화면 — 여기 있는 경로만 엣지 캐시 대상 */
export const PUBLIC_PATH = [
  /^\/$/,
  /^\/programs$/,
  /^\/programs\/[^/]+$/,
  /^\/programs\/[^/]+\/download$/,
  /^\/open$/,
  /^\/funds$/,
  /^\/funds\/[^/]+$/,
  /^\/compare$/,
  /^\/compare\/[^/]+$/,
  /^\/prepare\/\d{4}$/,
  /^\/about$/,
  /^\/contact$/,
  /^\/privacy$/,
  /^\/terms$/,
];

/**
 * 개인·회원 화면 — 위 목록에 없지만, 나중에 누가 목록에 더하더라도 여기 있는 경로는 캐시하지 않는다.
 * `/community` 는 글 목록이 공개지만 로그인 상태(글쓰기 버튼·내 글)에 따라 화면이 달라진다 — HTML 만 캐시한다.
 */
export const PRIVATE_PATH = [/^\/admin(\/|$)/, /^\/auth(\/|$)/, /^\/login(\/|$)/, /^\/me(\/|$)/, /^\/mypage(\/|$)/, /^\/api\//];

/** 화면 HTML·RSC 엣지 캐시 유지 시간(초). 공고는 하루 한 번(수집·재배포)만 바뀐다.
 *  2026-12-26: 3600 → 86400 — 교원모아·공공임대모아(86,400)와 맞춘다. 캐시 키에 배포 버전이 들어 있어
 *  배포 때 자동으로 무효화되므로, 1시간 TTL 은 같은 Worker 렌더를 하루 24번 다시 만들 뿐이다. */
export const HTML_TTL = 86400;

/** 공개 데이터 — 주소(정규식)와 캐시 시간(초) */
export const DATA_RULES = [
  { path: /^\/sitemap\.xml$/, ttl: 3600 },
  { path: /^\/llms\.txt$/, ttl: 3600 },
  { path: /^\/rss\.xml$/, ttl: 1800 },
  { path: /^\/robots\.txt$/, ttl: 3600 },
  { path: /^\/api\/stats\/?$/, ttl: 1800 },
];

export function isPublicPath(pathname) {
  return PUBLIC_PATH.some((re) => re.test(pathname));
}

export function isPrivatePath(pathname) {
  return PRIVATE_PATH.some((re) => re.test(pathname));
}

export function dataRule(pathname) {
  return DATA_RULES.find((rule) => (rule.path.test(pathname))) ?? null;
}

/** 캐시해도 되는 응답 모양인가 (HTML·RSC·JSON·XML·평문) */
export function cacheableType(type) {
  return (
    type.includes("text/html") ||
    type.includes("text/x-component") || // Next RSC(프리페치) 응답
    type.includes("application/json") ||
    type.includes("application/xml") ||
    type.includes("application/rss+xml") ||
    type.includes("text/plain")
  );
}

// ── RSC(프리페치) 판별 ───────────────────────────────────────

/** 이 요청이 Next 클라이언트 이동·프리페치(RSC) 요청인가 */
export function isRscRequest(request) {
  const headers = request.headers;
  if (headers.get("RSC") === "1") return true;
  if (headers.get("Next-Router-Prefetch") || headers.get("Next-Router-State-Tree")) return true;
  return (headers.get("Accept") || "").includes("text/x-component");
}

/** 짧은 지문(FNV-1a) — 긴 State-Tree 문자열을 캐시 키에 그대로 넣지 않으려고 */
export function fingerprint(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * 응답을 바꾸는 헤더를 키 하나로 — 프리페치 여부 + 출발 화면(State-Tree).
 * 같은 주소라도 이 둘이 다르면 Next 가 다른 조각을 준다.
 */
export function rscVariant(request) {
  const prefetch = request.headers.get("Next-Router-Prefetch") ? "p" : "n";
  return `${prefetch}:${fingerprint(request.headers.get("Next-Router-State-Tree") || "")}`;
}

// ── 판단 ─────────────────────────────────────────────────────

/**
 * 이 요청의 응답을 엣지에 둘 수 있는가 — 둘 수 있으면 { ttl, kind, variant? } 을 돌려준다.
 * Origin 이 붙은 요청(CORS)은 출처별로 답이 달라 캐시하지 않는다.
 */
export function cacheRule(request, url) {
  if (request.method !== "GET") return null;
  if (request.headers.get("Origin")) return null;
  if (isPrivatePath(url.pathname)) return null;

  // 방문자가 '새로 고침·다시 불러오기'를 요청한 경우는 담지 않는다 (router.refresh 포함)
  const requestCacheControl = (request.headers.get("Cache-Control") || "").toLowerCase();
  if (requestCacheControl.includes("no-cache") || requestCacheControl.includes("no-store")) return null;

  const data = dataRule(url.pathname);
  if (data) return { ttl: data.ttl, kind: "data" };

  if (isRscRequest(request)) {
    if (!isPublicPath(url.pathname)) return null;
    return { ttl: HTML_TTL, kind: "rsc", variant: rscVariant(request) };
  }

  const accept = request.headers.get("Accept") || "";
  // 문서 요청만. 조건별 화면(?category=·?q=·?status=)은 브라우저가 거르는 같은 HTML 이라 캐시하지 않는다
  if (url.search) return null;
  if (!isPublicPath(url.pathname)) return null;
  if (accept && !accept.includes("text/html")) return null;
  return { ttl: HTML_TTL, kind: "html" };
}

/**
 * 캐시 키 주소 — 쿠키·헤더를 빼고 주소와 배포 버전만. 버전이 바뀌면 새 키라 옛 화면이 나가지 않는다.
 * RSC 는 `_rsc`(캐시를 비끼려고 클라이언트가 붙이는 값)를 키에서 빼고, 대신 응답을 가르는 변형을 붙인다.
 */
export function cacheKey(url, rule, version) {
  let search = url.search;
  if (rule.kind === "rsc") {
    const params = new URLSearchParams(url.search);
    params.delete("_rsc");
    search = params.toString() ? `?${params}` : "";
  }
  const tail = rule.variant ? `#${rule.variant}` : "";
  return `https://edge-cache.internal/${version}${url.pathname}${search}${tail}`;
}

/**
 * 필터 주소를 그대로 렌더하는 공개 화면에 붙일 머리표.
 * `/programs?category=금융`·`?q=수산` 은 서버가 거르지 않고 같은 HTML(브라우저가 거른다)이므로,
 * 그 주소가 따로 색인되면 같은 목록이 여러 주소로 중복된다 — 색인에서만 빼고(follow) 링크는 살린다.
 * (복지모아 `/open?cat=` 처리와 같은 결, 2026-12-19)
 */
export function duplicateQueryHeader(url) {
  const publicListing = /^\/(programs|open)\/?$/.test(url.pathname);
  if (!publicListing) return null;
  if (!url.search || url.search === "?") return null;
  return "noindex, follow";
}
