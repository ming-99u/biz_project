import type { Metadata } from "next";
import Link from "next/link";
import { facets, getPrograms, isExpired, needsNoticeCheck, todayKst } from "@/lib/programs";
import { listBlurb } from "@/lib/blurb";
import ProgramsBrowser, { type ProgramCardItem } from "@/components/ProgramsBrowser";
import { SITE_NAME, SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "지원사업 공고 — 소상공인·중소기업 자금 공고 모음",
  description:
    "기업마당(중소벤처기업부) 공개 데이터로 모은 소상공인·중소기업 지원사업 공고를 분야·지역·상태로 찾아보세요. 신청 기간과 원문 링크를 함께 보여 드립니다.",
  alternates: { canonical: "/programs" },
  openGraph: {
    title: "지원사업 공고 — 소상공인·중소기업 자금 공고 모음",
    description: "기업마당 공개 데이터로 모은 소상공인·중소기업 지원사업 공고를 분야·지역·상태로 찾아보세요.",
    url: `${SITE_URL}/programs`,
    siteName: SITE_NAME,
    locale: "ko_KR",
  },
  twitter: {
    card: "summary_large_image",
    title: "지원사업 공고 — 소상공인·중소기업 자금 공고 모음",
    description: "기업마당 공개 데이터로 모은 지원사업 공고를 분야·지역·상태로 찾아보세요.",
  },
};

// 배포 때 만든 HTML 을 그대로 보낸다(시간 갱신 없음, docs/isr-cache.md).
// 조건(`?q=&region=&status=&category=`)은 서버가 읽지 않는다 — 브라우저가 읽어 거른다(components/ProgramsBrowser.tsx).
export const revalidate = false;

/** 목록 카드가 그리는 값만 브라우저로 보낸다 — 상세용 필드(첨부 본문·해설 전문)는 싣지 않는다 */
export default async function ProgramsPage() {
  const all = await getPrograms();
  const today = todayKst();
  // 마감된 공고는 기본 목록에서 빠진다(components/ProgramsBrowser.tsx 의 filterPrograms) —
  // 소개 문단이 "152건"이라고 하는데 목록은 "146건"이라 숫자가 어긋나 보이던 문제(2026-12-04).
  // 같은 기준(오늘 날짜·DB 상태)으로 센 값을 함께 적어 두 숫자가 설명되게 한다.
  const expired = all.filter((program) => isExpired(program, today)).length;
  const live = all.length - expired;
  const items: ProgramCardItem[] = all.map((program) => ({
    id: program.id,
    name: program.name,
    category: program.category,
    region: program.region,
    provider: program.provider,
    agency: program.agency,
    summary: program.summary,
    // 카드 소개문은 따로 다듬는다 — 원문 요약의 상투구·줄바꿈이 그대로 나가던 자리(2026-12-15).
    // `summary` 는 검색(lib/program-filter.ts)이 쓰므로 전문을 그대로 넘긴다.
    blurb: listBlurb({
      name: program.name,
      summary: program.summary,
      headline: program.guide?.headline,
      attachmentSummary: program.guide?.attachment_summary || program.attachment_summary,
    }),
    apply_start: program.apply_start,
    apply_end: program.apply_end,
    hashtags: program.hashtags,
    views: program.views,
    // 마감 판정의 이중 방어 — 날짜뿐 아니라 DB 상태도 카드로 넘긴다
    status: program.status,
    updated_at: program.updated_at,
    limit_text: program.limit_text || program.guide?.limit_text || "",
    hasDocuments: Boolean(program.documents?.length || program.guide?.documents?.length),
    // 금액·기간·문서를 못 뽑은 공고 — 카드에 '확인 필요' (2026-12-10)
    needsCheck: needsNoticeCheck(program),
  }));
  const { categories, regions } = facets(items);

  return (
    <div className="shell py-10">
      <p className="eyebrow">지원사업 공고</p>
      <h1 className="mt-2 text-[clamp(1.6rem,3.4vw,2.1rem)] font-extrabold tracking-[-0.04em]">
        지금 접수 중인 공고
      </h1>
      <p className="lead mt-3">
        기업마당 공개 API 에서 받은 공고 {all.length}건 가운데 마감된 {expired}건을 빼고 {live}건을 보여 드립니다. 지금 신청할 수 있는 것만 한눈에 보려면{" "}
        <Link href="/open" className="font-bold text-[var(--accent-dark)] underline">지금 신청 가능한 공고 총정리</Link>, 조건이 맞는지와 얼마를
        빌릴 수 있는지는 <Link href="/me" className="font-bold text-[var(--accent-dark)] underline">자가진단</Link>으로 확인하세요.
      </p>

      {/* 검색 · 필터 · 목록 — `?q=`·`?category=`·`?region=`·`?status=` 로 정해지는 부분은 브라우저가 고른다 */}
      <ProgramsBrowser items={items} categories={categories} regions={regions} today={today} />

      {/* 목록 광고는 4번째 카드 뒤 인피드로 옮겼다(2026-12-04) — 목록 끝 광고는 거의 보이지 않았다.
          components/ProgramsBrowser.tsx 가 LIST_AD_AFTER 자리에 그린다 */}

      <p className="mt-6 text-[12px] leading-relaxed text-[var(--text-subtle)]">
        출처: 기업마당(중소벤처기업부) 지원사업정보 공개 API · 마감된 공고는 제공되지 않습니다 · 공고 원문과 첨부는 각 공고의 원문 링크에서 확인하세요.
      </p>
    </div>
  );
}
