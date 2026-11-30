"use client";

import { signOut } from "next-auth/react";
import Link from "next/link";

interface NavUserProps {
  name?: string | null;
  isAdmin?: boolean;
}

/** 로그인한 회원의 머리글 메뉴 — 운영자 링크 · 내 정보 · 로그아웃 */
export default function NavUser({ name, isAdmin }: NavUserProps) {
  return (
    <>
      {isAdmin && (
        <Link href="/admin/analytics" className="btn btn-ghost h-9 px-2.5 text-[12.5px]">
          운영자
        </Link>
      )}
      {/* 좁은 화면에서는 이름을 숨긴다 — 자리가 모자라 메뉴가 두 줄로 밀리는 것을 막는다 */}
      <Link href="/mypage" className="btn btn-ghost hidden h-9 px-3 text-[13px] lg:inline-flex">
        {name || "내 정보"}
      </Link>
      <button
        type="button"
        onClick={() => signOut({ callbackUrl: "/" })}
        className="btn btn-ghost h-9 px-2.5 text-[12.5px]"
      >
        로그아웃
      </button>
    </>
  );
}
