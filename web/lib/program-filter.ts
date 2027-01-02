/**
 * 공고 목록의 **거르기·정렬·표시 규칙** — DB·Next 를 모르는 순수 함수만 둔다.
 *
 * 서버(lib/programs.ts)와 브라우저(components/ProgramsBrowser.tsx)가 같은 규칙을 쓴다.
 * 목록 화면이 `searchParams` 를 서버에서 읽으면 요청마다 SSR 이 되어 Workers 무료 플랜 CPU 10ms 를 넘겼기
 * 때문에, 거르는 일은 브라우저가 하게 옮겼다(docs/isr-cache.md). 규칙이 두 벌이 되지 않도록 여기 한 곳에 둔다.
 *
 * 그래서 이 파일은 `Program` 전체가 아니라 **목록 카드에 필요한 필드만** 받는다 — 브라우저로 보내는 JSON 을
 * 카드에 쓰는 값으로 줄이기 위해서다.
 */

/** 목록 카드가 쓰는 최소 필드 — 카드의 배지·기간·검색어·정렬 판정에 필요한 값만 */
export interface FilterableProgram {
  category: string;
  region: string;
  apply_start: string | null;
  apply_end: string | null;
  name: string;
  summary: string;
  provider: string;
  agency: string;
  hashtags: string[];
  /** DB 상태 — `closed`/`expired` 는 날짜와 상관없이 마감으로 본다(이중 방어) */
  status?: string | null;
  /** 최신순 정렬용 — 원문 수정일 (YYYY-MM-DD HH:MM:SS 또는 YYYY-MM-DD) */
  updated_at?: string | null;
  /** 인기순 정렬용 — 조회수 */
  views?: number;
  /** 공고문에서 뽑은 마감 시각(HH:MM) — 날짜 칸 apply_end 와 따로 둔다 (2026-12-21) */
  deadline_time?: string | null;
  /** 공고문에서 뽑은 기간 한 줄(guide.apply_note) — `대리대출 1/4 · … 접수 개시`, `사업별 상이 — …` (2027-01-01) */
  apply_note?: string | null;
}

