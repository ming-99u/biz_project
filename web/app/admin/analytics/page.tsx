/**
 * 운영자 화면 — 방문 통계 (/admin/analytics).
 *
 * 위쪽: GA4 방문 통계 (lib/ga-report.ts — GA4 Data API 를 서비스 계정으로 읽는다)
 * 아래쪽: 애드센스 수익·성과 (components/AdsenseStats.tsx — AdSense Management API)
 *
 * GA 태그(NEXT_PUBLIC_GA_ID)는 운영 배포에서만 켜지므로 여기 숫자는 운영 사이트 방문만이다(layout.tsx).
 * 값이 없으면 그 칸만 "연결 전" 안내로 두고 나머지는 그대로 보여 준다. 색인·광고 없음.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import AdsenseStats from "@/components/AdsenseStats";
import { currentAdmin } from "@/lib/admin";
import { getAdsenseReport } from "@/lib/adsense-report";
import { getGaReport, type GaSummary } from "@/lib/ga-report";
import { PAGE_TYPE_LABEL, type PageType } from "@/lib/page-type";

export const metadata: Metadata = { title: "방문 통계 (운영자)", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const fmt = (n: number) => Math.round(n).toLocaleString("ko-KR");
const fmtDur = (sec: number) => {
  const s = Math.round(sec);
  return s >= 60 ? `${Math.floor(s / 60)}분 ${s % 60}초` : `${s}초`;
};
const fmtKst = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

function Delta({ cur, prev }: { cur: number; prev: number }) {
  if (!prev) return <span className="text-[var(--text-subtle)]">지난주 데이터 없음</span>;
  const pct = Math.round(((cur - prev) / prev) * 100);
  const color = pct > 0 ? "text-[var(--ok)]" : pct < 0 ? "text-[var(--danger)]" : "text-[var(--text-subtle)]";
  return (
    <span className={color}>
      {pct > 0 ? "▲" : pct < 0 ? "▼" : "–"} {Math.abs(pct)}% <span className="text-[var(--text-subtle)]">지난주 대비</span>
    </span>
  );
}

function Stat({ label, value, cur, prev, k }: { label: string; value: string; cur: GaSummary; prev: GaSummary; k: keyof GaSummary }) {
  return (
    <div className="stat-card">
      <span className="text-[13px] text-[var(--text-muted)]">{label}</span>
      <span className="figure-inline text-[26px] leading-tight">{value}</span>
      <span className="text-[12.5px]">
        <Delta cur={cur[k]} prev={prev[k]} />
      </span>
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="card mt-5 p-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[16px] font-bold tracking-[-0.02em]">{title}</h2>
        {note && <p className="text-[12.5px] text-[var(--text-subtle)]">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function Bars({ rows }: { rows: { label: string; value: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-1.5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[7.5rem_1fr_3.5rem] items-center gap-2">
          <span className="truncate text-[13.5px] text-[var(--text-muted)]" title={r.label}>
            {r.label}
          </span>
          <span className="h-2 rounded-full bg-[var(--surface-subtle)]">
            <span className="block h-2 rounded-full bg-[var(--accent)]" style={{ width: `${(r.value / max) * 100}%` }} />
          </span>
          <span className="figure-inline text-right text-[13.5px]">{fmt(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

export default async function AdminAnalyticsPage({ searchParams }: { searchParams: Promise<{ fresh?: string }> }) {
  const admin = await currentAdmin();
  if (!admin) redirect("/auth/login?callbackUrl=%2Fadmin%2Fanalytics");

  // Next 16 — searchParams 는 Promise 다
  const fresh = (await searchParams)?.fresh === "1";
  const [res, ads] = await Promise.all([getGaReport({ fresh }), getAdsenseReport({ fresh })]);

  return (
    <div className="shell py-8">
      <p className="eyebrow">
        <Link href="/admin" className="hover:underline">
          운영자
        </Link>{" "}
        › 방문 통계
      </p>
      <div className="mt-1 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[clamp(1.4rem,3vw,1.8rem)] font-extrabold tracking-[-0.035em]">방문 통계</h1>
          <p className="mt-1 text-[13px] text-[var(--text-muted)]">
            Google 애널리틱스 · 운영 사이트 방문만
            {res.ok && ` · ${fmtKst(res.report.fetchedAt)} 기준 (10분마다 갱신)`}
          </p>
        </div>
        <nav className="flex flex-wrap gap-2">
          <Link href="/admin/analytics?fresh=1" className="btn btn-ghost text-[14px]">
            지금 새로 불러오기
          </Link>
          <Link href="https://analytics.google.com/" target="_blank" rel="noopener noreferrer" className="btn btn-ghost text-[14px]">
            GA 열기 ↗
          </Link>
          <Link href="/admin" className="btn btn-ghost text-[14px]">
            운영 상태
          </Link>
        </nav>
      </div>

      {!res.ok && res.reason === "not_configured" && (
        <div className="card mt-5 border border-[var(--warn-border)] p-5 text-[14px] leading-relaxed text-[var(--text-muted)]">
          <p className="font-bold text-[var(--text)]">GA4 조회 값이 아직 없어 통계를 불러올 수 없어요.</p>
          <p className="mt-1">
            운영 Worker 시크릿에 <code>{res.missing.join("</code>, <code>")}</code> 를 넣고 다시 배포하면 숫자가 나옵니다.
            태그는 <code>NEXT_PUBLIC_GA_ID</code>(운영 빌드 변수)가 있어야 켜집니다 — docs/measurement.md.
          </p>
        </div>
      )}
      {!res.ok && res.reason === "error" && (
        <div className="card mt-5 border border-[var(--danger-border)] p-5 text-[14px] leading-relaxed">
          <p className="font-bold text-[var(--danger)]">통계를 불러오지 못했어요</p>
          <p className="mt-1 break-all text-[var(--text-muted)]">{res.message}</p>
          {res.serviceEmail && /permission|PERMISSION_DENIED|권한/i.test(res.message) && (
            <p className="mt-2 text-[var(--text-muted)]">
              GA 관리 › 속성 액세스 관리에서 <code className="break-all">{res.serviceEmail}</code> 에 <b>뷰어</b> 권한을 주세요.
            </p>
          )}
        </div>
      )}

      {res.ok &&
        (() => {
          const r = res.report;
          const maxDay = Math.max(1, ...r.daily.map((d) => d.pageViews));
          return (
            <>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="stat-card col-span-2 border-[var(--accent-border)] bg-[var(--accent-soft)] sm:col-span-4">
                  <span className="text-[13px] text-[var(--accent-dark)]">지금 접속 중 (최근 30분)</span>
                  <span className="figure-inline text-[26px] leading-tight text-[var(--accent-dark)]">
                    {r.realtimeUsers === null ? "—" : `${fmt(r.realtimeUsers)}명`}
                  </span>
                </div>
                <Stat label="방문자 (7일)" value={fmt(r.current.activeUsers)} cur={r.current} prev={r.previous} k="activeUsers" />
                <Stat label="방문 수 (7일)" value={fmt(r.current.sessions)} cur={r.current} prev={r.previous} k="sessions" />
                <Stat label="페이지뷰 (7일)" value={fmt(r.current.pageViews)} cur={r.current} prev={r.previous} k="pageViews" />
                <Stat label="평균 머문 시간" value={fmtDur(r.current.avgSessionSec)} cur={r.current} prev={r.previous} k="avgSessionSec" />
              </div>

              <Section title="최근 28일 일별 페이지뷰" note="막대에 마우스를 올리면 방문자·페이지뷰가 보여요">
                {r.daily.length ? (
                  <>
                    <div className="flex h-36 items-end gap-[3px]">
                      {r.daily.map((d) => (
                        <div
                          key={d.date}
                          className="flex-1 rounded-t bg-[var(--accent)] opacity-80 hover:opacity-100"
                          style={{ height: `${Math.max(2, (d.pageViews / maxDay) * 100)}%` }}
                          title={`${d.date.slice(4, 6)}/${d.date.slice(6)} · 방문자 ${fmt(d.users)} · 페이지뷰 ${fmt(d.pageViews)}`}
                        />
                      ))}
                    </div>
                    <div className="mt-1 flex justify-between text-[12.5px] text-[var(--text-subtle)]">
                      <span>
                        {r.daily[0].date.slice(4, 6)}/{r.daily[0].date.slice(6)}
                      </span>
                      <span>오늘</span>
                    </div>
                  </>
                ) : (
                  <p className="text-[14px] text-[var(--text-muted)]">아직 쌓인 데이터가 없어요.</p>
                )}
              </Section>

              <div className="mt-5 grid gap-5 lg:grid-cols-2">
                <Section title="많이 본 페이지 (7일)">
                  {r.topPages.length ? (
                    <ol className="divide-y divide-[var(--border)]">
                      {r.topPages.map((p) => (
                        <li key={p.path} className="flex items-baseline justify-between gap-3 py-1.5">
                          <Link
                            href={p.path}
                            className="min-w-0 truncate text-[14px] text-[var(--text)] hover:underline"
                            title={p.path}
                          >
                            {p.title?.replace(/ \| 비즈모아$/, "") || p.path}
                          </Link>
                          <span className="shrink-0 text-[12.5px] text-[var(--text-subtle)]">
                            <b className="text-[var(--text)]">{fmt(p.pageViews)}</b> 뷰 · {fmt(p.users)}명
                          </span>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="text-[14px] text-[var(--text-muted)]">아직 쌓인 데이터가 없어요.</p>
                  )}
                </Section>

                <div className="grid gap-5">
                  <Section title="어디서 왔나 (7일, 방문 수)">
                    {r.channels.length ? (
                      <Bars rows={r.channels.map((c) => ({ label: c.channel, value: c.sessions }))} />
                    ) : (
                      <p className="text-[14px] text-[var(--text-muted)]">아직 쌓인 데이터가 없어요.</p>
                    )}
                  </Section>
                  <Section
                    title="페이지 유형별 페이지뷰 (7일)"
                    note={
                      r.pageTypes === null
                        ? "GA 관리 › 맞춤 정의에 page_type 을 '이벤트' 범위 맞춤 측정기준으로 등록하면 보여요 (docs/measurement.md)"
                        : undefined
                    }
                  >
                    {r.pageTypes?.length ? (
                      <Bars
                        rows={r.pageTypes.map((t) => ({
                          label: PAGE_TYPE_LABEL[t.type as PageType] ?? t.type,
                          value: t.pageViews,
                        }))}
                      />
                    ) : (
                      <p className="text-[14px] text-[var(--text-muted)]">
                        {r.pageTypes === null ? "맞춤 측정기준 미등록" : "아직 쌓인 데이터가 없어요."}
                      </p>
                    )}
                  </Section>
                </div>
              </div>
            </>
          );
        })()}

      <AdsenseStats ads={ads} />
    </div>
  );
}
