/**
 * Worker 진입점 — OpenNext Worker 앞에 **엣지 캐시**를 한 겹 둔다.
 *
 * 왜 (2026-12-04 사용자 지적: "홈 응답이 느리다")
 *  지금은 Cloudflare CDN 이 HTML 을 캐시하지 않는다(response 에 cf-cache-status 가 없다).
 *  모든 방문이 Worker 까지 올라와 R2 에서 HTML 을 읽고(OpenNext 캐시 HIT 라도) 라우팅을 거친다.
 *  그래서 한국에서 처음 여는 화면은 TTFB 가 1초를 넘기기도 한다.
 *  공고·금리는 하루 한 번(수집·재배포)만 바뀌므로, 같은 POP 에서 온 다음 방문은
 *  Cache API 에 담아 둔 HTML 을 바로 돌려주면 된다.
 *
 * 안전 규칙
 *  · GET 문서 요청만, 아래 화이트리스트 경로만 캐시한다. `/admin`·`/api/*`·`/auth/*`·`/mypage`·`/me`
 *    처럼 세션·개인 조건이 걸린 경로는 **절대 캐시하지 않는다**(목록에 없으면 그냥 통과).
 *  · Set-Cookie 가 붙은 응답은 저장하지 않는다.
 *  · 캐시 키에 배포 판(CF_VERSION_METADATA.id)을 넣어, 재배포 뒤에는 새 HTML 을 쓴다 —
 *    "재배포까지 캐시"가 되고, 옛 화면이 계속 나가지 않는다.
 *  · 쿼리스트링은 키에서 뺀다 — 목록 화면은 조건을 브라우저가 읽으므로 같은 HTML 이다.
 *
 * 2026-12-16 — 두 가지를 고쳤다(복지모아 edge-cache.mjs 와 같은 규칙으로 맞춤).
 *  1) **RSC·prefetch 요청을 캐시하지 않는다.** 전에는 `/programs?_rsc=…` 프리페치 요청도 같은 키로
 *     캐시된 **HTML** 을 받아 갔다 — Next 클라이언트가 기대하는 RSC 응답이 아니라 화면 이동이
 *     콘솔 오류로 끝났다(점검에서 `/programs?_rsc=` 500 관측). 이제 문서 요청(text/html)만 캐시한다.
 *  2) **Durable Object 클래스를 엔트리포인트에서 직접 내보낸다.** `export *` 로는 wrangler 가
 *     `DOQueueHandler` 를 찾지 못해("no such Durable Object class is exported from the worker")
 *     배포 로그에 경고가 남고 ISR 재생성 큐가 동작하지 않았다.
 */
import openNextWorker from "./.open-next/worker.js";

// wrangler.jsonc 의 Durable Object 바인딩(NEXT_CACHE_DO_QUEUE — ISR 재생성 큐)은
// 엔트리포인트에서 그 클래스를 내보내야 배포된다. OpenNext 산출물의 것을 그대로 다시 내보낸다.
export { DOQueueHandler } from "./.open-next/worker.js";

/** 캐시해도 되는 공개 경로 — 세션과 무관한 정적 화면만 */
const CACHEABLE: RegExp[] = [
  /^\/$/,
  /^\/programs$/,
  /^\/programs\/[^/]+$/,
  /^\/programs\/[^/]+\/download$/,
  /^\/open$/,
  /^\/funds$/,
  /^\/funds\/[^/]+$/,
  /^\/compare$/,
  /^\/compare\/[^/]+$/,
  /^\/community$/,
  /^\/prepare\/\d{4}$/,
  /^\/about$/,
  /^\/contact$/,
  /^\/privacy$/,
  /^\/terms$/,
  /^\/sitemap\.xml$/,
  /^\/rss\.xml$/,
  /^\/llms\.txt$/,
];

/** 한 시간 — 자료는 수집·재배포 때만 바뀌고, 배포 판이 바뀌면 키도 바뀐다 */
const EDGE_TTL_SECONDS = 3_600;

function isCacheable(request: Request, url: URL): boolean {
  if (request.method !== "GET") return false;
  // 개인·운영 경로는 어떤 경우에도 캐시하지 않는다
  if (/^\/(api|admin|auth|mypage|me)(\/|$)/.test(url.pathname)) return false;
  // RSC·prefetch 는 Next 클라이언트 이동용 응답이라 모양이 다르다 — 그대로 Worker 로 보낸다
  if (
    request.headers.get("RSC") ||
    request.headers.get("Next-Router-Prefetch") ||
    request.headers.get("Next-Router-State-Tree") ||
    url.searchParams.has("_rsc")
  ) {
    return false;
  }
  // 문서 요청만 — JSON·이미지는 각자의 캐시 규칙을 따른다
  const accept = request.headers.get("Accept") || "";
  if (accept && !accept.includes("text/html")) return false;
  return CACHEABLE.some((pattern) => pattern.test(url.pathname));
}

function withHeader(response: Response, name: string, value: string): Response {
  const copy = new Response(response.body, response);
  copy.headers.set(name, value);
  return copy;
}

const edgeCacheWorker = {
  async fetch(request: Request, env: { CF_VERSION_METADATA?: { id?: string } }, ctx: ExecutionContext): Promise<Response> {
    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      return openNextWorker.fetch(request, env, ctx);
    }
    if (!isCacheable(request, url)) {
      return openNextWorker.fetch(request, env, ctx);
    }

    // 캐시 키 — 쿠키·헤더를 빼고 주소와 배포 판만. 판이 바뀌면 새 키라 옛 화면이 나오지 않는다.
    const version = env?.CF_VERSION_METADATA?.id || "local";
    const key = new Request(`https://edge-cache.internal/${version}${url.pathname}`, { method: "GET" });
    const cache = caches.default;

    const hit = await cache.match(key);
    if (hit) return withHeader(hit, "x-edge-cache", "HIT");

    const response = await openNextWorker.fetch(request, env, ctx);
    const type = response.headers.get("content-type") ?? "";
    // 개인화 응답(Set-Cookie)·오류·비HTML 은 캐시하지 않는다
    if (response.status !== 200 || !type.includes("text/html") || response.headers.has("set-cookie")) {
      return response;
    }

    const stored = new Response(response.body, response);
    // Vary 가 남아 있으면 Cache API 가 헤더별로 다른 항목을 찾는다 — 주소로만 나눠 담는다
    stored.headers.delete("vary");
    stored.headers.delete("set-cookie");
    stored.headers.set("Cache-Control", `public, max-age=0, s-maxage=${EDGE_TTL_SECONDS}, stale-while-revalidate=${EDGE_TTL_SECONDS}`);
    ctx.waitUntil(cache.put(key, stored.clone()));
    return withHeader(stored, "x-edge-cache", "MISS");
  },
};

export default edgeCacheWorker;
