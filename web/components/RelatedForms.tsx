/**
 * 관련 서식 · 공고문 — 공고의 첨부(서식) 목록.
 *
 * `다운로드 ↗` 는 기업마당 파일 주소로 바로 가지 않고, 우리 사이트의 서식 다운로드 안내
 * (`/programs/[id]/download?i=N`)를 새 창으로 연다. 그 화면에서 파일이 어느 사업의 무엇인지,
 * 함께 준비할 서류와 놓치기 쉬운 점을 먼저 보여 준 뒤 공식 파일 주소로 보낸다.
 *
 * 두 군데에 둔다
 *  - inline: 휴대폰 — 본문 '신청 방법' 흐름 안에 파일 목록으로
 *  - side: 넓은 화면 — 오른쪽 카드의 신청 정보 바로 아래
 *
 * 파일 이름이 길어 좁은 카드(약 300px)에서 한 줄로 두면 거의 다 잘린다. side 는 이름을 두 줄까지
 * 보여 주고 다운로드 링크를 아래에 두며, inline 은 한 줄에 나란히 둔다.
 */
import { attachmentLabel, downloadPath } from "@/lib/forms";
import type { ProgramForm } from "@/lib/programs";

const LINK_CLASS =
  "shrink-0 rounded-[8px] border border-[var(--border-strong)] px-2.5 py-1.5 text-[12.5px] font-bold text-[var(--accent-dark)] hover:bg-[var(--surface-subtle)]";

export default function RelatedForms({
  forms,
  id,
  variant,
}: {
  forms: ProgramForm[];
  /** 공고 id — 다운로드 안내(`/programs/{id}/download?i=`)의 기준 */
  id: string;
  variant: "side" | "inline";
}) {
  if (!forms.length) return null;
  const side = variant === "side";
  // 파일 이름으로 제목을 정한다 — …통합공고.pdf 만 있는 공고에 '서식'이라 적지 않는다(2026-12-13)
  const labels = forms.map((form) => attachmentLabel(form.name));
  const title = labels.every((label) => label === "공고문")
    ? "첨부 공고문"
    : labels.includes("공고문")
      ? "관련 서식 · 공고문"
      : "신청 서식";
  const note =
    labels.every((label) => label === "공고문")
      ? "공고문을 내려받아 자격·기간·제출서류를 확인하세요. 파일마다 안내를 먼저 보여 드려요."
      : "다운받아 미리 적어 두면 신청할 때 빨라요. 파일마다 안내를 먼저 보여 드려요.";
  return (
    <section aria-label={title} className={side ? "card border border-[var(--border)] p-4" : "mt-6"}>
      {side ? (
        <p className="text-[13px] font-bold text-[var(--text-subtle)]">{title}</p>
      ) : (
        <h2 className="text-[16px] font-extrabold">{title}</h2>
      )}
      <p className={`${side ? "mt-1 text-[12.5px] leading-relaxed" : "mt-2 text-[13.5px]"} text-[var(--text-subtle)]`}>
        {note}
      </p>
      <ul className={`${side ? "mt-2" : "mt-3"} divide-y divide-[var(--border)]`}>
        {forms.map((form, idx) => {
          const href = downloadPath(id, idx);
          return side ? (
            <li key={form.url} className="py-2.5">
              <p className="line-clamp-2 break-all text-[13.5px] leading-snug text-[var(--text)]" title={form.name}>
                {form.name}
              </p>
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${form.name} 다운로드 안내 (새 창)`}
                className={`mt-1.5 inline-block ${LINK_CLASS}`}
              >
                다운로드 ↗
              </a>
            </li>
          ) : (
            <li key={form.url} className="flex items-center justify-between gap-3 py-2.5">
              <span className="line-clamp-2 min-w-0 flex-1 break-all text-[13.5px] leading-snug text-[var(--text)]" title={form.name}>
                {form.name}
              </span>
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${form.name} 다운로드 안내 (새 창)`}
                className={LINK_CLASS}
              >
                다운로드 ↗
              </a>
            </li>
          );
        })}
      </ul>
      {!side ? (
        <p className="mt-1.5 text-[12px] text-[var(--text-subtle)]">
          서식 파일은 복사해 두지 않고, 공식 원문 주소로 연결합니다.
        </p>
      ) : null}
    </section>
  );
}
