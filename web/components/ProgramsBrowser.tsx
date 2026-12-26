"use client";

/**
 * 지원사업 목록(`/programs`) — **주소 조건(`?q=&region=&status=&category=`)으로 정해지는 부분**만 브라우저가 고른다.
 *
 * 왜: 이 화면이 `searchParams` 를 서버에서 읽으면 요청마다 서버가 목록 전체(수백 건)를 다시 그려
 * Workers 무료 플랜 CPU 10ms 를 넘겼다(503 error code: 1102, docs/isr-cache.md). 이제 서버는 조건 없는
 * 목록 한 벌을 배포 때 한 번 그리고, 브라우저가 주소를 읽어 거른다 — 홈의 `?cat=`·`?q=` 와 같은 방식
 * (app/useUrlParams.ts: `useSearchParams` 는 정적 HTML 에서 이 트리를 클라이언트에서만 그려 목록이
 * 서버 HTML 에서 사라진다).
 *
 * D-day·접수 상태는 **그리는 시점** 날짜로 다시 센다(`lib/program-filter.ts`). 서버가 그린 HTML 은 배포
 * 시점 날짜라서, 브라우저가 붙으면 오늘 날짜로 한 번 더 그린다(조건이 그대로면 화면만 갱신된다).
 *
 * 2026-12-16 — 넘겨받는 카드는 **첫 20장뿐**이다. 나머지는 화면이 붙은 뒤 `/api/programs` 에서 조용히
 * 받아 이어 붙인다(서버 HTML 이 569KB 였던 것을 40KB 아래로 줄인 이유는 lib/program-list.ts 참고).
 * 그래서 처음 20장은 서버 HTML 에 그대로 있고(색인 링크 유지), 나머지는 받아 오는 대로 필터·검색·
 * 정렬이 예전처럼 전체를 대상으로 동작한다.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useUrlParams } from "@/app/useUrlParams";
import AdGate from "@/components/AdGate";
import { LIST_AD_AFTER } from "@/lib/ad-policy";
import { cardFromApiItem, type ApiProgramItem, type ProgramCardItem } from "@/lib/card-item";
import {
  daysLeft,
  deadlineBadgeText,
  filterPrograms,
  isExpired,
  isStaleFirstCome,
  parseSort,
  periodText,
  sortPrograms,
  statusBadgeClass,
  statusOf,
  todayKst,
  SORT_OPTIONS,
  STALE_FIRSTCOME_LABEL,
  type ProgramSort,
} from "@/lib/program-filter";
import { limitBadge } from "@/lib/fact-labels";

export type { ProgramCardItem } from "@/lib/card-item";

/**
 * 한 번에 그리는 카드 수 — 146건을 한 화면에 다 늘어놓아 모바일 페이지가 32,000px 이 되던 문제(2026-12-04).
 * 처음 20건만 그리고 '더 보기'로 20건씩 이어 붙인다. 서버가 그리는 첫 카드 수도 이 값과 같다
 * (lib/program-list.ts 의 FIRST_PAGE).
 */
const LIST_PAGE = 20;

/** 나머지 카드를 받아 올 때 한 번에 요청하는 건수 — 목록 API 상한과 같다 */
const FETCH_CHUNK = 100;

function statusBadge(program: ProgramCardItem, today: string) {
  const status = statusOf(program, today);
  const left = daysLeft(program.apply_end, today);
  const startLeft = daysLeft(program.apply_start, today);
  return (
    <span className={`badge ${statusBadgeClass(status)}`}>
      {deadlineBadgeText(status, left, startLeft, program.deadline_time ?? null)}
    </span>
  );
}

