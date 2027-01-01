"use client";

/**
 * 마감 표시 — **브라우저에서 오늘(KST) 날짜로 다시 센다** (2026-12-07).
 *
 * 왜
 *  상세·홈·허브의 HTML 은 배포할 때 한 번 그려서 CDN 에 하루 동안 담긴다(worker.ts 엣지 캐시).
 *  공고 마감일이 그 사이에 지나면, 캐시된 화면에는 이미 끝난 공고가 `마감임박 D-3` 으로 남는다.
 *  목록(`ProgramsBrowser`)·허브(`OpenHub`)는 이미 브라우저에서 날짜를 다시 세지만, 상세는 서버가 그린
 *  배지를 그대로 썼다 — 마감 당일 `D-0` 이 그대로 보이던 자리다(2026-12-07 4개 사이트 통합 점검).
 *
 * 규칙
 *  - 첫 하이드레이션은 서버가 넘긴 날짜(`today`)로 시작해 HTML 과 같게 두고, 그 뒤 오늘 날짜로 한 번 더 센다.
 *  - 문구는 `lib/program-filter.ts` 한 곳에서만 만든다(`deadlineBadgeText`·`deadlineText`) — 화면마다 다르게 읽히지 않게.
 */

import { useEffect, useState } from "react";
import { deadlineBadgeText, deadlineText, daysLeft, statusBadgeClass, statusOf, todayKst } from "@/lib/program-filter";

/** 서버가 그린 날짜에서 시작해 브라우저에서 오늘 날짜로 바꾼다(첫 렌더는 HTML 과 같다) */
function useToday(initial: string): string {
  const [day, setDay] = useState(initial);
  useEffect(() => {
    setDay((previous) => {
      const now = todayKst();
      return previous === now ? previous : now;
    });
  }, []);
  return day;
}

export interface DeadlineProps {
  applyStart?: string | null;
  applyEnd: string | null;
  /** DB 상태(`open`·`always`·`closed` …) — 날짜가 없을 때의 판정에 쓴다 */
  status?: string | null;
  /** 공고문에서 뽑은 마감 시각 HH:MM — 배지·마감 칸에 병기 (2026-12-21) */
  deadlineTime?: string | null;
  /** 공고문에서 뽑은 기간 한 줄(guide.apply_note) — 끝 날짜 없는 공고의 자금별 일정에 쓴다 (2027-01-01) */
  applyNote?: string | null;
  /** 배포 때 서버가 그린 오늘 날짜 */
  today: string;
}

/** 상태 배지 — `오늘 마감` · `마감임박 D-3` · `접수 예정 D-12` · `접수중` … */
export function DeadlineBadge({ applyStart = null, applyEnd, status, deadlineTime = null, today, className = "" }: DeadlineProps & { className?: string }) {
  const day = useToday(today);
  const program = { apply_start: applyStart, apply_end: applyEnd, status };
  const state = statusOf(program, day);
  const left = daysLeft(applyEnd, day);
  // 접수 예정이면 시작까지 남은 날을 함께 적는다 — `접수 예정 D-12` (2026-12-17)
  const startLeft = daysLeft(applyStart, day);
  return <span className={`badge ${statusBadgeClass(state)} ${className}`.trim()}>{deadlineBadgeText(state, left, startLeft, deadlineTime)}</span>;
}

/** 핵심 요약의 '신청 마감' 값 — 마감이 지났으면 `마감`, 오늘이면 `2026-12-07 (오늘 마감)` */
export function DeadlineFact({ applyStart = null, applyEnd, status, deadlineTime = null, applyNote = null, today }: DeadlineProps) {
  const day = useToday(today);
  const program = { apply_start: applyStart, apply_end: applyEnd, status, deadline_time: deadlineTime, apply_note: applyNote };
  return <>{deadlineText(program, statusOf(program, day), daysLeft(applyEnd, day))}</>;
}

/**
 * 배포한 뒤에 마감된 공고 — 캐시된 화면에는 '마감된 공고입니다' 배너도 함께 담기지 않는다.
 * 서버 HTML 과 어긋나지 않도록 처음에는 아무것도 그리지 않고, 브라우저에서 마감을 확인했을 때만 한 줄 알린다.
 */
export function ExpiredNotice({ applyStart = null, applyEnd, status, today }: DeadlineProps) {
  const day = useToday(today);
  const program = { apply_start: applyStart, apply_end: applyEnd, status };
  const closedNow = statusOf(program, day) === "closed";
  const closedAtBuild = statusOf(program, today) === "closed";
  if (!closedNow || closedAtBuild) return null;
  return (
    <p
      role="status"
      className="mt-3 rounded-[12px] border border-[var(--warn-border)] bg-[var(--warn-soft)] px-3.5 py-2.5 text-[13px] leading-relaxed text-[var(--text-muted)]"
    >
      신청 기간이 끝난 공고입니다. 내용은 참고용으로 남겨 두었으니, 지금 신청할 수 있는 공고를 함께 확인하세요.{" "}
      <a href="/open" className="font-semibold text-[var(--accent-dark)] underline underline-offset-2">
        지금 신청 가능한 공고 →
      </a>
    </p>
  );
}
