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
const PERSONAL_PATHS = ["/me", "/me/:path*", "/calculator/:path*"];

/**
 * 공개 읽기 API 의 CORS — 허용 출처는 요청 Origin 을 보고 응답 코드(lib/api-guard.ts)가 정한다.
 * 여기서는 프리플라이트에 필요한 메서드·헤더만 알려 준다 — `Access-Control-Allow-Origin: *` 는
 * 어느 사이트든 목록 JSON 을 읽어 갈 수 있어 처음부터 두지 않는다.
 */
const publicCors = [
  { key: "Access-Control-Allow-Methods", value: "GET,OPTIONS" },
  { key: "Access-Control-Allow-Headers", value: "Content-Type" },
];

const nextConfig = {
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  reactStrictMode: true,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/api/:route(programs|post)/:path*", headers: publicCors },
      ...PERSONAL_PATHS.map((source) => ({ source, headers: noStore })),
    ];
  },
};

module.exports = nextConfig;
