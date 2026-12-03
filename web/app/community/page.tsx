/**
 * 회원 후기·꿀팁 & 건의 게시판 (/community).
 *
 * 첫 그림은 서버가 그려 둔다 — 검색 유입과 첫 화면 속도 때문.
 * 2026-11-30 부터 글·댓글은 비로그인 방문자도 전부 읽을 수 있다(블러·잠금 없음).
 * 다만 **건의·제보 글은 작성한 본인과 관리자만** 본다 — 목록 API 가 남의 건의를 내리지 않고,
 * 상세(/community/[id])는 캐시 HTML 에 내용을 넣지 않고 PrivateSuggestionView 가 세션으로 확인해 그린다.
 * 로그인 상태·새 글·작성 폼은 CommunityBoard 가 브라우저에서 API 로 받아 덮는다.
 * 그래서 이 페이지는 회원별로 달라지지 않고 배포 때 만든 캐시 페이지로 남는다.
 */
import { Breadcrumbs, BreadcrumbItem } from "@astryxdesign/core/Breadcrumbs";
import type { Metadata } from "next";
import CommunityBoard from "@/components/CommunityBoard";
import { listBoardPosts } from "@/lib/community";
import { PUBLIC_REVALIDATE } from "@/lib/supabase";
import { SITE_NAME, SITE_URL } from "@/lib/site";

// 배포 때 만든 HTML 을 그대로 보낸다 — 시간 갱신(ISR) 없음(docs/isr-cache.md).
// 새 글·댓글은 CommunityBoard 가 브라우저에서 /api/community 로 받아 덮는다.
export const revalidate = false;

const TITLE = "후기·꿀팁 & 건의 — 정책자금 신청 경험과 제보";
const DESCRIPTION =
  "정책자금·지원사업을 신청하며 겪은 결과·소요기간·막혔던 서류를 모은 후기·꿀팁과, 잘못된 정보 제보·바라는 점을 받는 게시판이에요. 후기·꿀팁은 누구나 끝까지 볼 수 있고, 건의·제보는 작성한 본인과 관리자만 봐요.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: `${SITE_URL}/community` },
  openGraph: { title: TITLE, description: DESCRIPTION, url: `${SITE_URL}/community`, siteName: SITE_NAME, locale: "ko_KR" },
};

export default async function CommunityPage() {
  // 테이블이 아직 없어도(025 실행 전) 화면은 뜬다 — 빈 목록 + ready:false
  const initial = await listBoardPosts({ limit: 20 }, { memberId: null, revalidate: PUBLIC_REVALIDATE }).catch(() => ({
    items: [], lockedCount: 0, total: 0, ready: false,
  }));

  return (
    <div className="min-h-screen bg-[var(--bg)]">
      <div className="mx-auto max-w-3xl px-4 py-8">
        <div className="mb-4">
          <Breadcrumbs label="경로" separator="›" variant="supporting">
          <BreadcrumbItem href="/">홈</BreadcrumbItem>
<BreadcrumbItem isCurrent>후기·건의</BreadcrumbItem>
        </Breadcrumbs>
        </div>
        <CommunityBoard initial={initial} />
      </div>
    </div>
  );
}
