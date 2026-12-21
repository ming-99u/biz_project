/**
 * 관련 모집 중 공고 카드 — 계산기 결과 아래·서식 다운로드 페이지에 붙인다.
 * 서버 컴포넌트라 초기 HTML 에 공고 이름·마감이 그대로 실린다(AI 검색이 읽는다).
 */
import Link from "next/link";
import { periodText, Program, statusOf, statusBadgeClass, daysLeft, deadlineBadgeText } from "@/lib/programs";

export default function RelatedPrograms({
  programs,
  title = "지금 신청할 수 있는 공고",
  note,
  moreHref = "/programs",
  moreLabel = "모집 중인 공고 전체 →",
}: {
  programs: Program[];
  title?: string;
  note?: string;
  moreHref?: string;
  moreLabel?: string;
}) {
  if (programs.length === 0) return null;
  return (
    <section className="card border border-[var(--border)] p-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-extrabold">{title}</h2>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-subtle)]">
            {note ?? "지금 접수 중인 공고만 골랐습니다. 조건·마감은 공고 상세에서 다시 확인하세요."}
          </p>
        </div>
        <Link href={moreHref} className="text-[12.5px] font-semibold text-[var(--accent-dark)] underline underline-offset-2">
          {moreLabel}
        </Link>
      </div>
      <ul className="mt-3 divide-y divide-[var(--border)]">
        {programs.map((program) => {
          const status = statusOf(program);
          const left = daysLeft(program.apply_end);
          const startLeft = daysLeft(program.apply_start);
          return (
            <li key={program.id} className="py-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`badge ${statusBadgeClass(status)}`}>
                  {deadlineBadgeText(status, left, startLeft, program.deadline_time ?? null)}
                </span>
                {program.category ? <span className="badge badge-muted">{program.category}</span> : null}
                {program.region ? <span className="text-[12px] text-[var(--text-subtle)]">{program.region}</span> : null}
              </div>
              <Link
                href={`/programs/${encodeURIComponent(program.id)}`}
                className="mt-1 block text-[14px] font-bold leading-snug hover:underline"
              >
                {program.name}
              </Link>
              <p className="mt-0.5 text-[12px] text-[var(--text-subtle)]">
                {periodText(program)}
                {program.guide?.limit_text ? ` · ${program.guide.limit_text}` : program.limit_text ? ` · ${program.limit_text}` : ""}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