/** 오늘 날짜(한국) — 빌드 시점이 아니라 그리는 시점 기준으로 D-day 를 다시 계산하려고 문자열로 둔다 */
export function todayKst(): string {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

export function daysLeft(end: string | null, today = todayKst()): number | null {
  if (!end) return null;
  const diff = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  return Number.isFinite(diff) ? diff : null;
}

export function statusOf(
  program: Pick<FilterableProgram, "apply_start" | "apply_end" | "status"> &
    Partial<Pick<FilterableProgram, "name" | "summary">> & { apply_method?: string | null },
  today = todayKst(),
): ProgramStatus {
  const left = daysLeft(program.apply_end, today);
  if (left !== null && left < 0) return "closed";
  /**
   * 시작일이 오늘보다 뒤 — **접수 예정**이다 (2026-12-17).
   *
   * 128332 는 신청 기간이 `2027-01-04 ~ 2027-02-26` 인데도 화면이 `접수중` 이었다. 저장된 상태가
   * `open`(그 전날 수집값)이었고, 이 함수가 `apply_start` 를 보지 않고 마감일만 봤기 때문이다.
   * 기간이 지난 공고를 `마감` 으로 내리는 것과 같은 이치로, 기간이 오지 않은 공고는 `접수 예정` 으로 적는다.
   * 2027-01-04 공고를 "지금 신청하세요"로 보여 주면 신청하러 간 사람이 빈손으로 돌아온다.
   */
  const untilStart = daysLeft(program.apply_start, today);
  if (untilStart !== null && untilStart > 0) return "upcoming";
  if (left === null) {
    // 파이프라인이 공고문의 "자금 소진 시까지"를 읽어 status='always' 로 넣은 공고(2026-12-06).
    // 시작일만 있으면 '접수 중'이 되는데, 끝이 없는 상시 접수는 그렇게 부르는 편이 정확하다.
    const stored = (program.status ?? "").toLowerCase();
    if (stored === "always") return "always";
    // 선착순·예산 소진 시까지 — 상시 접수와 구분해 배지에 그대로 적는다(2026-12-11)
    if (stored === "firstcome") return "firstcome";
    if (program.apply_start) return "open";
    if (isAlwaysOpen(program)) return "always";
    return isFirstCome(program) ? "firstcome" : "unknown";
  }
  return left <= 7 ? "soon" : "open";
}

/**
 * '선착순·예산 소진 시까지' 공고인가 — 마감일 없이 본문에 그렇게 적힌 공고(2026-12-11).
 *
 * 127733 전남광주 수산 수출 공고는 공고문 "선착순 모집이라 예산이 소진되면 조기 마감"이라 적혀
 * 있는데도 `기간 확인` 배지를 달아, 마감 압박이 사라지고 우선순위에서 밀렸다.
 * `소속 소진` 뿐 아니라 `자금 소진·조기 마감`도 같은 뜻으로 본다.
 */
export function isFirstCome(
  program: Partial<Pick<FilterableProgram, "name" | "summary">> & { apply_method?: string | null },
): boolean {
  return FIRST_COME.test(`${program.name ?? ""} ${program.summary ?? ""} ${program.apply_method ?? ""}`);
}

/**
 * '상시 접수' 공고인가 — 날짜 없이 이름·본문에 `상시 모집`·`상시 접수` 처럼 적힌 경우(2026-12-05).
 *
 * `상시` 두 글자만 보면 `상시근로자 5인 미만`·`상시고용` 같은 조건 문구까지 걸려 엉뚱한 공고가 상시가 된다.
 * 그래서 뒤에 모집·공고·접수·신청·지원이 붙은 말만 본다.
 */
export function isAlwaysOpen(
  program: Partial<Pick<FilterableProgram, "name" | "summary">> & { apply_method?: string | null },
): boolean {
  return ALWAYS_OPEN.test(`${program.name ?? ""} ${program.summary ?? ""} ${program.apply_method ?? ""}`);
}

/** 배지 색 — 상시 접수도 접수 중과 같은 색으로 본다 */
export function statusBadgeClass(status: ProgramStatus): string {
  if (status === "soon") return "badge-danger";
  // 선착순 — 지금 접수 중이지만 "서둘러라"를 색으로도 알린다
  if (status === "firstcome") return "badge-warn";
  // 접수 예정 — 아직 신청할 수 없다는 것을 색으로도 구분한다(접수 중과 같은 초록으로 두지 않는다)
  if (status === "upcoming") return "badge-accent";
  return status === "open" || status === "always" ? "badge-ok" : "badge-muted";
}

export const STATUS_LABEL: Record<string, string> = {
  open: "접수중",
  upcoming: "접수 예정",
  soon: "마감임박",
  always: "상시 접수",
  firstcome: "예산 소진 시까지(선착순)",
  closed: "마감",
  unknown: "기간 확인",
};

/** 공고 상태 — 목록·상세·추천이 같은 값을 쓴다 */
export type ProgramStatus = "open" | "upcoming" | "soon" | "always" | "firstcome" | "closed" | "unknown";

// `상시 모집`·`상시 공고`·`상시 접수` 만 — `상시근로자`·`상시고용` 은 제외
const ALWAYS_OPEN = /상시\s*(?:모집|공고|접수|신청|지원)/;

// 선착순·예산 소진 — 공고문이 "선착순 모집이라 예산이 소진되면 조기 마감" 처럼 적는 말
const FIRST_COME = /선착순|예산\s*(?:소진|범위|한도)|자금\s*소진|소진\s*시(?:까지)?|조기\s*마감/;

/** 남은 날 표시 — '오늘 마감' · 'D-3' */
export function daysLeftLabel(left: number | null): string {
  if (left === null) return "상시";
  if (left < 0) return "마감";
  if (left === 0) return "오늘 마감";
  return `D-${left}`;
}

/**
 * 배지 문구 — `오늘 마감` · `마감임박 D-3` · `접수 예정 D-12` · `접수중` · `마감` (2026-12-07 통일, 2026-12-17 접수 예정 추가)
 *
 * 마감일 당일을 `마감임박 D-0` 으로 쓰면 읽는 사람이 `D-0` 을 해석해야 한다. 다른 세 사이트처럼
 * 오늘 끝나는 공고는 **`오늘 마감`** 한 마디로 쓴다(4개 사이트 공통 표기 규칙).
 * 상세·목록·홈·허브가 모두 이 함수를 거친다 — 같은 공고가 화면마다 다르게 읽히지 않게.
 *
 * `startLeft`(시작까지 남은 날)를 넘기면 접수 예정 공고를 `접수 예정 D-12` 로 적는다. 넘기지 않는
 * 화면에서는 `접수 예정` 만 나간다 — 문구가 틀리지는 않고, 덜 자세할 뿐이다.
 */
export function deadlineBadgeText(
  status: ProgramStatus,
  left: number | null,
  startLeft: number | null = null,
  deadlineTime: string | null = null,
): string {
  if (status === "soon" && left !== null) {
    if (left <= 0) return deadlineTime ? `오늘 ${deadlineTime} 마감` : "오늘 마감";
    // 마감 시각이 있으면 배지에도 병기 — "마감임박 D-3 · 17:00" (2026-12-21)
    return `마감임박 D-${left}${deadlineTime ? ` · ${deadlineTime}` : ""}`;
  }
  if (status === "upcoming") return startLeft !== null && startLeft > 0 ? `접수 예정 D-${startLeft}` : STATUS_LABEL.upcoming;
  return STATUS_LABEL[status] ?? "";
}

/** 신청 마감 칸 문구 — 상태·오늘 날짜로 다시 센다(캐시된 화면에서도 마감이 늦게 보이지 않게) */
export function deadlineText(
  program: Pick<FilterableProgram, "apply_start" | "apply_end"> &
    Partial<Pick<FilterableProgram, "deadline_time" | "apply_note">>,
  status: ProgramStatus,
  left: number | null,
): string {
  if (status === "closed") return "마감";
  if (status === "soon" && left !== null) {
    // 2026-12-15: 라벨은 '신청 기간'인데 마감임박이면 마감일만 나와 시작일이 사라졌다
    // (`신청 기간 2026-12-18 (D-3)`). 시작일이 있으면 `2026-12-08 ~ 2026-12-18 (D-3)` 로 병기한다.
    const end = `${program.apply_end ?? "확인"}${program.deadline_time ? ` ${program.deadline_time}까지` : ""} (${daysLeftLabel(left)})`;
    return program.apply_start ? `${program.apply_start} ~ ${end}` : end;
  }
  return periodText(program, status);
}

/**
 * 마감된 공고인가 — **날짜와 DB 상태 둘 다** 본다.
 *
 * 파이프라인이 마감 공고를 DB 에서 지우지 않고 `status='closed'`(또는 다른 경로의 `expired`)로 남겨 두므로,
 * 수집이 잠시 멈춰 status 가 늦게 따라와도 `apply_end < 오늘` 이면 마감으로 판정한다.
 * 반대로 status 가 먼저 내려갔는데 날짜가 남아 있는 경우도 마감으로 본다.
 * 이 함수 하나만 통과하면 목록·검색·추천·허브·사이트맵·RSS 어디에도 나가지 않는다.
 */
export function isExpired(
  program: Pick<FilterableProgram, "status" | "apply_start" | "apply_end">,
  today = todayKst(),
): boolean {
  const status = (program.status ?? "").toLowerCase();
  if (status === "expired" || status === "closed") return true;
  return statusOf(program, today) === "closed";
}

/** 선착순 공고가 이만큼(일) 지났으면 '오래된 공고' — 잔여 예산을 확인하라는 배지·안내를 단다 (2026-12-21) */
export const STALE_FIRSTCOME_DAYS = 60;
export const STALE_FIRSTCOME_LABEL = "오래된 공고 · 잔여 예산 확인";

/**
 * 공고일(시작일)이 60일 넘게 지난 선착순 공고인가 (2026-12-21).
 *
 * 126944·126774·126835·126984·128280 — 9~10월에 올라온 선착순 공고가 오늘 '신규'처럼 공개돼
 * 카드에는 `2026-10-01 ~ 예산 소진 시까지(선착순)` 만 보였다. 잔여 예산이 이미 없을 수 있다는 것을
 * 배지·상세 안내로 알린다.
 */
export function isStaleFirstCome(
  program: Pick<FilterableProgram, "apply_start" | "apply_end" | "status"> &
    Partial<Pick<FilterableProgram, "name" | "summary">> & { apply_method?: string | null },
  today = todayKst(),
): boolean {
  if (statusOf(program, today) !== "firstcome" || !program.apply_start) return false;
  const age = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${program.apply_start}T00:00:00Z`)) / 86400000);
  return Number.isFinite(age) && age >= STALE_FIRSTCOME_DAYS;
}

/** 목록 필터 조건 */
export interface ProgramFilter {
  category?: string;
  region?: string;
  status?: string;
  q?: string;
}

// ── 소상공인과 무관한 공고 — 기본 목록에서 숨긴다 (2026-12-04)
//
// 수집(pipeline/src/biz_data/selection.py)이 새 공고를 거르지만, 그 전에 DB에 쌓인 공고가 남아 있다.
// 같은 기준의 제목 판정을 여기에도 두어 옛 공고가 목록·허브·사이트맵에 섞이지 않게 한다.
const SMALL_BIZ_HINTS = ["소상공인", "자영업", "개인사업자", "소진공", "소공인", "전통시장", "상점가", "골목", "사장님"];
const OUT_OF_SCOPE_WORDS = [
  "유기질비료",
  "청년어촌",
  "청년어업인",
  "어촌정착",
  "수산자원",
  "수산공익",
  "수산업",
  "수산물",
  "농수산",
  "농수산물",
  "어업인",
  "양식어가",
  "농업경영체",
  "유기농업자재",
  "농가",
  "귀농",
  "귀어",
  "임업",
  "임산물",
  "축산",
  "스마트팜",
  "농기계",
  "농작물",
  // 2026-12-17 — 시군별 농업 단독 공고가 목록·API 에 남아 있었다(청년창업농 8건·원예특작 1건 등).
  // 수집 필터(pipeline/src/biz_data/selection.py OUT_OF_SCOPE_KEYWORDS)와 같은 낱말을 쓴다.
  "청년창업농",
  "청년농업인",
  "농업인",
  "원예특작",
  "시설원예",
  "노지채소",
  "과수",
  "AI데이터센터",
  "데이터센터",
  // 2026-12-27 — 시군 농업·에너지 단독 공고(여수시 농업기술보급·진주시 농산물 유통분야·AI 기반 분산에너지 특화지역).
  // 수집 필터(selection.py OUT_OF_SCOPE_KEYWORDS)와 같은 목록. `공동영농` 은 공개 128370 까지 빠져 넣지 않는다.
  "농업기술보급",
  "분산에너지 특화지역",
  "농산물 유통분야",
  // 2026-12-28 — 시군 농업 단독 공고(산청군 농산물 건조기·저온저장고, 강원 농촌융복합 기능보강).
  // 수집 필터(selection.py OUT_OF_SCOPE_KEYWORDS)와 같은 목록.
  "농산물 건조기",
  "저온저장고",
  "농촌융복합",
  "농업법인",
];

/** 소상공인과 무관한 공고인가 — 제목·해시태그에 다른 업종 낱말만 있고 소상공인 낱말이 없을 때만 true
 *
 * 요약(summary)은 보지 않는다 — 중소기업·창업 공고의 사업개요에도 '농가'·'연구기관' 같은 말이
 * 흔히 나와 멀쩡한 공고를 지운다(2026-12-04 스냅샷 118건으로 확인).
 *
 * 판정은 제목·해시태그만 보므로 카드마다 결과가 바뀌지 않는다 — 객체에 붙은 WeakMap 에 한 번 만 담아,
 * 목록을 거를 때마다 낱말 40여 개를 다시 찾지 않는다(2026-12-17). 카드 목록을 만들 때 이미 한 번 돌기
 * 때문에(program-list.buildCards) 요청 때는 값을 꺼내기만 한다.
 */
const SCOPE_CACHE = new WeakMap<object, boolean>();

export function isOffTopic(program: Pick<FilterableProgram, "name" | "hashtags">): boolean {
  const cached = SCOPE_CACHE.get(program);
  if (cached !== undefined) return cached;
  const text = `${program.name} ${(program.hashtags ?? []).join(" ")}`;
  const result = SMALL_BIZ_HINTS.some((word) => text.includes(word))
    ? false
    : OUT_OF_SCOPE_WORDS.some((word) => text.includes(word));
  SCOPE_CACHE.set(program, result);
  return result;
}

/** 검색어가 들어가는 칸을 소문자 한 줄로 만들어 둔다 — 카드마다 한 번만(2026-12-17)
 *
 * 예전에는 `?q=` 요청마다 카드 316장의 이름·요약·기관·해시태그·지역을 새로 이어 붙이고 소문자로
 * 바꿨다(실측 2.1ms/회). Workers 무료 플랜 CPU 10ms 안에서 이 일이 작지 않고, 크롤러가 검색 주소를
 * 거듭 부르면 그대로 쌓였다. 만들어 둔 줄은 카드 객체에 붙은 WeakMap 에 두므로 브라우저로 내려가는
 * JSON 에는 늘지 않고, 카드 목록은 시작할 때(`lib/program-list.ts` 의 `primeSearchText`) 한 번 데운다.
 *
 * 2026-12-30: 줄을 만들 때 **필드마다 띄어쓰기를 지운다**. 12-30 통합 점검: `?q=통합공고` 는 2건,
 * `?q=통합 공고` 는 6건(무관 4건 섞임), `?q=수출 성장 패키지` 는 **0건** 인데 `?q=수출성장패키지` 는
 * 3건이었다. 공고 제목·요약은 `수출성장패키지`·`통합 공고` 처럼 붙여 쓰기도 띄어 쓰기도 해서,
 * 이용자가 띄어 쓴 대로 찾으면 있는 공고를 못 찾았다(같은 뜻인데 결과가 다름 = 검색이 고장 난 것처럼
 * 읽힌다). 검색어(`filterPrograms` 의 `q`)와 검색 대상 양쪽에서 공백을 지워 비교하면
 * `통합공고`↔`통합 공고`, `수출 성장 패키지`↔`수출성장패키지` 가 같은 결과를 낸다.
 * 필드 사이는 보이지 않는 글자(\u0000)로 막아 둔다 — 공백을 다 지우면 이름 끝 `통합` 과 요약 첫
 * `공고` 가 이어 붙어 서로 무관한 공고까지 걸린다(예전에 `통합 공고` 가 무관 4건을 물고 온 자리).
 */
const squash = (value: string): string => String(value ?? "").toLowerCase().replace(/\s+/g, "");

const SEARCH_FIELD_SEP = "\u0000";

const SEARCH_TEXT = new WeakMap<object, string>();

function searchTextOf(program: FilterableProgram): string {
  const cached = SEARCH_TEXT.get(program);
  if (cached !== undefined) return cached;
  const text = [
    program.name,
    program.summary,
    program.provider,
    program.agency,
    program.region,
    ...(program.hashtags ?? []),
  ]
    .map(squash)
    .join(SEARCH_FIELD_SEP);
  SEARCH_TEXT.set(program, text);
  return text;
}

/** 카드 목록을 받은 자리에서 검색 줄을 미리 만들어 둔다 — 첫 검색 요청도 같은 값을 다시 만들지 않게 (2026-12-17) */
export function primeSearchText(rows: FilterableProgram[]): void {
  for (const row of rows) searchTextOf(row);
}

/** 목록 필터 — 분야·지역·검색어·상태
 *
 * 마감된 공고(`isExpired`)는 상태를 고르지 않은 기본 목록에 내보내지 않는다 — 날짜와 DB 상태로 함께 판단한다.
 * 상세·서식 페이지는 참고용으로 남기고, 상태=마감을 고르면 목록에서도 볼 수 있다.
 */
export function filterPrograms<T extends FilterableProgram>(
  rows: T[],
  filter: ProgramFilter,
  today = todayKst(),
): T[] {
  // 2026-12-30: 띄어쓰기를 지우고 비교 — `통합공고` ↔ `통합 공고`, `수출 성장 패키지` ↔ `수출성장패키지`
  const q = squash((filter.q || "").trim());
  return rows.filter((p) => {
    // 소상공인과 무관한 공고(농림·어업·데이터센터 등)는 조건과 상관없이 기본 목록에서 뺐다
    if (isOffTopic(p)) return false;
    if (filter.category && p.category !== filter.category) return false;
    if (filter.region) {
      if (filter.region === "전국") {
        if (p.region !== "전국") return false;
      } else if (!p.region.includes(filter.region)) return false;
    }
    if (filter.status) {
      if (filter.status === "closed") {
        if (!isExpired(p, today)) return false;
      } else if (isExpired(p, today) || statusOf(p, today) !== filter.status) {
        return false;
      }
    } else if (isExpired(p, today)) {
      return false;
    }
    if (q && !searchTextOf(p).includes(q)) return false;
    return true;
  });
}

/** 정렬 3종 — 두 사이트가 같은 이름·같은 순서를 쓴다 */
export type ProgramSort = "deadline" | "latest" | "views";

/** 기본 정렬 — 마감임박순 (2026-12-03 통일) */
export const DEFAULT_SORT: ProgramSort = "deadline";

export const SORT_OPTIONS: { value: ProgramSort; label: string }[] = [
  { value: "deadline", label: "마감임박순" },
  { value: "latest", label: "최신순" },
  { value: "views", label: "인기순(조회순)" },
];

/** 주소의 `?sort=` 값을 아는 값으로 좁힌다 (모르는 값·없음은 기본값) */
export function parseSort(value?: string | null): ProgramSort {
  return SORT_OPTIONS.some((option) => option.value === value) ? (value as ProgramSort) : DEFAULT_SORT;
}

/** 최신순 비교 — 원문 수정일 내림차순, 같으면 이름 */
function byLatest(a: FilterableProgram, b: FilterableProgram): number {
  const ua = (a.updated_at ?? "").slice(0, 10);
  const ub = (b.updated_at ?? "").slice(0, 10);
  if (ua !== ub) return ub.localeCompare(ua);
  return a.name.localeCompare(b.name, "ko");
}

/** 인기순 비교 — 조회수 내림차순, 같으면 최신순 */
function byViews(a: FilterableProgram, b: FilterableProgram): number {
  const diff = (b.views ?? 0) - (a.views ?? 0);
  return diff !== 0 ? diff : byLatest(a, b);
}

/**
 * 정렬 — `마감임박순(기본) · 최신순 · 인기순(조회순)`
 *
 * 마감임박순은 **기한이 있는 공고를 D-day 가 가까운 순**으로 두고, 같은 날이면 최신순,
 * 상시·기간 미상(`apply_end` 없음)은 맨 뒤에 최신순으로 모은다.
 * 마감된 공고는 부르는 쪽에서 이미 걸렀다고 보고 여기서는 순서만 정한다.
 */
export function sortPrograms<T extends FilterableProgram>(rows: T[], sort: ProgramSort = DEFAULT_SORT): T[] {
  const out = [...rows];
  if (sort === "views") {
    out.sort(byViews);
    return out;
  }
  if (sort === "latest") {
    out.sort(byLatest);
    return out;
  }
  out.sort((a, b) => {
    const ea = a.apply_end ?? "";
    const eb = b.apply_end ?? "";
    if (ea && eb) return ea === eb ? byLatest(a, b) : ea.localeCompare(eb);
    if (ea && !eb) return -1;
    if (!ea && eb) return 1;
    return byLatest(a, b);
  });
  return out;
}

/** 목록에 쓰는 분야·지역 목록 — 실제 데이터에 있는 값만 */
export function facets(rows: Pick<FilterableProgram, "category" | "region">[]): { categories: string[]; regions: string[] } {
  const categories = [...new Set(rows.map((p) => p.category).filter(Boolean))].sort();
  const regions = [...new Set(rows.map((p) => p.region).filter(Boolean))].sort((a, b) => (a === "전국" ? -1 : b === "전국" ? 1 : a.localeCompare(b, "ko")));
  return { categories, regions };
}

/**
 * 기간을 연장한 공고인가 — 제목이 그렇게 말할 때만 (2026-12-16).
 *
 * 128377 은 제목이 "… 신청기간 연장" 인데 신청 기간이 `2026-09-28 ~ 2026-12-31` 로 적혔다.
 * 앞 날짜는 **원 공고의 시작일**이라, 마감이 3개월 뒤인 공고처럼 보였다. 표시는 기간을 그대로 두고
 * "(기간 연장)"을 붙인다 — 숫자를 지어내지 않으면서 왜 시작일이 오래전인지 알 수 있게.
 *
 * "유효기간 연장신청"(127848·127849 같은 인증 유효기간 연장 접수)은 공고 기간 연장이 아니다 — 뺀다.
 */
export function isExtendedNotice(name: string | null | undefined): boolean {
  const text = String(name ?? "");
  if (!text || /유효\s*기간\s*연/.test(text)) return false;
  return /(?:신청|접수|모집|공모|지원)?\s*기간\s*연\s*장|기간연장|연\s*장\s*(?:공고|모집|접수)/.test(text);
}

/**
 * 기간 표시 — '2026-11-01 ~ 2026-11-30'
 *
 * 한쪽 날짜만 있는 공고에 `?` 를 채우지 않는다(2026-12-08). `2026-12-01 ~ ?` 는 "끝이 정해지지 않은
 * 접수"가 아니라 **깨진 화면**으로 읽혔다 — 시작일만 있으면 `~ 상시 접수`, 끝만 있으면 `~ 2026-12-31`.
 * 둘 다 없을 때만 상태로 가른다 — 선착순·예산 소진 마감이면 `예산 소진 시까지(선착순)`, 아니면 `기간 확인`.
 *
 * 2026-12-11: 공고문이 선착순·예산 소진 마감이라고 적었으면 상태(firstcome)를 받아
 * `예산 소진 시까지(선착순)` 으로 쓴다 — `기간 확인`은 "기간을 못 찾았다"는 뜻이지
 * "선착순"과 같은 말이 아니다.
 * 2026-12-12: 상태를 안 넘기는 화면(추천 카드·RSS·llms.txt)은 여기서 직접 statusOf 로 다시 센다 —
 * 같은 공고가 화면마다 다른 기간 문구로 읽히지 않게.
 */
export function periodText(
  p: Pick<FilterableProgram, "apply_start" | "apply_end"> &
    Partial<Pick<FilterableProgram, "name" | "summary" | "status" | "deadline_time" | "apply_note">> & {
      apply_method?: string | null;
      guide?: { apply_note?: string | null } | null;
    },
  status?: ProgramStatus,
): string {
  const base = periodBase(p, status);
  // 연장 공고 — 기간 숫자는 공고문 그대로 두고, 왜 시작일이 오래전인지만 덧붙인다
  return p.apply_end && isExtendedNotice(p.name) ? `${base} (기간 연장)` : base;
}

/**
 * 기간 한 줄의 같은 조각을 하나로 — `17:00 마감 · 17:00 마감` → `17:00 마감` (2027-01-02).
 *
 * 규칙 가공이 같은 조각을 두 번 붙인 공고 40건(활성 31)이 API `applyNote`·기간 문구에 그대로 나갔다
 * (AI 해설 경로 `ai_refine.dedupe_apply_note` 만 정리하고 있었다). 표시·API·llms 를 만드는 이 한 곳에서
 * 띄어쓰기만 다른 같은 조각도 하나만 남긴다 — DB 의 옛 값은 보정 SQL 로 따로 정리한다.
 */
export function cleanApplyNote(note: string | null | undefined): string {
  const text = String(note ?? "").trim();
  if (!text || !text.includes("·")) return text;
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const part of text.split(/\s*·\s*/)) {
    const piece = part.trim();
    const key = piece.replace(/\s+/g, "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    kept.push(piece);
  }
  return kept.join(" · ");
}

/** 기간 한 줄에 함께 보여 줄 공고문 메모 — 카드의 apply_note, 전체 공고(Program)면 guide.apply_note */
function periodNote(p: { apply_note?: string | null; guide?: { apply_note?: string | null } | null }): string {
  return cleanApplyNote(p.apply_note ?? p.guide?.apply_note ?? "");
}

/**
 * 기간 문구에 붙일 만한 메모인가 — 자금별 접수일·회차 일정·사업별 상이처럼 **일정이 담긴** 메모만.
 * `상시 접수`·`예산 소진 시까지` 같은 상태 문구는 예전 기간 문구(`~ 상시 접수`)를 그대로 둔다(2027-01-01).
 */
function periodNoteUsable(note: string): boolean {
  if (!note) return false;
  if (/^(?:상시\s*접수|예산\s*소진\s*시까지(?:\(선착순\))?|연중\s*수시|모집\s*인원\s*충원\s*시까지)$/.test(note)) return false;
  // 마감 시각만 적은 메모(`17:00 마감`)는 일정이 아니라서 기간 칸에 그대로 쓸 수 없다 (그 날짜는 apply_end 에 있다)
  if (/^\d{1,2}:\d{2}\s*마감$/.test(note)) return false;
  return /\d|회차|사업별|일정|접수\s*개시|상이/.test(note);
}

function periodBase(
  p: Pick<FilterableProgram, "apply_start" | "apply_end"> &
    Partial<Pick<FilterableProgram, "name" | "summary" | "status" | "deadline_time" | "apply_note">> & {
      apply_method?: string | null;
      guide?: { apply_note?: string | null } | null;
    },
  status?: ProgramStatus,
): string {
  const note = periodNote(p);
  if (!p.apply_start && !p.apply_end) {
    // 상태를 안 넘긴 화면(추천 카드·RSS·llms.txt)도 배지와 같은 말을 쓰게 — 저장된 status·이름·본문으로 다시 센다.
    // 2026-12-12: 같은 공고가 상세에서는 `기간 확인(예산 소진 시 마감 등)`, 추천 카드에서는 `예산 소진 시까지(선착순)` 로
    // 달리 읽혔다. `예산 소진 시까지`는 선착순 공고만의 말이고, 기간을 못 찾은 공고는 `기간 확인` 한 마디로 둔다.
    const state = status ?? statusOf(p);
    if (state === "firstcome") return STATUS_LABEL.firstcome;
    // 2027-01-02: `status=always`·날짜 없음 공고(11건)는 배지가 `상시 접수` 인데 마감 칸이 `기간 확인` 으로
    // 떨어져 한 카드에 두 말이 섞였다(128638·128634·128620·124273·123669 등). 배지와 같은 말(`상시 접수`)을 쓴다.
    if (state === "always") return STATUS_LABEL.always;
    // 2027-01-01: 통합 공고처럼 사업별 일정이 달라 기간을 한 줄로 못 정한 공고 — 공고문의 안내 문구를 그대로 보여 준다 (128625)
    if (periodNoteUsable(note)) return note;
    return STATUS_LABEL.unknown;
  }
  if (!p.apply_end) {
    // 2026-12-21: 시작일만 있는 공고도 상태(firstcome·always)를 본다 — 9~10월 선착순 공고 5건이
    // `2026-10-01 ~ 상시 접수` 로 읽혀 FAQ "상시 접수입니다"까지 나갔다. 실제는 예산 소진 시까지(선착순).
    const state = status ?? statusOf(p);
    // 2026-12-22: 시작일이 미래인 선착순 공고(128389 — 2027-01-04 ~ 예산 소진 시까지)는 상태가
    // `upcoming`(아직 기간이 오지 않음)이라 위 분기에 닿지 못하고 `~ 상시 접수` 로 읽혔다.
    // 배지는 그대로 `접수 예정` 으로 두되, 기간 문구는 저장 상태(firstcome)나 본문 문구를 보고 선착순으로 적는다.
    const stored = (p.status ?? "").toLowerCase();
    if (state === "firstcome" || (state === "upcoming" && (stored === "firstcome" || isFirstCome(p)))) {
      return `${p.apply_start} ~ ${STATUS_LABEL.firstcome}`;
    }
    // 2027-01-01: 끝 날짜가 없어도 공고문에 자금별·회차별 접수 일정이 있으면 `~ 상시 접수` 대신 그 일정을 적는다 (128599)
    if (periodNoteUsable(note)) return `${p.apply_start} ~ (${note})`;
    return `${p.apply_start} ~ 상시 접수`;
  }
  // 2026-12-21: 공고문에서 읽은 마감 시각(17:00 등)을 날짜 뒤에 병기 — FAQ·캘린더·목록이 같은 문구를 쓴다
  const end = p.deadline_time ? `${p.apply_end} ${p.deadline_time}까지` : p.apply_end;
  if (!p.apply_start) return `~ ${end}`;
  return `${p.apply_start} ~ ${end}`;
}
