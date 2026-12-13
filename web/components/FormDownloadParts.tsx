"use client";

/**
 * 서식 다운로드 안내(`/programs/[id]/download?i=0`)에서 **서식 번호(`?i=`)로 정해지는 조각**만 브라우저가 고른다.
 *
 * 왜: 이 페이지가 `searchParams` 를 서버에서 읽으면 요청마다 SSR 이 되어 Workers 무료 플랜 CPU 10ms 를
 * 넘겼다(503 error code 1102, docs/isr-cache.md). 공고(id)로 정해지는 내용은 서버가 배포 때 한 번 그리고,
 * 서식 번호로 정해지는 조각(형식 배지·제목·다운로드 카드·서식 정보 두 줄·다른 서식 목록·상세 주소)만
 * 브라우저가 주소를 읽어 고른다 — 홈의 `?q=` 와 같은 방식(app/useUrlParams.ts: `useSearchParams` 는 정적
 * HTML 에서 그 트리를 클라이언트에서만 그려 화면이 서버 HTML 에서 사라진다).
 *
 * 번호가 없으면 첫 서식. 범위 밖·모양이 다른 값(예: `?i=9`)은 예전에는 404 였지만 이제는 첫 서식을 연다 —
 * 이 화면은 noindex 이고 들어오는 링크는 모두 상세 페이지가 만드는 올바른 번호다.
 */
import Link from "next/link";
import { useUrlParams } from "@/app/useUrlParams";
import { attachmentLabel, downloadPath, fileKind, otherForms, parseFormIndex, pickForm } from "@/lib/forms";
import type { ProgramForm } from "@/lib/programs";

/** 주소의 `?i=` → 지금 보여 줄 서식 (없거나 잘못된 값이면 첫 서식) */
function useSelectedForm(forms: ProgramForm[]) {
  const [params] = useUrlParams();
  const index = parseFormIndex(params.get("i") ?? undefined) ?? 0;
  return { index, form: pickForm(forms, index) };
}

/** 파일 주소의 호스트 — "기업마당 공식 사이트" 처럼 적기 위해 */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "공식 사이트";
  }
}

/** 파일 형식 배지 — 제목 위 배지 줄의 마지막 */
export function FormKindBadge({ forms }: { forms: ProgramForm[] }) {
  const { form } = useSelectedForm(forms);
  const kind = form ? fileKind(form.name) : undefined;
  return kind ? <span className="badge badge-muted">{kind}</span> : null;
}

/** 제목 — 어느 서식인지 화면에서 가장 큰 글자 */
export function FormNameHeading({ forms }: { forms: ProgramForm[] }) {
  const { form } = useSelectedForm(forms);
  return (
    <h1 className="mt-2.5 break-all text-[clamp(1.35rem,3vw,1.7rem)] font-extrabold leading-snug tracking-[-0.035em]">
      {form?.name ?? "파일"}
    </h1>
  );
}

/**
 * 다운로드 카드 — 이 페이지의 목적. 첫 화면 안에 들어오도록 맨 위 카드에 둔다.
 * 서식 이름·주소·형식 안내는 `?i=` 에 따라 달라진다.
 */
export function FormDownloadSection({
  forms,
  programId,
  programName,
}: {
  forms: ProgramForm[];
  programId: string;
  programName: string;
}) {
  const { form } = useSelectedForm(forms);
  const kind = form ? fileKind(form.name) : undefined;
  const host = form ? hostOf(form.url) : "공식 사이트";
  return (
    <section className="card border border-[var(--accent-border)] bg-[var(--accent-soft)] p-5" id="download">
      <h2 className="text-[16px] font-extrabold">파일 다운로드</h2>
      <p className="mt-2 break-all text-[15px] font-semibold leading-snug">{form?.name}</p>
      <p className="mt-1 text-[13px] text-[var(--text-subtle)]">{host} 공식 사이트의 원본 파일 주소로 연결합니다.</p>
      {form ? (
        <a
          href={form.url}
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-primary mt-4 h-12 w-full text-[15px] sm:w-auto sm:px-7"
        >
          공식 문서 다운받기 ↗
        </a>
      ) : null}
      <p className="mt-3 text-[13px] leading-relaxed text-[var(--text-muted)]">
        새 창이 열리면 파일이 바로 내려받아지거나, 내려받기 버튼이 있는 화면이 나옵니다.
        {kind?.startsWith("한글")
          ? " 한글 파일은 한글 뷰어나 한글 오피스에서 열립니다."
          : kind === "PDF"
            ? " PDF 파일은 휴대폰·PC 기본 뷰어에서 열립니다."
            : ""}
      </p>
      <p className="mt-4 text-[13px]">
        <Link href={`/programs/${encodeURIComponent(programId)}`} className="text-[var(--accent-dark)] underline underline-offset-2">
          ← {programName} 안내로 돌아가기
        </Link>
      </p>
    </section>
  );
}