export default function ProgramsBrowser({
  items,
  total,
  liveCount,
  expiredCount,
  categories,
  regions,
  today,
}: {
  /** 서버가 그린 첫 카드(첫 20장) */
  items: ProgramCardItem[];
  /** 전체 공고 수(마감 포함) */
  total: number;
  /** 지금 신청 가능한 공고 수 — 서버가 센 값 */
  liveCount: number;
  /** 마감된 공고 수 — 서버가 센 값 */
  expiredCount: number;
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

  // ── 나머지 카드 받아 오기 ─────────────────────────────────────
  // 서버는 20장만 주므로 목록 전체(필터·검색·정렬 대상)는 화면이 붙은 뒤에 채운다.
  const [all, setAll] = useState<ProgramCardItem[]>(items);
  const allRef = useRef<ProgramCardItem[]>(items);
  const [loadingAll, setLoadingAll] = useState(items.length < total);
  const pending = useRef<Promise<void> | null>(null);

  const ensureAll = useCallback(async (): Promise<void> => {
    if (allRef.current.length >= total) {
      setLoadingAll(false);
      return;
    }
    if (pending.current) return pending.current;
    const run = (async () => {
      setLoadingAll(true);
      // 서버가 그린 첫 20장을 **버리지 않고** 이어 붙인다.
      //   예전에는 빈 배열에서 시작해 첫 청크로 통째로 덮어썼는데, `include_closed=1` 응답은 마감임박순이라
      //   첫 청크가 이미 마감된 공고 100건이고, 두 번째 청크가 한 번 실패하면 화면이 '마감 100건'만 남아
      //   기본 필터에서 목록이 0건이 됐다(2026-12-16 배포 뒤 /programs 실측). 이제는 어떤 청크가 실패해도
      //   서버가 그린 신청 가능한 카드가 그대로 남는다.
      const byId = new Map<string, ProgramCardItem>(allRef.current.map((item) => [item.id, item] as const));
      for (let offset = 0; offset < total; offset += FETCH_CHUNK) {
        // 한 청크가 실패해도 그 자리에서 포기하지 않는다(CDN·CPU 10ms 순간 실패 대비 한 번 더)
        let rows: ApiProgramItem[] = [];
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            const response = await fetch(`/api/programs?limit=${FETCH_CHUNK}&offset=${offset}&include_closed=1`, {
              headers: { Accept: "application/json" },
            });
            if (!response.ok) continue;
            const data = (await response.json()) as { items?: ApiProgramItem[] };
            rows = Array.isArray(data.items) ? data.items : [];
            break;
          } catch {
            // 다음 시도로 넘어간다
          }
        }
        if (!rows.length) break;
        for (const row of rows) byId.set(row.id, cardFromApiItem(row));
        allRef.current = [...byId.values()];
        setAll(allRef.current);
        if (allRef.current.length >= total) break;
        if (rows.length < FETCH_CHUNK) break;
      }
    })();
    pending.current = run
      .catch(() => {
        // 받지 못해도 첫 20장은 그대로 보여 준다 — '더 보기'를 누르면 다시 시도한다
      })
      .finally(() => {
        pending.current = null;
        setLoadingAll(allRef.current.length < total);
      });
    return pending.current;
  }, [total]);

  // 화면이 붙은 뒤 조용히 채운다 — 첫 그림·색인 링크는 서버 HTML 그대로
  useEffect(() => {
    if (items.length >= total) return;
    const timer = setTimeout(() => void ensureAll(), 400);
    return () => clearTimeout(timer);
  }, [ensureAll, items.length, total]);

  const [search, setSearch] = useState(query);
  useEffect(() => {
    setSearch(query);
  }, [query]);

  const filtered = useMemo(
    () => sortPrograms(filterPrograms(all, { category, region, status, q: query }, day), sort),
    [all, category, region, status, query, day, sort],
  );
  /** 마감돼서 기본 목록에서 빠진 건수 — 화면의 "건" 수가 왜 전체와 다른지 함께 적는다 */
  const expiredCountShown = useMemo(
    () => all.filter((program) => isExpired(program, day)).length,
    [all, day],
  );
  const expired = all.length >= total ? expiredCountShown : expiredCount;
  const hasCondition = Boolean(category || region || status || query);

  // 조건이 바뀌면 처음 20건부터 다시 — 남은 건수를 보여 주고 '더 보기'로 이어 붙인다
  const [shown, setShown] = useState(LIST_PAGE);
  useEffect(() => {
    setShown(LIST_PAGE);
  }, [category, region, status, query, sort]);
  const visible = filtered.slice(0, shown);
  const rest = filtered.length - visible.length;
  /** 아직 나머지를 받는 중이고 조건이 없으면, 화면의 "건" 수는 서버가 센 값을 쓴다 */
  const count = all.length >= total || hasCondition ? filtered.length : liveCount;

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
    // 조건으로 거르려면 목록 전체가 있어야 한다 — 아직이면 받아 온다
    void ensureAll();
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
              onClick={() => void ensureAll()}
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
              onClick={() => void ensureAll()}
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
            // 시작일이 아직 오지 않은 공고 — 목록에서는 초록 `접수중`이 아니라 이 칸으로 모인다(2026-12-17)
            { value: "upcoming", label: "접수 예정" },
            { value: "soon", label: "마감임박" },
            { value: "firstcome", label: "선착순" },
            { value: "always", label: "상시 접수" },
            // 기간을 못 찾은 공고 — 선착순과 섞이지 않게 따로 고를 수 있다(2026-12-13)
            { value: "unknown", label: "기간 확인" },
            { value: "closed", label: "마감" },
          ].map((item) => (
            <Link
              key={item.label}
              href={link({ status: item.value })}
              rel="nofollow"
              className={`chip ${status === item.value ? "is-on" : ""}`}
              aria-current={status === item.value ? "true" : undefined}
              onClick={() => void ensureAll()}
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
        <strong className="figure-inline">{count}</strong>건
        {rest > 0 ? <span className="text-[var(--text-subtle)]"> 중 {visible.length}건 표시</span> : null}
        {query ? ` · “${query}” 검색` : ""}
        {sort === "deadline" ? " · 마감 가까운 순" : sort === "latest" ? " · 최신 등록순" : " · 조회 많은 순"}
        {status !== "closed" && expired > 0 ? ` · 마감 ${expired}건 제외` : ""}
        {loadingAll ? <span className="text-[var(--text-subtle)]"> · 목록 불러오는 중…</span> : null}
      </p>

      {filtered.length === 0 ? (
        loadingAll ? (
          // 아직 나머지 목록을 받는 중 — 조건에 맞는 공고가 없다고 단정하지 않는다
          <div className="card mt-3 border border-[var(--border)] p-8 text-center">
            <p className="text-[14px] font-bold">목록을 불러오고 있어요.</p>
            <p className="mt-1 text-[13px] text-[var(--text-muted)]">잠시 뒤 조건에 맞는 공고를 보여 드립니다.</p>
          </div>
        ) : (
          <div className="card mt-3 border border-[var(--border)] p-8 text-center">
            <p className="text-[14px] font-bold">조건에 맞는 공고가 없습니다.</p>
            <p className="mt-1 text-[13px] text-[var(--text-muted)]">검색어를 줄이거나 분야·지역 필터를 풀어 보세요.</p>
            <Link href="/programs" rel="nofollow" className="btn btn-ghost mt-4 h-9 text-[13px]">전체 보기</Link>
          </div>
        )
      ) : (
        <ul className="mt-3 grid grid-cols-1 gap-2.5">
          {visible.map((program, index) => (
            <Fragment key={program.id}>
            {/* min-w-0 — 카드 안의 긴 배지(한도 문구)가 그리드 칸을 밀어내지 않게(모바일 가로 넘침, 2026-12-17) */}
            <li className="min-w-0">
              <Link
                href={`/programs/${encodeURIComponent(program.id)}`}
                className="card card-hover block min-w-0 border border-[var(--border)] p-4"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  {statusBadge(program, day)}
                  <span className="badge badge-muted">{program.category || "분야"}</span>
                  {isStaleFirstCome(program, day) ? (
                    // 2026-12-21: 공고일이 60일 넘게 지난 선착순 공고 — 잔여 예산 확인 안내
                    <span className="badge badge-warn max-w-full whitespace-normal break-keep">{STALE_FIRSTCOME_LABEL}</span>
                  ) : null}
                  {program.superseded ? (
                    // 2026-12-26: 수정·재공고가 따로 공개된 원 공고 — 상세에서 최신 공고로 이어진다
                    <span className="badge badge-warn">수정 공고 있음</span>
                  ) : null}
                  {limitBadge(program.limit_text) ? (
                    // 금액이면 '한도', 지원비율·조건이면 '지원 …' — 칸 이름과 값이 어긋나지 않게 (2026-12-11)
                    // 긴 한도 문구는 줄을 바꿔 들어간다 — 예전에는 nowrap 이라 390px 화면 밖으로 밀렸다(2026-12-17)
                    <span className="badge badge-muted max-w-full whitespace-normal break-keep">{limitBadge(program.limit_text)}</span>
                  ) : program.awardOnly ? (
                    // 금액이 없는 지정·포상 공고 — '한도 공고문 확인' 대신 뜻을 바로 적는다 (2026-12-20)
                    <span className="badge badge-muted">지정·포상(금액 없음)</span>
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
      {rest > 0 || loadingAll || all.length < total ? (
        <div className="mt-3 flex flex-col items-center gap-1.5">
          <button
            type="button"
            className="btn btn-ghost h-11 w-full text-[14px] sm:w-auto sm:px-6"
            disabled={loadingAll && rest === 0}
            onClick={() => {
              setShown((value) => value + LIST_PAGE);
              void ensureAll();
            }}
          >
            {loadingAll && rest === 0
              ? "공고 불러오는 중…"
              : rest > 0
                ? `공고 더 보기 (${rest}건 남음)`
                : "공고 더 보기"}
          </button>
          <p className="text-[12px] text-[var(--text-subtle)]">
            {visible.length} / {count}건 · 조건을 바꾸면 처음부터 다시 보여 드립니다
          </p>
        </div>
      ) : null}
    </>
  );
}
