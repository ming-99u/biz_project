/**
 * 공개 목록 API 방어 — CORS 출처 제한 + 연속 조회 차단.
 *
 * 왜 필요한가
 *  - 이 사이트는 공개 읽기 API 에 CORS 헤더를 따로 두지 않았지만, 앞으로 붙일 때
 *    `Access-Control-Allow-Origin: *` 로 열어 두면 어느 사이트든 브라우저에서 우리 JSON 을
 *    그대로 읽어 갈 수 있다. 처음부터 이 사이트 출처만 허용한다.
 *  - 지원사업 검색(`/api/programs?q=…`)은 한 번에 20건까지만 내려가지만, 같은 IP 가 짧은
 *    시간에 계속 부르면 Workers CPU 를 그대로 쓴다.
 *
 * 정한 선
 *  - CORS: 이 사이트 자체 출처(운영 도메인·Cloudflare 미리보기 Worker)와 개발 중 로컬 주소에서
 *    온 요청에만 `Access-Control-Allow-Origin` 을 요청한 값 그대로 돌려준다. 그 밖의 오리진에는
 *    헤더 자체를 붙이지 않으므로 브라우저가 응답을 읽지 못한다. 모든 응답에 `Vary: Origin` 을
 *    붙여 CDN·브라우저 캐시가 출처별로 갈리게 한다.
 *  - 연속 조회: 같은 IP 가 1분에 100번 넘게 부르면 429(`Retry-After: 60`). 게시판 글쓰기의
 *    지원사업 고르기는 250ms 쉬고 한 번만 부르므로(분당 최대 240회 이론값) 정상 타이핑은
 *    걸리지 않고, 스크립트가 반복 호출하는 패턴만 걸린다.
 *  - 세는 곳: Worker 인스턴스 메모리(모듈 전역 Map). 무료 플랜의 CPU·저장소를 쓰지 않는다.
 *    인스턴스마다 따로 세므로 요청이 여러 인스턴스로 나뉘면 실제 허용량은 그만큼 커진다 —
 *    정확한 차단보다 값싼 완충이 목적이다.
 */

/** 헤더만 읽으면 되는 최소 타입 — NextRequest·Request 둘 다 그대로 들어온다 */
export type HeaderReader = { headers: { get(name: string): string | null } };

/**
 * 이 사이트 자체 출처 — 운영 도메인 + Cloudflare Worker 주소.
 * 도메인을 바꾸면 lib/site.ts 와 함께 이 목록도 고친다(배포 환경변수 NEXT_PUBLIC_SITE_URL 이
 * 설정돼 있으면 그 출처는 아래 allowedOrigins 가 자동으로 더한다).
 */
const SITE_ORIGINS = [
  "https://biz.mmooaa.com",
  "https://biz-project.bokji-alimi.workers.dev",
  "https://biz-project-preview.bokji-alimi.workers.dev",
];

/** 1분에 허용하는 목록 API 요청 수 */
export const MAX_QUERY_REQUESTS = 100;
/** IP 버킷 상한 — 넘으면 통째로 비운다(메모리가 무한히 늘지 않게) */
const MAX_BUCKETS = 5_000;
const WINDOW_MS = 60_000;

export type RateLimitResult = { ok: true } | { ok: false; retryAfter: number };

type Bucket = { times: number[]; offsets: number[] };
const buckets = new Map<string, Bucket>();

let allowedCache: Set<string> | null = null;

function toOrigin(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null; // 잘못된 값은 무시한다 — 설정 실수로 전부 막히지 않게
  }
}

function allowedOrigins(): Set<string> {
  if (!allowedCache) {
    const set = new Set(SITE_ORIGINS);
    for (const raw of [process.env.NEXT_PUBLIC_SITE_URL, process.env.NEXT_PUBLIC_URL]) {
      const origin = toOrigin(raw);
      if (origin) set.add(origin);
    }
    allowedCache = set;
  }
  return allowedCache;
}

function isLocalOrigin(origin: string): boolean {
  try {
    const { protocol, hostname } = new URL(origin);
    if (protocol !== "http:") return false;
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
  } catch {
    return false;
  }
}

/** 이 출처에서 온 요청에 응답을 읽게 해 줄 것인가 */
export function isAllowedOrigin(origin: string | null | undefined): boolean {
  if (!origin || origin === "null") return false; // file://·샌드박스 iframe
  if (allowedOrigins().has(origin)) return true;
  // 개발(npm run dev)에서만 로컬 주소 허용 — 배포 빌드는 NODE_ENV=production 이다
  return process.env.NODE_ENV !== "production" && isLocalOrigin(origin);
}

/**
 * 공개 API 응답에 붙일 CORS 헤더.
 * 허용 출처일 때만 `Access-Control-Allow-Origin` 이 들어가고, 늘 `Vary: Origin` 이 붙는다.
 */
export function corsHeaders(req: HeaderReader): Record<string, string> {
  const origin = req.headers.get("origin");
  const headers: Record<string, string> = { Vary: "Origin" };
  if (origin && isAllowedOrigin(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

/** 요청자 IP — Cloudflare 가 붙여 주는 값을 먼저 본다(프록시 뒤에서도 실제 방문자) */
export function clientIp(req: HeaderReader): string {
  const cf = req.headers.get("cf-connecting-ip");
  if (cf && cf.trim()) return cf.trim();
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const real = req.headers.get("x-real-ip");
  if (real && real.trim()) return real.trim();
  return "unknown";
}

function prune(bucket: Bucket, now: number): void {
  while (bucket.times.length > 0 && now - bucket.times[0] >= WINDOW_MS) {
    bucket.times.shift();
    bucket.offsets.shift();
  }
}

function retryAfterSeconds(bucket: Bucket, now: number): number {
  if (bucket.times.length === 0) return 60;
  const remaining = WINDOW_MS - (now - bucket.times[0]);
  return Math.min(60, Math.max(1, Math.ceil(remaining / 1000)));
}

/** 창 안의 기록을 보고 한도를 넘으면 막고, 아니면 이번 요청을 기록한다 */
function take(key: string, offset: number, now: number, maxRequests: number, maxDepth: number): RateLimitResult {
  if (buckets.size > MAX_BUCKETS) buckets.clear();
  const bucket = buckets.get(key) ?? { times: [], offsets: [] };
  buckets.set(key, bucket);
  prune(bucket, now);
  const depth = bucket.offsets.reduce((sum, value) => sum + value, 0);
  if (bucket.times.length >= maxRequests || (maxDepth > 0 && depth + offset > maxDepth)) {
    return { ok: false, retryAfter: retryAfterSeconds(bucket, now) };
  }
  bucket.times.push(now);
  bucket.offsets.push(offset);
  return { ok: true };
}

/** offset 없이 q 로만 찾는 목록 API — 같은 IP 의 1분 요청 수만 센다 */
export function guardRequestBurst(
  req: HeaderReader,
  maxPerMinute: number = MAX_QUERY_REQUESTS,
  now: number = Date.now()
): RateLimitResult {
  return take(clientIp(req), 0, now, maxPerMinute, 0);
}

/** 테스트용 — 모아 둔 카운터와 출처 캐시를 비운다 */
export function resetApiGuardForTests(): void {
  buckets.clear();
  allowedCache = null;
}
