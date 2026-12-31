"use client";

/**
 * 지금 신청 가능한 공고 허브(`/open`)의 목록 — **주소 조건 없이** 배포 때 만든 목록을 그대로 쓴다.
 *
 * 서버(`app/open/page.tsx`)가 배포 때 한 번 그리고, 브라우저가 붙으면 오늘 날짜로 D-day·묶음을 다시 센다
 * (components/ProgramsBrowser.tsx 와 같은 방식). `searchParams` 를 서버에서 읽지 않으므로 Workers 무료
 * 플랜 CPU 10ms 를 넘기지 않는다(docs/isr-cache.md).
 *
 * 묶음은 셋 — 마감임박(7일 안) · 접수 중 · 상시·기간 확인. 마감된 공고는 여기에도 나오지 않는다.
 */
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  daysLeft,
  deadlineBadgeText,
  isExpired,
  isStaleFirstCome,
  periodText,
  sortPrograms,
  statusBadgeClass,
  statusOf,
  todayKst,
  daysLeftLabel,
  STALE_FIRSTCOME_LABEL,
  type FilterableProgram,
} from "@/lib/program-filter";
import { limitBadge } from "@/lib/fact-labels";

/** 카드가 그리는 값 — ProgramCardItem 과 같은 모양(허브는 카드 필드를 그대로 받는다) */
export interface OpenHubItem extends FilterableProgram {
  id: string;
  views: number;
  limit_text: string;
  hasDocuments: boolean;
  /** 카드 소개문 — 원문 요약을 다듬은 값(lib/blurb.ts). 없으면 summary 로 대신한다(2026-12-15) */
  blurb?: string;
  /** 금액도 기간도 문서도 못 뽑은 공고 — 카드에 '확인 필요' 배지를 단다 (2026-12-10) */
  needsCheck?: boolean;
  /** 금액이 없는 지정·포상 공고 — '지정·포상(금액 없음)' 배지 (2026-12-20) */
  awardOnly?: boolean;
}

function badgeClass(status: ReturnType<typeof statusOf>): string {
  return statusBadgeClass(status);
}

function Card({ program, day }: { program: OpenHubItem; day: string }) {
  const status = statusOf(program, day);
  const left = daysLeft(program.apply_end, day);
  const startLeft = daysLeft(program.apply_start, day);
  return (
    <li className="min-w-0">
      <Link
        href={`/programs/${encodeURIComponent(program.id)}`}
        className="card card-hover block min-w-0 border border-[var(--border)] p-4"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`badge ${badgeClass(status)}`}>
            {deadlineBadgeText(status, left, startLeft, program.deadline_time ?? null)}
          </span>
          <span className="badge badge-muted">{program.category || "분야"}</span>
          {isStaleFirstCome(program, day) ? (
            <span className="badge badge-warn max-w-full whitespace-normal break-keep">{STALE_FIRSTCOME_LABEL}</span>
          ) : null}
          {limitBadge(program.limit_text) ? (
            // 금액이면 '한도', 지원비율·조건이면 '지원 …' — 칸 이름과 값이 어긋나지 않게 (2026-12-11)
            <span className="badge badge-muted max-w-full whitespace-normal break-keep">{limitBadge(program.limit_text)}</span>
          ) : program.awardOnly ? (
            // 금액이 없는 지정·포상 공고 — '한도 공고문 확인' 대신 뜻을 바로 적는다 (2026-12-20)
            <span className="badge badge-muted">지정·포상(금액 없음)</span>
          ) : program.hasDocuments ? (
            <span className="badge badge-muted">한도 공고문 확인</span>
          ) : program.needsCheck ? (
            // 금액·기간을 못 뽑은 공고 — 숫자가 없는데 카드에 아무 표시도 없으면 빈 칸을 보게 된다
            <span className="badge badge-warn">확인 필요</span>
          ) : null}
          <span className="break-keep text-[12.5px] text-[var(--text-subtle)]">{program.region}</span>
          <span className="ml-auto text-[12px] text-[var(--text-subtle)]">조회 {(program.views ?? 0).toLocaleString("ko-KR")}</span>
        </div>
        <p className="mt-1.5 text-[15px] font-bold leading-snug text-[var(--text)]">{program.name}</p>
        <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
          {program.provider}
          {program.agency ? ` · ${program.agency}` : ""}
        </p>
        <p className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-[var(--text-muted)]">{program.blurb || program.summary}</p>
        <p className="mt-1.5 text-[12.5px] font-semibold text-[var(--text-subtle)]">
          {periodText(program, status)}
          {status === "soon" && left !== null ? ` · ${daysLeftLabel(left)}` : ""}
        </p>
      </Link>
    </li>
  );
}

