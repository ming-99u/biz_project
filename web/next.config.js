/** @type {import('next').NextConfig} */

/**
 * 모든 응답에 붙는 보안 헤더.
 *  - X-Frame-Options: DENY — 다른 사이트가 화면을 iframe 에 넣어 클릭을 가로채지 못하게
 *  - X-Content-Type-Options: nosniff — 브라우저가 Content-Type 을 무시하고 해석하지 않게
 *  - Referrer-Policy — 바깥으로 나갈 때 경로·검색어는 빼고 출처만
 *  - Permissions-Policy — 쓰지 않는 기기 기능은 끈다
 */
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-DNS-Prefetch-Control", value: "on" },
];

/** 자가진단·계산기처럼 조건을 입력하는 화면은 어디에도 저장하지 않는다 (공용 기기에서 앞사람 조건이 남지 않게) */
const noStore = [{ key: "Cache-Control", value: "private, no-store, max-age=0, must-revalidate" }];

/**
 * 공개 화면의 CDN 캐시 — 하루(86,400초). 공고·금리는 수집·재배포 때만 바뀐다.
 * worker.ts 의 엣지 캐시와 같은 규칙이고, Cloudflare Cache Rule 을 켜 두었을 때도 같은 값이 쓰인다.
 * 개인·운영 경로(`/admin`·`/api`·`/auth`·`/mypage`·`/me`·계산기)는 아래 noStore 가 덮어쓴다.
 */
const publicCache = [{ key: "Cache-Control", value: "public, max-age=0, s-maxage=86400, stale-while-revalidate=86400" }];
const PUBLIC_PATHS = [
  "/",
  "/programs",
  "/programs/:id",
  "/programs/:id/download",
  "/open",
  "/funds",
  "/funds/:slug",
  "/compare",
  "/compare/:slug",
  "/community",
  "/prepare/:year",
  "/about",
  "/contact",
  "/privacy",
  "/terms",
];
const PERSONAL_PATHS = ["/me", "/me/:path*", "/calculator/:path*"];

/**
 * 검색엔진·AI 에이전트가 반복해서 가져가는 목록 파일 — 화면과 같은 기준(하루 한 번 바뀜)으로 CDN 에 둔다.
 * 2026-12-12: 이 세 경로에 캐시 머리표가 없어(`public, max-age=0, must-revalidate`) 크롤러가 올 때마다
 * Worker 가 다시 그렸다. 사이트맵·RSS·llms.txt 는 검색 유입이 늘면 가장 먼저 반복 요청이 붙는 파일이다.
 */
const CRAWLER_PATHS = ["/sitemap.xml", "/rss.xml", "/llms.txt"];

/**
 * 공개 읽기 API 의 CORS — 허용 출처는 요청 Origin 을 보고 응답 코드(lib/api-guard.ts)가 정한다.
 * 여기서는 프리플라이트에 필요한 메서드·헤더만 알려 준다 — `Access-Control-Allow-Origin: *` 는
 * 어느 사이트든 목록 JSON 을 읽어 갈 수 있어 처음부터 두지 않는다.
 */
const publicCors = [
  { key: "Access-Control-Allow-Methods", value: "GET,OPTIONS" },
  { key: "Access-Control-Allow-Headers", value: "Content-Type" },
];

/**
 * 배포 판 — 엣지 캐시(worker.ts)가 이 값으로 키를 나눈다.
 * 재배포하면 값이 바뀌므로 옛 HTML 이 계속 나가지 않고, 새 배포 전까지는 캐시가 유지된다.
 */
const BUILD_ID = process.env.GITHUB_SHA || process.env.CF_PAGES_COMMIT_SHA || "local";

const nextConfig = {
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  reactStrictMode: true,
  generateBuildId: async () => BUILD_ID,
  /**
   * 옛·외부 링크 정리 — `/latest` 는 복지모아·교원모아의 목록 이름이지만 비즈모아에는 없다.
   * 검색·에이전트가 옛 주소로 들어와 404 를 받지 않게 최신 공고 목록(`/programs`)으로 301 한다(2026-12-07).
   */
  async redirects() {
    return [
      { source: "/latest", destination: "/programs", statusCode: 301 },
      { source: "/latest/:path*", destination: "/programs", statusCode: 301 },
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: [...securityHeaders, { key: "x-build-id", value: BUILD_ID }] },
      ...PUBLIC_PATHS.map((source) => ({ source, headers: publicCache })),
      ...CRAWLER_PATHS.map((source) => ({ source, headers: publicCache })),
      { source: "/api/:route(programs|post)/:path*", headers: publicCors },
      ...PERSONAL_PATHS.map((source) => ({ source, headers: noStore })),
    ];
  },
};

module.exports = nextConfig;
