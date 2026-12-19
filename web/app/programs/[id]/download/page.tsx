/**
 * 서식 다운로드 안내 페이지 — `/programs/[id]/download?i=0`
 *
 * 상세 페이지의 `다운로드 ↗` 가 이 페이지를 새 창으로 연다. 기업마당 파일 주소로 바로 보내던 것을
 * 한 번 거쳐 가게 만든 이유는 두 가지다 (복지모아 `/post/[slug]/download` 와 같은 구조를 비즈모아 주소에 맞춘 것).
 *  - 서식이 어느 사업·어떤 파일인지, 함께 준비할 서류와 놓치기 쉬운 점을 파일 받기 전에 보여 준다
 *  - 받는 사람에게 광고가 노출되는 자리를 우리 사이트 안에 둔다 (기업마당에는 광고를 넣을 수 없다)
 *
 * 보안: 쿼리로 주소(url=...)를 받지 않는다. 주소를 받으면 우리 주소로 아무 데나 보내는 오픈 리다이렉트가 된다.
 * 공고(id)와 서식 번호(i)만 받고, 실제 파일 주소는 서버가 `guide.forms[i]`(없으면 첨부)에서 찾아 https 인지 확인한다.
 *
 * 애드센스: 파일 버튼만 있는 빈 화면은 도어웨이 페이지가 된다. 사업 안내·준비 서류·주의할 점을 함께 두고,
 * `공식 문서 다운받기` 버튼은 첫 화면 안에 오게 맨 위 카드에 둔다. 광고는 그 아래로 내린다.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import AdGate from "@/components/AdGate";
import RelatedPrograms from "@/components/RelatedPrograms";
import { formsOf, isNoticeAttachment, pickForm } from "@/lib/forms";
import {
  FormDownloadSection,
  FormFactsRows,
  FormKindBadge,
  FormNameHeading,
  FormPageUrl,
  OtherFormsSection,
} from "@/components/FormDownloadParts";
import { excerpt, getProgram, getPrograms, guideOf, isExpired, periodText, Program, statusOf, statusBadgeClass, STATUS_LABEL } from "@/lib/programs";
import { adSlotConfigured } from "@/lib/ads-config";
import { pickRelated } from "@/lib/related";
import { FUNDS_CHECKED, metaDescription, SITE_NAME, SITE_URL } from "@/lib/site";

// 배포 때 만든 HTML 을 그대로 보낸다 — 시간 갱신(ISR) 없음(docs/isr-cache.md).
export const revalidate = false;

/**
 * 배포 때 서식이 있는 공고의 다운로드 화면을 미리 그려 둔다 — 첫 방문 요청에서 렌더하지 않게.
 * (서식 번호 `?i=` 는 서버가 읽지 않으므로 공고 하나에 한 벌만 그리면 된다)
 *
 * 2026-12-19: 상한을 120 → 500 으로 올렸다. Cloudflare 24시간(12-18~12-19) 실패 상위 URL 이 전부
 * `/programs/…/download` 였고(옛 공고 127988·127233·126686…), 그 화면들은 정적 생성 상한 밖이라
 * 요청 때마다 그려지며 Workers 무료 CPU 10ms 를 넘겼다(`Worker exceeded CPU time limit` 503). 공고
 * 300여 건 중 서식이 있는 글은 그보다 적으므로, 500 이면 사실상 전부 배포 때 만들어진다.
 * 목록에 없는 새 공고는 예전처럼 요청 때 만들어진다(그때는 엣지 캐시가 받아 둔다 — worker.ts).
 */
export async function generateStaticParams() {
  const programs = await getPrograms().catch(() => []);
  const withForms = programs.filter((program) => formsOf(guideOf(program), program.attachments ?? []).length > 0);
  // 지금 신청 가능한 서식부터 미리 만든다(마감 글은 뒤에 붙는다)
  const live = withForms.filter((program) => !isExpired(program));
  const closed = withForms.filter((program) => isExpired(program));
  return [...live, ...closed].slice(0, 500).map((program) => ({ id: program.id }));
}

/**
 * generateMetadata 와 본문이 같은 요청에서 두 번 읽는다 — cache 로 조회를 한 번만 한다.
 * 공고를 못 찾거나 쓸 수 있는 서식이 하나도 없으면 null → 페이지는 notFound().
 */