/** 한 묶음에서 처음 그리는 카드 수 — /open 이 21,000px 까지 길어지던 문제(2026-12-04)
 * 2026-12-20: 15 → 6 장. 서버 HTML 에 묶음마다 15장씩 그려 78장·459KB 였다 — 첫 화면은 6장씩만
 * 그리고 나머지는 '더 보기'로 이어 붙인다(5개 묶음 6장 + 예정 3장 = 33장). */
const GROUP_PAGE = 6;

function Group({
  id,
  title,
  hint,
  rows,
  day,
  moreHref,
  moreLabel,
}: {
  id: string;
  title: string;
  hint: string;
  rows: OpenHubItem[];
  day: string;
  moreHref?: string;
  moreLabel?: string;
}) {
  // 묶음마다 15건부터 — '더 보기'로 15건씩 이어 붙인다(조건이 없는 화면이라 처음 값만 있다)
  const [shown, setShown] = useState(GROUP_PAGE);
  if (rows.length === 0) return null;
  const visible = rows.slice(0, shown);
  const rest = rows.length - visible.length;
  return (
    <section aria-labelledby={id} className="mt-8">
      <div className="section-head">
        <h2 id={id}>
          {title}
          <span className="ml-1.5 text-[13px] font-bold text-[var(--text-subtle)]">{rows.length}건</span>
        </h2>
        {moreHref && moreLabel ? (
          <Link href={moreHref} className="text-[12.5px] font-semibold text-[var(--accent-dark)]">
            {moreLabel}
          </Link>
        ) : null}
      </div>
      <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-subtle)]">{hint}</p>
      {/* grid-cols-1(minmax(0,1fr)) — 카드 안 긴 배지가 칸을 밀어내 390px 화면이 넘치지 않게(2026-12-17) */}
      <ul className="mt-3 grid grid-cols-1 gap-2.5">
        {visible.map((program) => (
          <Card key={program.id} program={program} day={day} />
        ))}
      </ul>
      {rest > 0 ? (
        <button
          type="button"
          className="btn btn-ghost mt-3 h-11 w-full text-[14px] sm:w-auto sm:px-6"
          onClick={() => setShown((value) => value + GROUP_PAGE)}
        >
          {title.split(" — ")[0]} 더 보기 ({rest}건 남음)
        </button>
      ) : null}
    </section>
  );
}

