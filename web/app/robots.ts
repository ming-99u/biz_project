import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";
import { AI_CRAWLERS, ALLOW_API_PATHS, DISALLOW_PATTERNS } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  const disallow = [...DISALLOW_PATTERNS];
  // 읽기 전용 GET API 는 연다(2026-12-14) — 더 긴 경로가 이기므로 `/api/programs` 만 뚫리고
  // `/api/auth/`·`/api/account`·게시판 쓰기는 아래 `/api/` 가 계속 막는다.
  const allow = ["/", ...ALLOW_API_PATHS];
  return {
    rules: [
      {
        userAgent: "*",
        allow,
        disallow,
      },
      // AI 검색·에이전트 — 답변에 우리 링크를 달 수 있게 명시적으로 허용한다(2026-12-02)
      {
        userAgent: [...AI_CRAWLERS],
        allow,
        disallow,
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
