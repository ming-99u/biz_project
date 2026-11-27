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
        운영자 {OPERATOR.name || "표시 준비 중"} · 문의 {OPERATOR.email || "연락처 준비 중"}
      </p>
    </div>
  );
}
