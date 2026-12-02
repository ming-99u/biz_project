import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";
import { AI_CRAWLERS, DISALLOW_PATTERNS } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  const disallow = [...DISALLOW_PATTERNS];
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow,
      },
      // AI 검색·에이전트 — 답변에 우리 링크를 달 수 있게 명시적으로 허용한다(2026-12-02)
      {
        userAgent: [...AI_CRAWLERS],
        allow: "/",
        disallow,
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
