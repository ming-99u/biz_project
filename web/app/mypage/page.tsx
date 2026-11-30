import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import DeleteAccount from "@/components/DeleteAccount";
import { currentMember } from "@/lib/current-member";
import { maskAuthor } from "@/lib/community-rules";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "내 정보",
  description: `${SITE_NAME} 계정 정보와 회원 탈퇴를 안내합니다.`,
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/** 내 정보 — 로그인한 회원의 이름·이메일을 보여 주고, 회원 탈퇴를 둔다. */
export default async function MyPage({ searchParams }: { searchParams: Promise<{ welcome?: string }> }) {
  const member = await currentMember();
  if (!member) redirect("/auth/login?callbackUrl=%2Fmypage");
  const welcome = (await searchParams).welcome === "true";

  return (
    <div className="shell-narrow py-10">
      <h1 className="text-[clamp(1.4rem,3vw,1.8rem)] font-extrabold tracking-[-0.035em]">내 정보</h1>
      <p className="mt-1 text-[13.5px] text-[var(--text-muted)]">
        게시판에 남긴 글의 작성자 이름은 &lsquo;{maskAuthor(member.name)}&rsquo;처럼 가려서 보입니다.
      </p>

      {welcome ? (
        <p className="mt-4 rounded-[12px] border border-[var(--ok-border)] bg-[var(--ok-soft)] px-4 py-3 text-[13.5px] leading-relaxed text-[var(--ok)]">
          가입을 마쳤어요. 이제 후기와 건의를 남길 수 있습니다.
        </p>
      ) : null}

      <dl className="card mt-5 divide-y divide-[var(--border)] border border-[var(--border)] px-4">
        <div className="flex gap-4 py-3.5">
          <dt className="w-16 shrink-0 text-[13px] text-[var(--text-subtle)]">이름</dt>
          <dd className="min-w-0 break-all text-[14px] font-semibold">{member.name || "—"}</dd>
        </div>
        <div className="flex gap-4 py-3.5">
          <dt className="w-16 shrink-0 text-[13px] text-[var(--text-subtle)]">이메일</dt>
          <dd className="min-w-0 break-all text-[14px]">{member.email || "소셜 계정(이메일 없음)"}</dd>
        </div>
        <div className="flex gap-4 py-3.5">
          <dt className="w-16 shrink-0 text-[13px] text-[var(--text-subtle)]">로그인</dt>
          <dd className="min-w-0 text-[14px]">
            {member.social_provider && member.social_provider !== "email" ? `${member.social_provider} 소셜` : "이메일 + 비밀번호"}
          </dd>
        </div>
      </dl>

      <div className="mt-4 flex flex-wrap gap-2">
        <Link href="/community" className="btn btn-primary h-10 text-[13.5px]">후기·건의 게시판</Link>
        <Link href="/community?category=suggestion" className="btn btn-ghost h-10 text-[13.5px]">건의·제보 남기기</Link>
      </div>

      <div className="mt-8 border-t border-[var(--border)] pt-5">
        <p className="text-[12.5px] leading-relaxed text-[var(--text-subtle)]">
          비밀번호를 잊었다면 로그아웃한 뒤 로그인 화면의 &lsquo;비밀번호를 잊으셨나요?&rsquo;에서 새로 정할 수 있어요.
          개인정보 처리에 관한 문의는 <Link href="/privacy" className="underline underline-offset-2">개인정보처리방침</Link>의
          보호책임자 안내를 따라 주세요.
        </p>
        <DeleteAccount />
      </div>
    </div>
  );
}
