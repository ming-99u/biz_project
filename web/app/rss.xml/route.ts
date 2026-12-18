import { NextResponse } from "next/server";
import { getPrograms, isExpired, periodText, publishedOn, sortPrograms, todayKst, kstDate } from "@/lib/programs";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL, plainTextForLlms } from "@/lib/site";

/**
 * /rss.xml — 네이버 서치어드바이저 등 수집·구독기용. 최근 접수 중 공고 30건.
 * (복지모아 `/rss.xml` 과 같은 자리 — 공고가 새로 올라오면 여기서도 바뀐다)
 *
 * 2026-12-17 — **최신 공개순**으로 30건을 고른다. 예전에는 목록 순서(마감임박순)라서,
 * 오늘 새로 올라온 9건 중 마감이 먼 글은 30건 밖으로 밀렸다(128316·128334). 구독기는
 * "새 공고"를 보려고 읽는 곳이므로 새 글부터 실린다.
 *
 * 2026-12-18 — 정렬·`pubDate` 의 기준을 **해설(공개) 생성일**로 바꿨다.
 *  `updated_at` 은 기업마당의 **원문 수정일**이라, 원문은 11월인데 오늘 공개된 글(128330 12-10·
 *  128312 12-09·128065 11-23·127812 11-18)은 탑30 밖으로 밀렸다. 구독기에서 "새 글"은
 *  우리가 **공개한** 시점이므로 `guide.generated_at`(AI 해설을 써서 공개한 시각)을 먼저 본다.
 *  해설이 없거나 생성일을 못 읽는 글은 지금처럼 원문 수정일로 물러선다.
 */
// 배포 때 만든 XML 을 그대로 — 시간 갱신(ISR) 없음(docs/isr-cache.md)
export const revalidate = false;

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function GET() {
  const programs = await getPrograms().catch(() => []);
  const today = todayKst();
  const items = sortPrograms(programs.filter((p) => !isExpired(p, today)), "latest")
    .map((program) => ({ program, published: publishedOn(program) }))
    // 새 공개(해설 생성일) 우선 — 같으면 원문 수정일, 그것도 같으면 이름순(정렬이 흔들리지 않게)
    .sort((a, b) => (b.published ?? "").localeCompare(a.published ?? "") || a.program.name.localeCompare(b.program.name, "ko"))
    .slice(0, 30);
  const now = new Date().toUTCString();
  const body = items
    .map(({ program: p, published }) => {
      const link = `${SITE_URL}/programs/${encodeURIComponent(p.id)}`;
      const desc = plainTextForLlms(p.summary || p.target || "").slice(0, 300);
      // 날짜는 한국 기준으로 — UTC 문자열을 그대로 자르면 KST 09시 이전 값이 하루 앞당겨진다(2026-12-14)
      const changed = published ?? kstDate(p.updated_at);
      const pub = changed ? new Date(`${changed}T00:00:00+09:00`) : new Date();
      const date = Number.isNaN(pub.getTime()) ? now : pub.toUTCString();
      return `    <item>
      <title>${esc(p.name)}</title>
      <link>${esc(link)}</link>
      <guid isPermaLink="true">${esc(link)}</guid>
      <description>${esc(`${periodText(p)} · ${desc}`)}</description>
      ${p.category ? `<category>${esc(p.category)}</category>` : ""}
      <pubDate>${date}</pubDate>
    </item>`;
    })
    .join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${esc(SITE_NAME)} — 새 소상공인 지원사업</title>
    <link>${SITE_URL}</link>
    <atom:link href="${SITE_URL}/rss.xml" rel="self" type="application/rss+xml" />
    <description>${esc(SITE_DESCRIPTION)}</description>
    <language>ko</language>
    <lastBuildDate>${now}</lastBuildDate>
${body}
  </channel>
</rss>`;
  return new NextResponse(xml, {
    headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "s-maxage=3600, stale-while-revalidate=86400" },
  });
}
