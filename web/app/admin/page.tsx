/**
 * 운영자 홈 (/admin) — 한눈에 보는 운영 상태. 운영자(lib/admin.ts)만.
 *
 * 숫자는 캐시 없이 매 요청 조회한다(lib/admin-overview.ts). 광고 없음·noindex.
 * 옆 사이트(복지모아·교원모아)의 /admin 과 같은 자리·같은 역할이다:
 *   공고·첨부·해설 상태 → 회원·게시판 → 최근 수집 → 계산기 기준값 → 방문 통계(/admin/analytics).
 */
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentAdmin } from "@/lib/admin";
import { categoryHref } from "@/lib/admin-stats";
import { getAdminOverview, type AdminOverview } from "@/lib/admin-overview";

export const metadata: Metadata = { title: "운영자", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const fmt = (n: number) => n.toLocaleString("ko-KR");
/** "2026-12-02T07:41:03+00:00" → "12-02 16:41" (한국 시간) */
function fmtTs(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace("T", " ");
  const parts = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

const SLUG_LABEL: Record<string, string> = {
  funds: "금리표(/funds)",
  repay: "상환 계산기(/calculator/repay)",
  refinance: "대환 계산기(/calculator/refinance)",
  "self-check": "3분 자가진단(/me)",
};

function Stat({ label, value, sub, href }: { label: string; value: string; sub?: string; href?: string }) {
  const body = (
    <div className="stat-card h-full">
      <span className="text-[13px] text-[var(--text-muted)]">{label}</span>
      <span className="figure-inline text-[26px] leading-tight">{value}</span>
      {sub && <span className="text-[12.5px] leading-snug text-[var(--text-subtle)]">{sub}</span>}
    </div>
  );
  return href ? (
    <Link href={href} className="block hover:opacity-90">
      {body}
    </Link>
  ) : (
    body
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

function Row({ label, value, href, hint }: { label: string; value: string; href?: string; hint?: string }) {
  return (
    <li className="flex items-baseline justify-between gap-3 py-1.5">
      <span className="text-[14px] text-[var(--text-muted)]">
        {href ? (
          <Link href={href} className="hover:text-[var(--accent-dark)] hover:underline">
            {label}
          </Link>
        ) : (
          label
        )}
        {hint && <span className="ml-1.5 text-[12.5px] text-[var(--text-subtle)]">{hint}</span>}
      </span>
      <span className="figure-inline text-[15px]">{value}</span>
    </li>
  );
}

export default async function AdminHome() {
  const admin = await currentAdmin();
  if (!admin) redirect("/auth/login?callbackUrl=%2Fadmin");

  const o: AdminOverview | null = await getAdminOverview().catch(() => null);

  return (
    <div className="shell py-8">
      <p className="eyebrow">운영자</p>
      <div className="mt-1 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[clamp(1.4rem,3vw,1.8rem)] font-extrabold tracking-[-0.035em]">운영 상태</h1>
          <p className="mt-1 text-[13px] text-[var(--text-muted)]">
            로그인: {admin} · 숫자는 지금 기준{o && ` (${fmtTs(o.fetchedAt)} 조회)`}
          </p>
        </div>
        <nav className="flex flex-wrap gap-2">
          <Link href="/admin/analytics" className="btn btn-primary text-[14px]">
            방문 통계 →
          </Link>
          <Link href="/programs" className="btn btn-ghost text-[14px]">
            지원사업 목록
          </Link>
          <Link href="/" className="btn btn-ghost text-[14px]">
            사이트 홈
          </Link>
        </nav>
      </div>

      {!o ? (
        <div className="card mt-5 p-5 text-[14px] leading-relaxed text-[var(--text-muted)]">
          <p className="font-bold text-[var(--text)]">집계를 불러오지 못했어요.</p>
          <p className="mt-1">
            DB 연결값(<code>SUPABASE_URL</code>·<code>SUPABASE_SERVICE_KEY</code>)이 없거나, 표를 읽지 못했습니다. 잠시 뒤 새로고침해
            주세요.
          </p>
        </div>
      ) : (
        <>
          {/* ── 공고 요약 ───────────────────────────────────── */}
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat
              label="공고 전체"
              value={fmt(o.programs.total)}
              sub={o.programs.offTopic ? `삭제 제외 · 소상공인 무관 ${fmt(o.programs.offTopic)}건 뺌` : "삭제 제외 · DB 기준"}
            />
            <Stat
              label="접수 중"
              value={fmt(o.programs.open)}
              sub={`마감임박 ${fmt(o.programs.soon)} · 마감 ${fmt(o.programs.closed)}`}
              href="/programs"
            />
            <Stat
              label="첨부 보유"
              value={fmt(o.programs.withAttachment)}
              sub={`본문 파싱 ${fmt(o.attachmentText)}건`}
            />
            <Stat
              label="해설 반영"
              value={fmt(o.programs.withGuide)}
              sub={`한도 문구 ${fmt(o.programs.withLimit)}건`}
            />
          </div>

          {/* ── 공고 상태 · 분야 ───────────────────────────── */}
          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <Section title="공고 상태" note="날짜로 다시 계산한 값 (DB status 칸이 아니라)">
              <ul className="divide-y divide-[var(--border)]">
                <Row label="접수 중" value={fmt(o.programs.open)} href="/programs?status=open" />
                <Row label="접수 예정" hint="시작일이 아직 오지 않음" value={fmt(o.programs.upcoming)} href="/programs?status=upcoming" />
                <Row label="마감임박" hint="7일 이내" value={fmt(o.programs.soon)} href="/programs?status=soon" />
                <Row label="마감" value={fmt(o.programs.closed)} href="/programs?status=closed" />
                <Row label="상시 접수" hint="이름·본문에 상시 모집" value={fmt(o.programs.always)} href="/programs?status=always" />
                <Row label="선착순" hint="예산 소진 시까지 마감" value={fmt(o.programs.firstcome)} href="/programs?status=firstcome" />
                <Row label="기간 확인" hint="마감일 없음" value={fmt(o.programs.unknown)} href="/programs?status=unknown" />
                <Row label="첨부 있음" value={fmt(o.programs.withAttachment)} />
                <Row label="첨부 본문 파싱" value={fmt(o.attachmentText)} />
                <Row label="해설(2차 가공) 반영" value={fmt(o.programs.withGuide)} />
                {/* 목록(/programs)이 거르는 소상공인 무관 공고 — 2026-12-19 전에는 이 수가 '공고 전체'에 섞여
                    366 vs 목록 322 처럼 숫자가 어긋났다 */}
                <Row label="소상공인 무관 (목록에서 뺌)" hint="농림·어업·데이터센터 등" value={fmt(o.programs.offTopic)} />
              </ul>
              <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--text-subtle)]">
                첨부 본문을 못 뽑은 공고는 해설이 &ldquo;공고 확인&rdquo;으로 남습니다. 첨부가 스캔 이미지면 파서가 글자를 읽지 못해요.
              </p>
            </Section>

            <Section title="분야별 공고" note="많은 분야부터">
              {Object.keys(o.programs.byCategory).length ? (
                <ul className="divide-y divide-[var(--border)]">
                  {Object.entries(o.programs.byCategory).map(([name, n]) => (
                    <Row
                      key={name}
                      label={name}
                      value={fmt(n)}
                      href={categoryHref(name)}
                    />
                  ))}
                </ul>
              ) : (
                <p className="text-[14px] text-[var(--text-muted)]">공고가 아직 없어요.</p>
              )}
            </Section>
          </div>

          {/* ── 회원 · 게시판 ──────────────────────────────── */}
          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <Section title="회원" note="biz_members">
              <ul className="divide-y divide-[var(--border)]">
                <Row label="전체" value={fmt(o.members.total)} />
                <Row label="활성" value={fmt(o.members.active)} />
                <Row label="운영자" hint="is_admin" value={fmt(o.members.admin)} />
                <Row label="최근 7일 가입" value={fmt(o.members.weekNew)} />
              </ul>
            </Section>

            <Section title="후기 · 건의 · 댓글" note="biz_community_posts·biz_community_comments">
              <ul className="divide-y divide-[var(--border)]">
                <Row label="후기·꿀팁" value={fmt(o.community.reviews)} href="/community" />
                <Row label="그중 웹 후기" hint="파이프라인이 올린 글" value={fmt(o.community.webReviews)} href="/community" />
                <Row label="건의·제보" value={fmt(o.community.suggestions)} href="/community?category=suggestion" />
                <Row label="댓글" value={fmt(o.community.comments)} />
                <Row label="숨김 글" hint="운영자 숨김" value={fmt(o.community.hidden)} />
              </ul>
            </Section>
          </div>

          {/* ── 최근 수집 ─────────────────────────────────── */}
          <Section title="최근 수집" note="biz_collect_runs · 매일 07:40 GitHub Actions">
            {o.collect.length ? (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>출처</th>
                      <th>시작</th>
                      <th>결과</th>
                      <th className="num">받음</th>
                      <th className="num">새로</th>
                      <th className="num">갱신</th>
                      <th>메시지</th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.collect.map((run, i) => (
                      <tr key={`${run.source}-${run.started_at}-${i}`}>
                        <td className="font-mono text-[13px]">{run.source}</td>
                        <td className="whitespace-nowrap">{fmtTs(run.started_at)}</td>
                        <td>
                          <span className={run.ok ? "badge badge-ok" : "badge badge-danger"}>{run.ok ? "성공" : "실패"}</span>
                        </td>
                        <td className="num">{fmt(run.fetched ?? 0)}</td>
                        <td className="num">{fmt(run.inserted ?? 0)}</td>
                        <td className="num">{fmt(run.updated ?? 0)}</td>
                        <td className="text-[12.5px] text-[var(--text-muted)]">{(run.message ?? "").slice(0, 80)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-[14px] text-[var(--text-muted)]">수집 기록이 아직 없어요.</p>
            )}
          </Section>

          {/* ── 최근 해설 반영 ─────────────────────────────── */}
          <Section title="최근 해설 반영" note="refined_at 최근 6건">
            {o.recentRefined.length ? (
              <ul className="divide-y divide-[var(--border)]">
                {o.recentRefined.map((p) => (
                  <li key={p.id} className="flex items-baseline justify-between gap-3 py-1.5">
                    <Link
                      href={`/programs/${encodeURIComponent(p.id)}`}
                      className="min-w-0 truncate text-[14px] text-[var(--text)] hover:underline"
                      title={p.name ?? p.id}
                    >
                      {p.name ?? p.id}
                    </Link>
                    <span className="shrink-0 text-[12.5px] text-[var(--text-subtle)]">
                      {p.limit_text ? `${p.limit_text.slice(0, 24)} · ` : ""}
                      {fmtTs(p.refined_at)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[14px] text-[var(--text-muted)]">아직 해설이 반영된 공고가 없어요.</p>
            )}
          </Section>

          {/* ── 계산기 기준값 ──────────────────────────────── */}
          <Section title="계산기 기준값 · 금리표" note="biz_calc_rules (금리표는 funds 행 · /funds 화면과 같은 값)">
            <ul className="divide-y divide-[var(--border)]">
              {o.calcRules.map((r) => (
                <li key={r.slug} className="flex flex-wrap items-baseline justify-between gap-2 py-1.5">
                  <span className="text-[14px] text-[var(--text-muted)]">{SLUG_LABEL[r.slug] ?? r.slug}</span>
                  <span className="text-[12.5px] text-[var(--text-subtle)]">
                    적용 {r.effective_from ?? "—"} · 확인 {r.verified_at ?? "—"} · 갱신 {fmtTs(r.updated_at)}
                  </span>
                </li>
              ))}
              {!o.calcRules.length && (
                <li className="py-1.5 text-[14px] text-[var(--text-muted)]">
                  DB 덮어쓰기 없음 — 저장소 기본값(<code>web/data/calc-rules.json</code>)으로 계산합니다.
                </li>
              )}
            </ul>
            <p className="mt-2 text-[13px] text-[var(--text-muted)]">
              금리표: <b className="text-[var(--text)]">{o.funds.quarter ?? "DB 없음"}</b>
              {o.funds.quarter && ` · 상품 ${fmt(o.funds.count)}개 · 갱신 ${fmtTs(o.funds.updatedAt)}`}
            </p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-subtle)]">
              분기마다 <code>web/data/calc-rules.json</code> 을 고치고 <code>python -m biz_data rules</code> 로 DB 에 반영하면
              계산기·금리표가 바로 따라옵니다(docs/calc-rules.md).
            </p>
          </Section>

          {/* ── 규칙·문구 ──────────────────────────────────── */}
          <Section title="2차 가공 규칙·화면 문구" note="DB 편집 화면 없음 — 저장소 문서">
            <p className="text-[13.5px] leading-relaxed text-[var(--text-muted)]">
              비즈모아의 2차 가공 규칙과 화면 문구는 <code>docs/refine-rules.md</code>(와 파이프라인 코드)에서 고칩니다.
              옆 사이트처럼 DB 규칙 표를 화면에서 고치는 방식이 아니라, 문서를 고치고 배포하면 다음 수집·가공부터 적용됩니다.
              계산기 기준값만 DB(<code>biz_calc_rules</code>)를 따로 둡니다 — 위 칸에서 상태를 확인합니다.
            </p>
          </Section>

          {o.warnings.length > 0 && (
            <div className="card mt-5 p-4 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
              <p className="font-bold text-[var(--text)]">일부 숫자를 읽지 못했어요</p>
              <ul className="mt-1 list-disc pl-5">
                {o.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}
