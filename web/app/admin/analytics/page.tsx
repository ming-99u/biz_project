/**
 * 운영자 화면 — 애드센스 수익·성과 (/admin/analytics).
 *
 * 접근: lib/admin.ts 의 currentAdmin() — 세션만으로는 통과하지 않는다.
 *  1) `biz_members.is_admin = true`  (권장, SQL 마이그레이션 뒤 Supabase 에서 켠다)
 *  2) 서버 환경변수 `ADMIN_EMAILS`   (쉼표 구분 · 이미 본인 계정으로 가입한 주소만)
 *  둘 다 없으면 아무도 운영자가 아니다(열리지 않는 쪽으로 실패).
 *
 * 애드센스 값(ADSENSE_CLIENT_ID·ADSENSE_CLIENT_SECRET·ADSENSE_REFRESH_TOKEN)이 없으면
 * 화면은 그대로 뜨고 "아직 연동하지 않았습니다" 안내만 보여 준다 — 나머지 운영 화면에 영향이 없다.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import AdsenseStats from "@/components/AdsenseStats";
import { currentAdmin } from "@/lib/admin";
import { getAdsenseReport } from "@/lib/adsense-report";

export const metadata: Metadata = {
  title: "운영자 — 애드센스 수익",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function AdminAnalyticsPage() {
  const admin = await currentAdmin();
  if (!admin) redirect("/auth/login?callbackUrl=%2Fadmin%2Fanalytics");

  // 새로고침(?fresh=1)이면 캐시를 건너뛴다 — AdSense 할당량을 아끼려고 기본은 10분 캐시
  const result = await getAdsenseReport({ fresh: false });

  return (
    <div className="shell-narrow py-10">
      <p className="eyebrow">운영자</p>
      <h1 className="mt-1 text-[clamp(1.4rem,3vw,1.8rem)] font-extrabold tracking-[-0.035em]">애드센스 수익·성과</h1>
      <p className="mt-1.5 text-[13px] text-[var(--text-muted)]">
        로그인: {admin} · AdSense Management API(읽기 전용) 값입니다. 통화는 계정 설정을 따릅니다.
      </p>

      <div className="mt-5">
        <AdsenseStats ads={result} />
      </div>

      <div className="mt-8 border-t border-[var(--border)] pt-5 text-[12.5px] leading-relaxed text-[var(--text-subtle)]">
        <p>
          연동에 필요한 값(배포 환경변수): <code>ADSENSE_CLIENT_ID</code> · <code>ADSENSE_CLIENT_SECRET</code> ·{" "}
          <code>ADSENSE_REFRESH_TOKEN</code>. 사이트 필터는 <code>ADSENSE_SITE_DOMAIN</code>(기본 mmooaa.com)을 씁니다.
        </p>
        <p className="mt-1">값이 없으면 이 화면은 &lsquo;연동 전&rsquo; 안내만 보여 주고, 사이트의 다른 화면은 그대로 동작합니다.</p>
        <p className="mt-3">
          <Link href="/" className="underline underline-offset-2">← 사이트로 돌아가기</Link>
        </p>
      </div>
    </div>
  );
}