const loadDownload = cache(async (rawId: string) => {
  let id: string;
  try {
    id = decodeURIComponent(rawId);
  } catch {
    return null;
  }
  const program = await getProgram(id).catch(() => undefined);
  if (!program) return null;
  const guide = guideOf(program);
  const forms = formsOf(guide, program.attachments ?? []);
  if (!pickForm(forms, 0)) return null;
  // 이 공고의 첨부가 모두 공고문(안내·계획·공고 PDF)인가 — 그럴 때 '서식 다운로드'라 하지 않는다(2026-12-13)
  const noticeOnly = forms.length > 0 && forms.every((form) => isNoticeAttachment(form.name));
  return { program, guide, forms, noticeOnly };
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const data = await loadDownload(id);
  if (!data) return { title: "서식을 찾을 수 없습니다", robots: { index: false, follow: true } };
  const { program, noticeOnly } = data;
  return {
    // 서식 이름은 주소(`?i=`)에 따라 달라진다 — 서버가 만드는 제목은 공고 단위까지만 적는다(색인 제외 화면)
    title: noticeOnly ? `${program.name} (공고문)` : `${program.name} 서식 다운로드`,
    description: metaDescription(
      noticeOnly
        ? `${program.name} 공고문을 공식 사이트에서 내려받는 방법과 함께 볼 준비 서류, 놓치기 쉬운 점을 안내합니다.`
        : `${program.name} 신청에 쓰는 서식 파일을 공식 사이트에서 내려받는 방법과 함께 준비할 서류, 놓치기 쉬운 점을 안내합니다.`,
    ),
    // 같은 내용이 상세 페이지에 이어지는 화면이라 검색 결과에 중복으로 잡히지 않게 한다. follow 는 남긴다.
    robots: { index: false, follow: true },
    alternates: { canonical: `/programs/${encodeURIComponent(program.id)}` },
  };
}

export default async function FormDownloadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await loadDownload(id);
  if (!data) notFound();

  const { program, guide, forms, noticeOnly } = data;
  const detailHref = `/programs/${encodeURIComponent(program.id)}`;
  const status = statusOf(program as Program);
  const expired = isExpired(program as Program);
  const docs = (guide?.documents ?? []).slice(0, 6);
  const pitfalls = (guide?.pitfalls ?? []).slice(0, 3);
  const quotes = excerpt(program as Program, 2);
  // 광고 안내 문구는 **광고가 실제로 그려지는 배포에서만** 적는다(2026-12-08).
  // 지금처럼 애드센스 단위가 비어 있으면 AdGate 가 아무것도 그리지 않으므로 문구가 사실과 달라진다.
  const showsAd = adSlotConfigured("post-top") || adSlotConfigured("post-mid");

  const related = pickRelated(await getPrograms().catch(() => []), {
    category: program.category,
    region: program.region,
    keywords: [program.subcategory, program.category, ...(program.hashtags ?? []).slice(0, 3)].filter(Boolean) as string[],
    excludeId: program.id,
    limit: 3,
  });

  // 첫 두 줄(서식 파일·파일 형식)은 서식 번호에 따라 달라진다 — 브라우저가 고르는 FormFactsRows 가 그린다
  const facts: { label: string; value: string }[] = [
    { label: "지원사업", value: program.name },
    { label: "신청 기간", value: periodText(program) },
    ...(program.provider || program.agency
      ? [{ label: "담당", value: [program.provider, program.agency].filter(Boolean).join(" · ") }]
      : []),
    ...(program.contact ? [{ label: "문의", value: program.contact }] : []),
    { label: "확인일", value: FUNDS_CHECKED },
  ];

  return (
    <div className="shell-narrow py-8">
      {/* 한 줄 브레드크럼 — 휴대폰에서도 줄이 바뀌지 않게 사업명만 말줄임한다(.dl-crumbs) */}
      <nav aria-label="현재 위치" className="dl-crumbs">
        <Link href="/" className="hover:underline">홈</Link>
        <span aria-hidden="true">›</span>
        {program.category ? (
          <>
            <Link href={`/programs?category=${encodeURIComponent(program.category)}`} className="hover:underline">
              {program.category}
            </Link>
            <span aria-hidden="true">›</span>
          </>
        ) : null}
        <Link href={detailHref} className="dl-crumbs-name hover:underline" title={program.name}>
          {program.name}
        </Link>
        <span aria-hidden="true">›</span>
        <span aria-current="page" className="text-[var(--text)]">{noticeOnly ? "공고문 안내" : "서식 다운로드"}</span>
      </nav>

      <article className="mt-4 space-y-4">
        {expired ? (
          <p className="rounded-[12px] border border-[var(--warn-border)] bg-[var(--warn-soft)] px-4 py-3 text-[13.5px] leading-relaxed text-[var(--warn)]">
            신청 기간이 끝난 사업입니다. 서식은 참고용으로 내려받을 수 있어요.
          </p>
        ) : null}

        {/* 제목 — 어떤 사업의 어떤 파일인지 먼저 보여 준다 */}
        <header className="card border border-[var(--border)] p-5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="badge badge-accent">{noticeOnly ? "공고문 안내" : "서식 다운로드"}</span>
            {program.category ? <span className="badge badge-muted">{program.category}</span> : null}
            <span className={`badge ${statusBadgeClass(status)}`}>
              {STATUS_LABEL[status]}
            </span>
            <FormKindBadge forms={forms} />
          </div>
          <FormNameHeading forms={forms} />
          <p className="mt-2 text-[14px] leading-relaxed text-[var(--text-muted)]">
            {noticeOnly
              ? "이 공고의 공고문입니다. 파일을 내려받기 전에 정리된 핵심과 함께 준비할 서류를 먼저 확인해 두세요."
              : `${program.name} 신청에 쓰는 서식입니다. 파일을 내려받기 전에 어느 사업의 서식인지, 함께 준비할 서류와 놓치기
            쉬운 점을 확인해 두세요.`}
          </p>
          <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--text-subtle)]">
            이 페이지는 서식 파일을 복사해 두지 않습니다. 아래 버튼을 누르면 공식 사이트가 열리고, 파일은 그곳에서
            내려받습니다.
            {showsAd ? " 이 페이지에는 광고가 있습니다." : ""}
          </p>
        </header>

        {/* 파일 다운로드 — 이 페이지의 목적. 첫 화면 안에 들어오도록 맨 위 카드에 둔다.
            카드 안의 서식 이름·주소·형식 안내는 `?i=` 에 따라 달라진다 — FormDownloadSection 이 고른다. */}
        <FormDownloadSection forms={forms} programId={program.id} programName={program.name} />

        {/* 서식 정보 — 버튼을 누르기 전에 꼭 읽어야 하는 내용은 아니라 다운로드 카드 아래, 광고보다는 위 */}
        <section className="card border border-[var(--border)] p-5">
          <h2 className="text-[16px] font-extrabold">{noticeOnly ? "파일 정보" : "서식 정보"}</h2>
          <dl className="mt-3 divide-y divide-[var(--border)] border-y border-[var(--border)]">
            <FormFactsRows forms={forms} />
            {facts.map((fact) => (
              <div key={fact.label} className="flex gap-4 py-2.5">
                <dt className="w-[4.5rem] shrink-0 pt-px text-[13px] text-[var(--text-subtle)]">{fact.label}</dt>
                <dd className="min-w-0 break-all text-[13.5px] leading-relaxed">{fact.value}</dd>
              </div>
            ))}
          </dl>
        </section>

        {/* 첫 광고 — 다운로드 버튼과 넉넉히 떨어뜨린 자리 */}
        <AdGate surface="in-article" slot="post-top" />

        {program.summary ? (
          <section className="card border border-[var(--border)] p-5">
            <h2 className="text-[16px] font-extrabold">어떤 지원사업의 서식인가요</h2>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--text-muted)]">
              {program.summary.slice(0, 400)}
            </p>
            <p className="mt-3 text-[13px]">
              <Link href={detailHref} className="font-semibold text-[var(--accent-dark)] underline underline-offset-2">
                {program.name} 자격·한도·신청 방법 보기 →
              </Link>
            </p>
          </section>
        ) : null}

        {docs.length > 0 ? (
          <section className="card border border-[var(--border)] p-5">
            <h2 className="text-[16px] font-extrabold">{noticeOnly ? "함께 준비할 서류" : "서식과 함께 준비할 서류"}</h2>
            <p className="mt-1 text-[13px] text-[var(--text-subtle)]">
              이 사업 공고에서 확인한 서류입니다. 신청하기 전에 미리 챙겨 두면 한 번에 끝낼 수 있어요.
            </p>
            <ul className="mt-3 divide-y divide-[var(--border)]">
              {docs.map((doc) => (
                <li key={doc} className="flex gap-2.5 py-2.5 text-[13.5px] leading-relaxed">
                  <span aria-hidden="true" className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                  <span className="min-w-0">{doc}</span>
                </li>
              ))}
            </ul>
            {(guide?.documents?.length ?? 0) > docs.length ? (
              <p className="mt-2 text-[12.5px] text-[var(--text-subtle)]">
                외 {(guide?.documents?.length ?? 0) - docs.length}개는{" "}
                <Link href={detailHref} className="underline underline-offset-2">지원사업 안내의 서류 체크리스트</Link>
                에서 볼 수 있어요.
              </p>
            ) : null}
          </section>
        ) : null}

        {pitfalls.length > 0 ? (
          <section className="card border border-[var(--border)] p-5">
            <h2 className="text-[16px] font-extrabold">작성·제출할 때 자주 놓치는 점</h2>
            <ul className="mt-3 space-y-2.5">
              {pitfalls.map((pitfall) => (
                <li key={pitfall} className="flex gap-2 text-[13.5px] leading-relaxed text-[var(--text-muted)]">
                  <span aria-hidden="true" className="text-[var(--text-subtle)]">·</span>
                  <span>{pitfall}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {quotes.length >= 2 ? (
          <section className="card border border-[var(--border)] p-5">
            {/* 발췌는 접어 둔다 — 펼친 채로 두면 파일명·제목 한 줄이 본문처럼 보인다(2026-12-05) */}
            <details>
              <summary className="cursor-pointer text-[16px] font-extrabold">공고문에 적힌 내용</summary>
              <div className="mt-2 space-y-1.5 text-[13px] leading-relaxed text-[var(--text-muted)]">
                {quotes.map((quote) => (
                  <p key={quote.slice(0, 40)}>{quote}</p>
                ))}
              </div>
              <p className="mt-2 text-[12px] text-[var(--text-subtle)]">
                첨부 공고문에서 뽑은 일부입니다. 전문은 위 버튼으로 내려받는 파일에서 확인하세요.
              </p>
            </details>
          </section>
        ) : null}

        {/* 같은 공고의 다른 서식 — 목록은 고른 서식에 따라 달라진다(FormDownloadParts) */}
        <OtherFormsSection forms={forms} programId={program.id} />

        {/* 관련 정책자금 공고 — 서식을 받은 김에 지금 접수 중인 다른 공고로 이어 준다 */}
        {related.length > 0 ? (
          <RelatedPrograms
            programs={related}
            title="이 서식과 함께 보면 좋은 공고"
            note="같은 분야에서 지금 접수 중인 공고입니다. 마감이 지나면 내려가니 일정을 먼저 확인하세요."
            moreHref={`/programs?category=${encodeURIComponent(program.category)}`}
            moreLabel={`${program.category || "같은 분야"} 공고 전체 →`}
          />
        ) : null}

        {/* 둘째 광고 — 본문 카드를 다 읽고 마무리로 넘어가는 자리 */}
        <AdGate surface="in-article" slot="post-mid" />

        <section className="card border border-[var(--border)] p-5">
          <h2 className="text-[16px] font-extrabold">다운로드한 서식, 이렇게 쓰세요</h2>
          <ul className="mt-3 space-y-2 text-[13.5px] leading-relaxed text-[var(--text-muted)]">
            <li>· 서식에 적는 내용은 공고의 신청 자격·기간과 같은지 먼저 확인하세요.</li>
            <li>· 제출처와 제출 방법은 사업마다 다릅니다. 공고의 안내를 따라 주세요.</li>
            <li>· 서식이 개정되면 예전 파일과 내용이 다를 수 있어요. 신청 직전에 다시 내려받는 편이 안전합니다.</li>
          </ul>
          <p className="mt-4 text-[12px] leading-relaxed text-[var(--text-subtle)]">
            {SITE_NAME}는 소상공인시장진흥공단·중소벤처기업부의 공식 사이트가 아닙니다. 서식의 최신 판과 제출 방법은
            담당 기관 안내를 따르세요. 이 글의 정보는 {FUNDS_CHECKED} 에 확인했습니다.
          </p>
          <FormPageUrl programId={program.id} siteUrl={SITE_URL} />
          <div className="mt-4">
            <Link href={detailHref} className="btn btn-ghost h-10">← 지원사업 상세로 돌아가기</Link>
          </div>
        </section>
      </article>
    </div>
  );
}
