import type { Metadata } from "next";
import Link from "next/link";
import { filterPrograms, facets, getPrograms, periodText, statusOf, daysLeft, STATUS_LABEL, Program } from "@/lib/programs";
import AdGate from "@/components/AdGate";

export const metadata: Metadata = {
  title: "지원사업 공고 — 소상공인·중소기업 자금 공고 모음",
  description:
    "기업마당(중소벤처기업부) 공개 데이터로 모은 소상공인·중소기업 지원사업 공고를 분야·지역·상태로 찾아보세요. 신청 기간과 원문 링크를 함께 보여 드립니다.",
  alternates: { canonical: "/programs" },
};

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<{ category?: string; region?: string; status?: string; q?: string }>;
}

function statusBadge(program: Program) {
  const status = statusOf(program);
  const left = daysLeft(program.apply_end);
  const cls = status === "soon" ? "badge-danger" : status === "open" ? "badge-ok" : "badge-muted";
  return (
    <span className={`badge ${cls}`}>
      {STATUS_LABEL[status]}
      {status === "soon" && left !== null ? ` D-${left}` : ""}
    </span>
  );
}

export default async function ProgramsPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const all = await getPrograms();
  const filtered = filterPrograms(all, params);
  const { categories, regions } = facets(all);

  const link = (overrides: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    const merged = { ...params, ...overrides };
    for (const [key, value] of Object.entries(merged)) {
      if (value) next.set(key, value);
    }
    const query = next.toString();
    return query ? `/programs?${query}` : "/programs";
  };

  return (
    <div className="shell py-10">
      <p className="eyebrow">지원사업 공고</p>
      <h1 className="mt-2 text-[clamp(1.6rem,3.4vw,2.1rem)] font-extrabold tracking-[-0.04em]">
        {params.status === "closed" ? "마감된 공고" : "지금 접수 중인 공고"}
      </h1>
      <p className="lead mt-3">
        기업마당 공개 API 에서 받은 공고 {all.length}건입니다. 지원사업 목록은 다른 곳에도 많으니, 조건이 맞는지와 얼마를 빌릴 수 있는지는{" "}
        <Link href="/me" className="font-bold text-[var(--accent-dark)] underline">자가진단</Link>으로 확인하세요.
      </p>

      {/* 검색 */}
      <form action="/programs" method="get" className="mt-6 flex flex-wrap gap-2">
        <label className="min-w-[220px] flex-1">
          <span className="sr-only">공고 검색</span>
          <input className="input" name="q" defaultValue={params.q ?? ""} placeholder="공고명·기관·키워드로 찾기 (예: 운전자금, 수출)" />
        </label>
        {params.category ? <input type="hidden" name="category" value={params.category} /> : null}
        {params.region ? <input type="hidden" name="region" value={params.region} /> : null}
        {params.status ? <input type="hidden" name="status" value={params.status} /> : null}
        <button type="submit" className="btn btn-primary h-[42px]">검색</button>
      </form>

      {/* 필터 */}
      <div className="mt-4 space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[12.5px] font-bold text-[var(--text-subtle)]">분야</span>
          <Link href={link({ category: undefined })} className="chip" aria-current={!params.category ? "true" : undefined}>전체</Link>
          {categories.map((category) => (
            <Link
              key={category}
              href={link({ category })}
              className={`chip ${params.category === category ? "is-on" : ""}`}
              aria-current={params.category === category ? "true" : undefined}
            >
              {category}
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[12.5px] font-bold text-[var(--text-subtle)]">지역</span>
          <Link href={link({ region: undefined })} className="chip" aria-current={!params.region ? "true" : undefined}>전체</Link>
          {regions.slice(0, 12).map((region) => (
            <Link
              key={region}
              href={link({ region })}
              className={`chip ${params.region === region ? "is-on" : ""}`}
              aria-current={params.region === region ? "true" : undefined}
            >
              {region}
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[12.5px] font-bold text-[var(--text-subtle)]">상태</span>
          {[
            { value: undefined, label: "전체" },
            { value: "open", label: "접수중" },
            { value: "soon", label: "마감임박" },
            { value: "closed", label: "마감" },
          ].map((item) => (
            <Link
              key={item.label}
              href={link({ status: item.value })}
              className={`chip ${params.status === item.value ? "is-on" : ""}`}
              aria-current={params.status === item.value ? "true" : undefined}
            >
              {item.label}
            </Link>
          ))}
        </div>
      </div>

      <p className="mt-4 text-[13px] text-[var(--text-muted)]">
        <strong className="figure-inline">{filtered.length}</strong>건
        {params.q ? ` · “${params.q}” 검색` : ""}
      </p>

      {filtered.length === 0 ? (
        <div className="card mt-3 border border-[var(--border)] p-8 text-center">
          <p className="text-[14px] font-bold">조건에 맞는 공고가 없습니다.</p>
          <p className="mt-1 text-[13px] text-[var(--text-muted)]">검색어를 줄이거나 분야·지역 필터를 풀어 보세요.</p>
          <Link href="/programs" className="btn btn-ghost mt-4 h-9 text-[13px]">전체 보기</Link>
        </div>
      ) : (
        <ul className="mt-3 grid gap-2.5">
          {filtered.map((program) => (
            <li key={program.id}>
              <Link
                href={`/programs/${encodeURIComponent(program.id)}`}
                className="card card-hover block border border-[var(--border)] p-4"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  {statusBadge(program)}
                  <span className="badge badge-muted">{program.category || "분야"}</span>
                  {program.limit_text || program.guide?.limit_text ? (
                    <span className="badge badge-muted">한도 {program.limit_text || program.guide?.limit_text}</span>
                  ) : program.documents?.length || program.guide?.documents?.length ? (
                    <span className="badge badge-muted">공고문 정리</span>
                  ) : null}
                  <span className="break-keep text-[12.5px] text-[var(--text-subtle)]">{program.region}</span>
                  <span className="ml-auto text-[12px] text-[var(--text-subtle)]">조회 {program.views.toLocaleString("ko-KR")}</span>
                </div>
                <p className="mt-1.5 text-[15px] font-bold leading-snug text-[var(--text)]">{program.name}</p>
                <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                  {program.provider}
                  {program.agency ? ` · ${program.agency}` : ""}
                </p>
                <p className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-[var(--text-muted)]">{program.summary}</p>
                <p className="mt-1.5 text-[12.5px] font-semibold text-[var(--text-subtle)]">{periodText(program)}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {/* 목록 광고 — 공고 목록을 다 읽은 자리 */}
      <AdGate surface="grid" slot="list-feed" />

      <p className="mt-6 text-[12px] leading-relaxed text-[var(--text-subtle)]">
        출처: 기업마당(중소벤처기업부) 지원사업정보 공개 API · 마감된 공고는 제공되지 않습니다 · 공고 원문과 첨부는 각 공고의 원문 링크에서 확인하세요.
      </p>
    </div>
  );
}
