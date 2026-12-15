"use client";

/**
 * 지원사업 목록(`/programs`) — **주소 조건(`?q=&region=&status=&category=`)으로 정해지는 부분**만 브라우저가 고른다.
 *
 * 왜: 이 화면이 `searchParams` 를 서버에서 읽으면 요청마다 서버가 목록 전체(수백 건)를 다시 그려
 * Workers 무료 플랜 CPU 10ms 를 넘겼다(503 error code 1102, docs/isr-cache.md). 이제 서버는 조건 없는
 * 목록 한 벌을 배포 때 한 번 그리고, 브라우저가 주소를 읽어 거른다 — 홈의 `?cat=`·`?q=` 와 같은 방식
 * (app/useUrlParams.ts: `useSearchParams` 는 정적 HTML 에서 이 트리를 클라이언트에서만 그려 목록이
 * 서버 HTML 에서 사라진다).
 *
 * D-day·접수 상태는 **그리는 시점** 날짜로 다시 센다(`lib/program-filter.ts`). 서버가 그린 HTML 은 배포
 * 시점 날짜라서, 브라우저가 붙으면 오늘 날짜로 한 번 더 그린다(조건이 그대로면 화면만 갱신된다).
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useMemo, useState, type FormEvent } from "react";
import { useUrlParams } from "@/app/useUrlParams";
import AdGate from "@/components/AdGate";
import { LIST_AD_AFTER } from "@/lib/ad-policy";
import {
  daysLeft,
  deadlineBadgeText,
  filterPrograms,
  isExpired,
  parseSort,
  periodText,
  sortPrograms,
  statusBadgeClass,
  statusOf,
  todayKst,
  SORT_OPTIONS,
  type FilterableProgram,
  type ProgramSort,
} from "@/lib/program-filter";
import { limitBadge } from "@/lib/fact-labels";

/**
 * 한 번에 그리는 카드 수 — 146건을 한 화면에 다 늘어놓아 모바일 페이지가 32,000px 이 되던 문제(2026-12-04).
 * 처음 20건만 그리고 '더 보기'로 20건씩 이어 붙인다. 목록은 이미 브라우저가 거르는 화면이라(useSearchParams)
 * 서버 HTML 의 색인 링크에는 영향이 없고, 상세로 가는 링크는 '더 보기' 뒤에서도 그대로 남는다.
 */
const LIST_PAGE = 20;

/** 목록 카드가 그리는 값 — 브라우저로 보내는 JSON 은 이만큼만 */
export interface ProgramCardItem extends FilterableProgram {
  id: string;
  views: number;
  /** 한도 문구(해설에서 뽑은 값 포함) — 없으면 빈 문자열 */
  limit_text: string;
  /** 카드 소개문 — 원문 요약을 다듬은 값(lib/blurb.ts). 없으면 summary 로 대신한다 */
  blurb?: string;
  /** 공고문을 정리해 뒀는지(첨부에서 뽑은 서류·조건) — 한도 문구가 없을 때 대신 보여 준다 */
  hasDocuments: boolean;
  /** 금액도 기간도 문서도 못 뽑은 공고 — '확인 필요' 배지 (2026-12-10) */
  needsCheck?: boolean;
}

function statusBadge(program: ProgramCardItem, today: string) {
  const status = statusOf(program, today);
  const left = daysLeft(program.apply_end, today);
  return <span className={`badge ${statusBadgeClass(status)}`}>{deadlineBadgeText(status, left)}</span>;
}

