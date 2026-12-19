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
 *  · GET 문서 요청만, 공개 경로만 캐시한다. `/admin`·`/api/*`·`/auth/*`·`/login`·`/mypage`·`/me`
 *    처럼 세션·개인 조건이 걸린 경로는 **절대 캐시하지 않는다**(목록에 없으면 그냥 통과).
 *  · Set-Cookie 가 붙은 응답은 저장하지 않는다.
 *  · 캐시 키에 배포 판(CF_VERSION_METADATA.id)을 넣어, 재배포 뒤에는 새 HTML 을 쓴다.
 *  · 조건별 주소(?category=·?q=·?status=)는 HTML 을 캐시하지 않는다 — 브라우저가 거르는 같은 화면이다.
 *
 * 2026-12-16 — 두 가지를 고쳤다(복지모아 edge-cache.mjs 와 같은 규칙으로 맞춤).
 *  1) **RSC·prefetch 요청을 캐시하지 않는다.** 전에는 `/programs?_rsc=…` 프리페치 요청도 같은 키로
 *     캐시된 **HTML** 을 받아 갔다 — Next 클라이언트가 기대하는 RSC 응답이 아니라 화면 이동이
 *     콘솔 오류로 끝났다(점검에서 `/programs?_rsc=` 500 관측). 이제 문서 요청(text/html)만 캐시한다.
 *  2) **Durable Object 클래스를 엔트리포인트에서 직접 내보낸다.** `export *` 로는 wrangler 가
 *     `DOQueueHandler` 를 찾지 못해("no such Durable Object class is exported from the worker")
 *     배포 로그에 경고가 남고 ISR 재생성 큐가 동작하지 않았다.
 *
 * 2026-12-19 — **공개 RSC 응답도 엣지 캐시**(복지모아 12-18 수정 포팅).
 *  전에는 프리페치를 통째로 캐시에서 뺐는데, 복지모아는 "공개 화면의 RSC 응답은 방문자별로 다르지 않다"를
 *  확인하고 RSC 응답 자체를 캐시해 CPU 503 을 없앴다. biz 는 그 수정이 없어 24시간(12-18~12-19)에
 *  CPU 초과 196건·503 192건이 났고 실패가 `/programs/…/download`(요청 때 그려지는 옛 공고)에 몰렸다.
 *  이제 공개 화면의 RSC 는 HTML 과 같은 TTL 로 담고, 키에 프리페치 여부·State-Tree 지문을 넣어
 *  서로 다른 조각이 섞이지 않게 한다. 판단은 `edge-cache-rules.mjs`(테스트가 직접 부른다).
 *  필터 주소(`?category=`·`?q=`)에는 `X-Robots-Tag: noindex, follow` 를 붙인다(중복 색인 방지).
 */
import openNextWorker from "./.open-next/worker.js";
import { cacheKey, cacheRule, cacheableType, duplicateQueryHeader } from "./edge-cache-rules.mjs";

// wrangler.jsonc 의 Durable Object 바인딩(NEXT_CACHE_DO_QUEUE — ISR 재생성 큐)은
// 엔트리포인트에서 그 클래스를 내보내야 배포된다. OpenNext 산출물의 것을 그대로 다시 내보낸다.
export { DOQueueHandler } from "./.open-next/worker.js";

const edgeCacheWorker = {
  async fetch(request: Request, env: { CF_VERSION_METADATA?: { id?: string } }, ctx: ExecutionContext): Promise<Response> {
    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      return openNextWorker.fetch(request, env, ctx);
    }

    /** 필터 주소는 같은 내용이 여러 주소로 색인되지 않게 noindex 를 붙인다(색인에서만 빼고 링크는 따라가게) */
    const noindex = duplicateQueryHeader(url);
    const withNoindex = (response: Response): Response => {
      if (!noindex) return response;
      try {
        const copy = new Response(response.body, response);
        copy.headers.set("X-Robots-Tag", noindex);
        return copy;
      } catch {
        return response;
      }
    };

    const rule = cacheRule(request, url);
    if (!rule) {
      return withNoindex(await openNextWorker.fetch(request, env, ctx));
    }

    // 캐시 키 — 쿠키·헤더를 빼고 주소·배포 판·(RSC 면)변형만. 판이 바뀌면 새 키라 옛 화면이 나가지 않는다.
    const version = env?.CF_VERSION_METADATA?.id || "local";
    const key = new Request(cacheKey(url, rule, version), { method: "GET" });
    const cache = caches.default;

    const hit = await cache.match(key);
    if (hit) {
      const res = new Response(hit.body, hit);
      res.headers.set("x-edge-cache", "HIT");
      return withNoindex(res);
    }

    const response = await openNextWorker.fetch(request, env, ctx);
    const type = response.headers.get("content-type") ?? "";
    // 개인화 응답(Set-Cookie)·오류·캐시하면 안 되는 모양은 캐시하지 않는다
    if (response.status !== 200 || !cacheableType(type) || response.headers.has("set-cookie")) {
      return withNoindex(response);
    }

    const headers = new Headers(response.headers);
    // 브라우저는 5분(데이터는 1분), 엣지는 TTL. 그 사이 요청은 Worker 를 아예 부르지 않는다.
    const browserTtl = rule.kind === "data" ? 60 : 300;
    headers.set("Cache-Control", `public, max-age=${browserTtl}, s-maxage=${rule.ttl}, stale-while-revalidate=86400`);
    // Vary 가 남아 있으면 Cache API 가 헤더별로 다른 항목을 찾는다 — 응답을 가르는 값은 이미 키에 넣었다
    headers.delete("Vary");
    headers.set("x-edge-cache", "MISS");
    const out = new Response(response.body, { status: response.status, headers });
    ctx.waitUntil(cache.put(key, out.clone()));
    return withNoindex(out);
  },
};

export default edgeCacheWorker;
