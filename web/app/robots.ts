import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // 개인·운영 화면과 중복 화면은 색인하지 않는다 (서식 다운로드는 페이지 메타에서 noindex)
        disallow: ["/api/", "/mypage", "/admin", "/auth/"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