export default function ProgramsBrowser({
  items,
  categories,
  regions,
  today,
}: {
  items: ProgramCardItem[];
  categories: string[];
  regions: string[];
  /** 배포 때 서버가 그린 날짜 — 첫 하이드레이션이 HTML 과 같도록 시작값으로만 쓴다 */
  today: string;
}) {
  const router = useRouter();
  const [params, setParams] = useUrlParams();
  const category = params.get("category") ?? "";
  const region = params.get("region") ?? "";
  const status = params.get("status") ?? "";
  const query = params.get("q") ?? "";
  // 정렬 3종 — 마감임박순(기본) · 최신순 · 인기순(조회순). 주소가 정하고, 이 화면이 브라우저에서 정렬한다.
  const sort = parseSort(params.get("sort"));

  // 배포 때 그린 HTML 과 첫 하이드레이션이 같도록 서버 날짜에서 시작해, 브라우저에서 오늘 날짜로 다시 센다
  const [day, setDay] = useState(today);
  useEffect(() => {
    setDay(todayKst());
  }, []);

  const [search, setSearch] = useState(query);
  useEffect(() => {
    setSearch(query);
  }, [query]);

  const filtered = useMemo(
    () => sortPrograms(filterPrograms(items, { category, region, status, q: query }, day), sort),
    [items, category, region, status, query, day, sort],
  );
  /** 마감돼서 기본 목록에서 빠진 건수 — 화면의 "건" 수가 왜 전체와 다른지 함께 적는다 */
  const expiredCount = useMemo(() => items.filter((program) => isExpired(program, day)).length, [items, day]);

  // 조건이 바뀌면 처음 20건부터 다시 — 남은 건수를 보여 주고 '더 보기'로 이어 붙인다
  const [shown, setShown] = useState(LIST_PAGE);
  useEffect(() => {
    setShown(LIST_PAGE);
  }, [category, region, status, query, sort]);
  const visible = filtered.slice(0, shown);
  const rest = filtered.length - visible.length;

  // 휴대폰에서는 필터 4줄이 첫 화면을 다 차지해 정작 공고 카드가 화면 아래에서 시작했다 — 접어 둔다
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilters = [category, region, status].filter(Boolean).length;

  /** 조건 링크 — 지금 조건에서 하나만 바꾼 주소 */
  const link = (overrides: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    const merged: Record<string, string | undefined> = { category, region, status, sort, q: query, ...overrides };
    for (const [key, value] of Object.entries(merged)) {
      if (value) next.set(key, value);
    }
    const qs = next.toString();
    return qs ? `/programs?${qs}` : "/programs";
  };

  /**
   * 조건을 바꿔 주소만 갈아 끼운다 — 전체 새로고침·서버 재렌더 없음.
   * (router.push 는 popstate 를 쏘지 않으므로 setParams 로 바뀐 주소를 바로 알려 준다)
   */
  const go = (merged: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(merged)) {
      if (value) next.set(key, value);
    }
    const qs = next.toString();
    setParams(qs);
    router.push(qs ? `/programs?${qs}` : "/programs", { scroll: false });
  };

  /** 검색 버튼 — 링크를 누르지 않아도 같은 주소 규칙을 쓴다 */
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    go({ category, region, status, sort, q: search.trim() });
  };
  /** 정렬 칩 — 누르면 주소(?sort=)가 바뀌고 목록이 그 자리에서 다시 정렬된다 */
  const onSort = (value: ProgramSort) => go({ category, region, status, sort: value, q: query });

  return (
    <>
      {/* 검색 */}
      <form onSubmit={onSubmit} action="/programs" method="get" className="mt-6 flex flex-wrap gap-2">
        <label className="min-w-[220px] flex-1">
          <span className="sr-only">공고 검색</span>
          <input
            className="input"
            name="q"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="공고명·기관·키워드로 찾기 (예: 운전자금, 수출)"
          />
        </label>
        {category ? <input type="hidden" name="category" value={category} /> : null}
        {region ? <input type="hidden" name="region" value={region} /> : null}
        {status ? <input type="hidden" name="status" value={status} /> : null}
        <button type="submit" className="btn btn-primary h-[42px]">검색</button>
      </form>

      {/* 필터 — 조건 조합 주소는 크롤러가 따라가지 않게 nofollow (정본은 /programs) */}
      <button
        type="button"
        className="mt-4 flex h-10 w-full items-center justify-between rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-3.5 text-[13.5px] font-semibold text-[var(--text)] md:hidden"
        aria-expanded={filtersOpen}
        aria-controls="program-filters"
        onClick={() => setFiltersOpen((open) => !open)}
      >
        <span>
          필터{activeFilters > 0 ? ` ${activeFilters}개 적용 중` : " — 분야·지역·상태"}
        </span>
        <span aria-hidden="true" className="text-[var(--text-subtle)]">{filtersOpen ? "접기 ▲" : "펼치기 ▼"}</span>
      </button>
      <div id="program-filters" className={`mt-4 space-y-2 ${filtersOpen ? "block" : "hidden"} md:block`}>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[12.5px] font-bold text-[var(--text-subtle)]">분야</span>
          <Link href={link({ category: undefined })} rel="nofollow" className="chip" aria-current={!category ? "true" : undefined}>전체</Link>
          {categories.map((item) => (
            <Link
              key={item}
              href={link({ category: item })}
              rel="nofollow"
              className={`chip ${category === item ? "is-on" : ""}`}
              aria-current={category === item ? "true" : undefined}
            >
              {item}
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[12.5px] font-bold text-[var(--text-subtle)]">지역</span>
          <Link href={link({ region: undefined })} rel="nofollow" className="chip" aria-current={!region ? "true" : undefined}>전체</Link>
          {regions.slice(0, 12).map((item) => (
            <Link
              key={item}
              href={link({ region: item })}
              rel="nofollow"
              className={`chip ${region === item ? "is-on" : ""}`}
              aria-current={region === item ? "true" : undefined}
            >
              {item}
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[12.5px] font-bold text-[var(--text-subtle)]">상태</span>
          {[
            { value: undefined, label: "전체" },
            { value: "open", label: "접수중" },
            { value: "soon", label: "마감임박" },
            { value: "firstcome", label: "선착순" },
            { value: "always", label: "상시 접수" },
            // 기간을 못 찾은 공고 — 선착순과 섞이지 않게 따로 고를 수 있다(2026-12-12)
            { value: "unknown", label: "기간 확인" },
            { value: "closed", label: "마감" },
          ].map((item) => (
            <Link
              key={item.label}
              href={link({ status: item.value })}
              rel="nofollow"
              className={`chip ${status === item.value ? "is-on" : ""}`}
              aria-current={status === item.value ? "true" : undefined}
            >
              {item.label}
            </Link>
          ))}
        </div>
      </div>

      {/* 정렬 3종 — 목록 위 한 줄. 주소(?sort=)만 바뀌고 서버는 다시 그리지 않는다 */}
      <div className="mt-4 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[12.5px] font-bold text-[var(--text-subtle)]">정렬</span>
        {SORT_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => onSort(option.value)}
            className={`chip ${sort === option.value ? "is-on" : ""}`}
            aria-pressed={sort === option.value}
          >
            {option.label}
          </button>
        ))}
      </div>

      <p className="mt-3 text-[13px] text-[var(--text-muted)]">
        {status === "closed" ? "마감된 공고 " : ""}
        <strong className="figure-inline">{filtered.length}</strong>건
        {rest > 0 ? <span className="text-[var(--text-subtle)]"> 중 {visible.length}건 표시</span> : null}
        {query ? ` · “${query}” 검색` : ""}
        {sort === "deadline" ? " · 마감 가까운 순" : sort === "latest" ? " · 최신 등록순" : " · 조회 많은 순"}
        {status !== "closed" && expiredCount > 0 ? ` · 마감 ${expiredCount}건 제외` : ""}
      </p>

      {filtered.length === 0 ? (
        <div className="card mt-3 border border-[var(--border)] p-8 text-center">
          <p className="text-[14px] font-bold">조건에 맞는 공고가 없습니다.</p>
          <p className="mt-1 text-[13px] text-[var(--text-muted)]">검색어를 줄이거나 분야·지역 필터를 풀어 보세요.</p>
          <Link href="/programs" rel="nofollow" className="btn btn-ghost mt-4 h-9 text-[13px]">전체 보기</Link>
        </div>
      ) : (
        <ul className="mt-3 grid gap-2.5">
          {visible.map((program, index) => (
            <Fragment key={program.id}>
            <li>
              <Link
                href={`/programs/${encodeURIComponent(program.id)}`}
                className="card card-hover block border border-[var(--border)] p-4"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  {statusBadge(program, day)}
                  <span className="badge badge-muted">{program.category || "분야"}</span>
                  {limitBadge(program.limit_text) ? (
                    // 금액이면 '한도', 지원비율·조건이면 '지원 …' — 칸 이름과 값이 어긋나지 않게 (2026-12-11)
                    <span className="badge badge-muted">{limitBadge(program.limit_text)}</span>
                  ) : program.hasDocuments ? (
                    <span className="badge badge-muted">한도 공고문 확인</span>
                  ) : program.needsCheck ? (
                    <span className="badge badge-warn">확인 필요</span>
                  ) : null}
                  <span className="break-keep text-[12.5px] text-[var(--text-subtle)]">{program.region}</span>
                  <span className="ml-auto text-[12px] text-[var(--text-subtle)]">조회 {program.views.toLocaleString("ko-KR")}</span>
                </div>
                <p className="mt-1.5 text-[15px] font-bold leading-snug text-[var(--text)]">{program.name}</p>
                <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                  {program.provider}
                  {program.agency ? ` · ${program.agency}` : ""}
                </p>
                <p className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-[var(--text-muted)]">{program.blurb || program.summary}</p>
                <p className="mt-1.5 text-[12.5px] font-semibold text-[var(--text-subtle)]">{periodText(program, statusOf(program, day))}</p>
              </Link>
            </li>
            {/* 4번째 카드 뒤 — 목록 흐름을 네 개쯤 읽은 쉼표 (2026-12-04) */}
            {LIST_AD_AFTER.has(index) && index + 1 < filtered.length && (
              <li>
                <AdGate surface="grid" slot="list-feed" />
              </li>
            )}
            </Fragment>
          ))}
        </ul>
      )}

      {/* 더 보기 — 한 번에 20건씩. 남은 건수를 함께 적어 끝이 어디인지 보이게 한다 */}
      {rest > 0 ? (
        <div className="mt-3 flex flex-col items-center gap-1.5">
          <button
            type="button"
            className="btn btn-ghost h-11 w-full text-[14px] sm:w-auto sm:px-6"
            onClick={() => setShown((value) => value + LIST_PAGE)}
          >
            공고 더 보기 ({rest}건 남음)
          </button>
          <p className="text-[12px] text-[var(--text-subtle)]">
            {visible.length} / {filtered.length}건 · 조건을 바꾸면 처음부터 다시 보여 드립니다
          </p>
        </div>
      ) : null}
    </>
  );
}