/** 서식 정보 표의 앞 두 줄 — 어떤 파일인지, 무슨 형식인지 */
export function FormFactsRows({ forms }: { forms: ProgramForm[] }) {
  const { form } = useSelectedForm(forms);
  const kind = form ? fileKind(form.name) : undefined;
  // 파일 이름으로 라인을 정한다 — 공고문 PDF 에 '서식 파일'이라 적지 않는다(2026-12-13)
  const nameLabel = form && attachmentLabel(form.name) === "공고문" ? "공고문 파일" : "서식 파일";
  return (
    <>
      <div className="flex gap-4 py-2.5">
        <dt className="w-[4.5rem] shrink-0 pt-px text-[13px] text-[var(--text-subtle)]">{nameLabel}</dt>
        <dd className="min-w-0 break-all text-[13.5px] leading-relaxed">{form?.name}</dd>
      </div>
      {kind ? (
        <div className="flex gap-4 py-2.5">
          <dt className="w-[4.5rem] shrink-0 pt-px text-[13px] text-[var(--text-subtle)]">파일 형식</dt>
          <dd className="min-w-0 break-all text-[13.5px] leading-relaxed">{kind}</dd>
        </div>
      ) : null}
    </>
  );
}

/** 같은 공고의 다른 서식 — 고른 서식을 뺀 나머지 */
export function OtherFormsSection({ forms, programId }: { forms: ProgramForm[]; programId: string }) {
  const { index } = useSelectedForm(forms);
  const others = otherForms(forms, index);
  if (others.length === 0) return null;
  // 공고문 PDF 에 '다른 서식'이라 하지 않는다(2026-12-13)
  const noticeOnly = others.every((other) => attachmentLabel(other.form.name) === "공고문");
  return (
    <section className="card border border-[var(--border)] p-5">
      <h2 className="text-[16px] font-extrabold">{noticeOnly ? "같은 공고의 다른 공고문" : "같은 공고의 다른 서식"}</h2>
      <p className="mt-1 text-[13px] text-[var(--text-subtle)]">
        서식이 여러 개면 이름을 보고 골라 내려받으세요. 파일마다 안내를 볼 수 있어요.
      </p>
      <ul className="mt-3 divide-y divide-[var(--border)]">
        {others.map((other) => (
          <li key={other.form.url} className="py-3">
            <Link
              href={downloadPath(programId, other.index)}
              className="break-all text-[13.5px] font-semibold leading-snug text-[var(--accent-dark)] underline underline-offset-2"
            >
              {other.form.name}
            </Link>
            <p className="mt-1">
              <a
                href={other.form.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[12.5px] text-[var(--text-subtle)] underline underline-offset-2 hover:text-[var(--text)]"
              >
                공식 파일 바로 받기 ↗
              </a>
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 이 페이지의 상세 주소 — 서식 번호도 지금 주소 그대로 보여 준다 */
export function FormPageUrl({ programId, siteUrl }: { programId: string; siteUrl: string }) {
  const [params] = useUrlParams();
  const index = parseFormIndex(params.get("i") ?? undefined) ?? 0;
  return (
    <p className="mt-4 text-[12px] leading-relaxed text-[var(--text-subtle)]">
      이 페이지의 상세 주소:{" "}
      <span className="break-all">
        {siteUrl}/programs/{encodeURIComponent(programId)}/download?i={index}
      </span>
    </p>
  );
}
