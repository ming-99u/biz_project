"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { showsNotOfficialNotice } from "@/lib/ad-policy";

/**
 * 광고가 나오는 화면 맨 위의 한 줄 고지 — 2026-12-18.
 *
 * 복지모아·교원모아·공공임대모아는 본문 위에 이 줄을 두는데 비즈모아만 푸터에만 있었다
 * (`_chk1218/report-2026-12-18.md` ②). biz.mmooaa.com 이라는 주소와 이름 때문에
 * 소상공인시장진흥공단·중소벤처기업부 사이트로 오인하지 않도록, 광고보다 먼저 보이게 둔다.
 *
 * 푸터의 긴 고지(`app/layout.tsx`)는 그대로 둔다 — 이 줄은 스크롤을 내리지 않아도 보이는 자리다.
 */
export default function NotOfficialNotice() {
  const pathname = usePathname() || "/";
  if (!showsNotOfficialNotice(pathname)) return null;
  return (
    <div className="not-official-notice" role="note">
      <p>
        <span aria-hidden="true">ⓘ</span> 비즈모아는 <strong>공식 정부·공공기관 사이트가 아닌</strong> 민간 정보
        서비스예요. 신청·접수는 기업마당·소상공인시장진흥공단 등 기관 공식 사이트에서 해요.{" "}
        <Link href="/about">자세히</Link>
      </p>
    </div>
  );
}
