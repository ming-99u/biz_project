import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";
import doQueue from "@opennextjs/cloudflare/overrides/queue/do-queue";

/**
 * ISR 재생성은 요청 밖에서 한다 — 무료 플랜 CPU 10ms 를 넘겨 503(1102) 이 나는 것을 막는다.
 * (복지알리미에서 2026-11-25 같은 문제로 같은 구성을 썼다)
 * 바인딩은 wrangler.jsonc 의 NEXT_CACHE_DO_QUEUE / NEXT_INC_CACHE_R2_BUCKET.
 */
export default defineCloudflareConfig({
  incrementalCache: r2IncrementalCache,
  queue: doQueue,
});