export default function OpenHub({ items, today }: { items: OpenHubItem[]; today: string }) {
  // 배포 때 그린 HTML 과 첫 하이드레이션이 같도록 서버 날짜에서 시작해, 브라우저에서 오늘 날짜로 다시 센다
  const [day, setDay] = useState(today);
  useEffect(() => {
    setDay(todayKst());
  }, []);

  const groups = useMemo(() => {
    const live = items.filter((program) => !isExpired(program, day));
    const soon = sortPrograms(live.filter((program) => statusOf(program, day) === "soon"), "deadline");
    const open = sortPrograms(live.filter((program) => statusOf(program, day) === "open"), "deadline");
    // 접수 예정 — 시작일이 아직 오지 않아 **지금은 신청할 수 없는** 공고(2026-12-17).
    // 예전에는 이 공고가 '접수 중'으로 분류돼 '지금 신청할 수 있는 공고'로 나갔다.
    const upcoming = sortPrograms(live.filter((program) => statusOf(program, day) === "upcoming"), "deadline");
    // '상시 접수'(이름·본문에 상시 모집·상시 공고)와 '기간 확인'(기간 표기가 아예 없음)을 나눈다 (2026-12-05)
    const always = sortPrograms(live.filter((program) => statusOf(program, day) === "always"), "deadline");
    // 선착순·예산 소진 시까지 — 마감 압박을 배지로 먼저 보여 준다(2026-12-11)
    const firstcome = sortPrograms(live.filter((program) => statusOf(program, day) === "firstcome"), "deadline");
    const unknown = sortPrograms(live.filter((program) => statusOf(program, day) === "unknown"), "deadline");
    // 총계는 '지금 신청할 수 있는' 공고 — 접수 예정은 따로 센다(둘을 합쳐 헤더 숫자가 부풀지 않게)
    return { soon, open, upcoming, firstcome, always, unknown, total: live.length - upcoming.length };
  }, [items, day]);

  return (
    <>
      <p className="mt-3 text-[13px] text-[var(--text-muted)]">
        지금 신청할 수 있는 공고 <strong className="figure-inline">{groups.total}</strong>건
        {groups.upcoming.length ? (
          <>
            {" "}
            <span>(아직 시작 전인 접수 예정 {groups.upcoming.length}건은 빼고 셈)</span>
          </>
        ) : null}
        {" · "}마감임박 <strong className="figure-inline">{groups.soon.length}</strong>건
        {" · "}접수 중 <strong className="figure-inline">{groups.open.length}</strong>건
        {" · "}선착순 <strong className="figure-inline">{groups.firstcome.length}</strong>건
        {" · "}상시 접수 <strong className="figure-inline">{groups.always.length}</strong>건
        {" · "}기간 확인 <strong className="figure-inline">{groups.unknown.length}</strong>건
      </p>
      {groups.upcoming.length ? (
        <p className="mt-1 text-[13px] text-[var(--text-muted)]">
          접수 예정 <strong className="figure-inline">{groups.upcoming.length}</strong>건은 시작일이 아직 오지 않아 지금 신청할 수 없어요. 시작일이 오면 ‘접수 중’·‘마감임박’으로 옮겨지고, 아래 ‘접수 예정’ 묶음에서 미리 볼 수 있습니다.
        </p>
      ) : null}

      <Group
        id="open-soon"
        title="마감임박 — 7일 안에 끝나요"
        hint="신청 기간이 일주일 안에 끝나는 공고입니다. 서류 준비에 며칠 걸리니 가장 먼저 확인하세요."
        rows={groups.soon}
        day={day}
        moreHref="/programs?status=soon"
        moreLabel="마감임박 공고 전체 →"
      />
      <Group
        id="open-now"
        title="접수 중"
        hint="지금 접수하고 있는 공고입니다. 마감이 가까운 순으로 놓았습니다."
        rows={groups.open}
        day={day}
        moreHref="/programs?status=open"
        moreLabel="접수 중 공고 전체 →"
      />
      <Group
        id="open-upcoming"
        title="접수 예정 — 아직 열리지 않았어요"
        hint="시작일이 아직 오지 않은 공고입니다. 지금은 신청할 수 없고, 시작일부터 접수합니다 — 서류를 미리 준비해 두면 좋습니다."
        rows={groups.upcoming}
        day={day}
        moreHref="/programs?status=upcoming"
        moreLabel="접수 예정 공고 전체 →"
      />
      <Group
        id="open-firstcome"
        title="선착순 — 예산 소진 시까지"
        hint="마감일은 없지만 공고문이 '선착순'·'예산 소진 시 마감'이라고 적은 공고입니다. 오늘이 늦을 수 있으니 서류를 갖춘 뒤 바로 접수하세요."
        rows={groups.firstcome}
        day={day}
        moreHref="/programs?status=firstcome"
        moreLabel="선착순 공고 전체 →"
      />
      <Group
        id="open-always"
        title="상시 접수"
        hint="공고문에 '상시 모집'처럼 적혀 있어 때를 가리지 않고 신청할 수 있는 공고입니다. 예산이 소진되면 먼저 마감되니 원문에서 한 번 더 확인하세요."
        rows={groups.always}
        day={day}
        moreHref="/programs?status=always"
        moreLabel="상시 접수 공고 전체 →"
      />
      <Group
        id="open-unknown"
        title="기간 확인"
        hint="공고문의 기간 표기가 분명하지 않은 공고입니다. 원문에서 접수 여부를 확인하세요."
        rows={groups.unknown}
        day={day}
        moreHref="/programs?status=unknown"
        moreLabel="전체 보기 →"
      />
    </>
  );
}
