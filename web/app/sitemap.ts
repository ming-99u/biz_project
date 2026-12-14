import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";
import { getPrograms, isExpired, updatedOn } from "@/lib/programs";
import { COMPARE_SLUGS } from "@/lib/compare";
import { FUNDS } from "@/lib/funds";
import { yearHub, yearHubHref } from "@/lib/year-hub";

/** 사이트맵 — 고정 화면 + 접수 중인 공고 상세. 도메인은 NEXT_PUBLIC_SITE_URL 을 따른다. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const fixed: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: `${SITE_URL}/funds`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    ...(() => {
      const prep = yearHub();
      return prep.active
        ? [{ url: `${SITE_URL}${yearHubHref(prep.year)}`, lastModified: now, changeFrequency: "weekly" as const, priority: 0.7 }]
        : [];
    })(),
    // 상품별 페이지 — "혁신성장촉진자금 한도" 같은 상품명 검색이 들어오는 자리 (2026-12-04)
    ...FUNDS.map((fund) => ({
      url: `${SITE_URL}/funds/${fund.id}`,
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    { url: `${SITE_URL}/calculator`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${SITE_URL}/calculator/repay`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/calculator/refinance`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/programs`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    // 지금 신청 가능한 공고 허브 — 검색으로 들어오는 상시 입구 (2026-12-03)
    { url: `${SITE_URL}/open`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${SITE_URL}/compare`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
    ...COMPARE_SLUGS.map((slug) => ({
      url: `${SITE_URL}/compare/${slug}`,
      lastModified: now,
      changeFrequency: "monthly" as const,
      priority: 0.75,
    })),
    { url: `${SITE_URL}/community`, lastModified: now, changeFrequency: "daily", priority: 0.6 },
    { url: `${SITE_URL}/about`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE_URL}/contact`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/terms`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
    { url: `${SITE_URL}/privacy`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
  ];

  try {
    const programs = await getPrograms();
    // 상한(slice 200)을 걷었다(2026-12-08) — 공고가 200건을 넘어서자 새 글이 사이트맵에서 조용히 빠졌다.
    // 마감된 글은 빼고 신청할 수 있는 공고를 **전부** 넣는다(Next 사이트맵 한도 50,000건보다 훨씬 아래).
    // lastmod 는 글마다의 갱신일(원문 수정일·해설 생성일 중 최근)이다 — 전부 같은 날짜면 검색이
    // "오늘 새로 바뀐 글"을 가려내지 못한다(2026-12-09 통합 점검).
    const details: MetadataRoute.Sitemap = programs
      .filter((program) => !isExpired(program))
      .map((program) => {
        const changed = updatedOn(program, program.guide);
        return {
          url: `${SITE_URL}/programs/${encodeURIComponent(program.id)}`,
          // lastmod 는 **날짜**다 — 화면의 '최종 확인일'(한국 기준)과 같은 날짜가 나가게 UTC 00:00 으로 적는다.
          // (예전에는 `T00:00:00+09:00` 을 썼는데 사이트맵에는 전날 15:00Z 로 찍혀 날짜가 하루 앞서 보였다 — 2026-12-14)
          lastModified: changed ? new Date(`${changed}T00:00:00Z`) : now,
          changeFrequency: "weekly" as const,
          priority: 0.6,
        };
      });
    return [...fixed, ...details];
  } catch {
    return fixed;
  }
}
