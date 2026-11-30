import Link from "next/link";
import { POLICY_EFFECTIVE_DATE, TRUST_PAGES, OPERATOR } from "@/lib/site";

/** 정책 페이지 공통 틀 — 제목·시행일·목차 링크·운영자 안내 */
export default function LegalPage({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="shell-narrow py-10">
      <p className="eyebrow">사이트 정보</p>
      <h1 className="mt-2 text-[clamp(1.5rem,3.2vw,1.95rem)] font-extrabold tracking-[-0.04em]">{title}</h1>
      <p className="mt-2 text-[12.5px] text-[var(--text-subtle)]">시행일 {POLICY_EFFECTIVE_DATE}</p>
      {intro ? <p className="lead mt-4">{intro}</p> : null}

      <div className="prose mt-6">{children}</div>

      <nav aria-label="사이트 정보 문서" className="mt-10 flex flex-wrap gap-2 border-t border-[var(--border)] pt-6">
        {TRUST_PAGES.map((page) => (
          <Link key={page.href} href={page.href} className="chip">
            {page.label}
          </Link>
        ))}
      </nav>

      <p className="mt-4 text-[12px] leading-relaxed text-[var(--text-subtle)]">
        운영자 {OPERATOR.name || "운영자"} · 문의 <ContactChannel email={OPERATOR.email} />
      </p>
    </div>
  );
}

/** 문의·오류 제보를 받는 게시판 — 분류를 '건의·제보'로 미리 골라 둔 주소 */
export const CONTACT_BOARD_HREF = "/community?category=suggestion";

/**
 * 문의 창구.
 *
 * 2026-11-30 부터 기본은 **건의·제보 게시판**이다. 예전에는 운영자 이메일 환경변수가 비어 있으면
 * "연락처 준비 중" 이라고만 적어 두어, 개인정보 보호책임자 자리에 연락할 곳이 없는 셈이었다.
 * 이제 문의·오류 제보는 게시판의 ‘건의·제보’로 받고(글쓰기는 로그인 회원만), 운영자 이메일을
 * 환경변수로 넣으면 그 주소도 함께 보여 준다.
 */
export function ContactChannel({ email, label = "건의·제보 게시판" }: { email: string; label?: string }) {
  return (
    <>
      <Link href={CONTACT_BOARD_HREF}>{label}</Link>
      {email ? (
        <>
          {" · "}
          <a href={`mailto:${email}`}>{email}</a>
        </>
      ) : null}
    </>
  );
}
