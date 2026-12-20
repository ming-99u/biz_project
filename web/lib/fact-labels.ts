/**
 * 공고의 '금리'·'한도' 칸 라벨 — 값의 생김새에 따라 이름을 바꾼다.
 *
 * 2026-12-11 점검: 대출이 아닌 지원사업 공고에도 대출 상세처럼 `금리`·`한도` 칸을 그대로 써서,
 *   · 금리 | 사업비의 60%(나머지 40% 자부담)      (128223 울산 중구 환경개선)
 *   · 금리 | 정산 시 집행액의 80%(계획서는 도비 90%)  (127733 전남광주 수산 수출)
 *   · 한도 | 점포 입점 자격 + 임차료 지원(수도·전기 시설 구비)
 * 처럼 칸 이름과 값의 뜻이 어긋났다. 값이 금리(%)가 아니면 `지원 비율`, 금액이 아니면 `지원 내용` 으로
 * 부르고, 목록 배지도 같은 규칙을 쓴다. DB·파이프라인 값은 건드리지 않고 **보여 주는 이름만** 바꾼다
 * (원문에서 뽑은 문구는 그대로 두는 것이 이 사이트의 원칙).
 *
 * 이 파일은 import 가 없다 — tests/fact-labels.test.cjs 가 그대로 실행한다.
 */

/** 금액 문구인가 — 숫자 + 원/만원/억 이 있는가 (`사업비의 60%`, `점포 입점 자격` 은 아니다) */
export function isAmountText(text?: string | null): boolean {
  const raw = String(text ?? "").trim();
  if (!raw) return false;
  return /\d[\d,]*(?:\.\d+)?\s*(?:억원|억|천만원|천만|백만원|백만|만원|만|원)/.test(raw);
}

/** 비율 문구인가 — `60%`, `연 3.2%` 처럼 퍼센트가 있는가 */
export function isRateText(text?: string | null): boolean {
  return /\d+(?:\.\d+)?\s*%/.test(String(text ?? ""));
}

/** 진짜 대출 금리인가 — `연 3.2%`, `기준금리+가산` 처럼 금리라고 부를 수 있는 값만 */
export function isLoanRate(text?: string | null): boolean {
  const raw = String(text ?? "").trim();
  if (!raw || !isRateText(raw)) return false;
  // 지원비율·자부담·이차보전은 금리가 아니다 (2026-12-14: '이차보전 연 4%'가 '연 4' 때문에 금리로 읽혔다)
  if (/(지원|보조|자부담|사업비|보조금|집행액|계획서|이차\s*보전|이자\s*지원|이자\s*비용|보전|차감|지원율)/.test(raw)) return false;
  return /(연\s*\d|금리|기준금리|가산|고정|변동|%p)/.test(raw);
}

/**
 * 상세 '핵심 요약'의 금리 칸 — 값이 금리가 아니면 라벨을 바꾼다.
 * 반환값이 null 이면 그 칸을 그리지 않는다.
 */
export function rateFact(text?: string | null): { label: string; value: string } | null {
  const raw = String(text ?? "").trim();
  if (!raw) return null;
  if (isLoanRate(raw)) return { label: "금리", value: raw };
  if (isRateText(raw)) return { label: "지원 비율", value: raw };
  // 금리도 비율도 아니면 조건 문구다 — '금리'라고 부르면 거짓말이 된다
  return { label: "지원 조건", value: raw };
}

/**
 * 상세 '지원 금액' 칸 — 금액이 아니면 `지원 내용` 으로 부른다.
 * (예: `점포 입점 자격 + 임차료 지원(수도·전기 시설 구비)`)
 */
export function amountFact(text?: string | null): { label: string; value: string } | null {
  const raw = String(text ?? "").trim();
  if (!raw) return null;
  if (isAmountText(raw)) return { label: "지원 금액", value: raw };
  if (isRateText(raw)) return { label: "지원 비율", value: raw };
  return { label: "지원 내용", value: raw };
}

/**
 * 목록 카드의 한도 배지 — 예전에는 무조건 `한도 {값}` 이었다.
 *   금액   → `한도 1,000만원`
 *   비율   → `지원 60%`
 *   그 외  → `지원 내용 …` (배지가 길어지지 않게 24자에서 끊는다)
 */
export function limitBadge(text?: string | null, max = 24): string | null {
  const raw = String(text ?? "").trim();
  if (!raw) return null;
  if (isAmountText(raw)) return `한도 ${raw}`;
  if (isRateText(raw)) return `지원 ${clip(raw, max)}`;
  return `지원 내용 ${clip(raw, max)}`;
}

function clip(text: string, max: number): string {
  const value = text.replace(/\s+/g, " ").trim();
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

/**
 * 금액이 없는 **지정·포상** 공고인가 — 한도 문구가 빈 카드에 `한도 공고문 확인` 대신
 * `지정·포상(금액 없음)` 배지를 달아 헛클릭·오해를 줄인다 (2026-12-20: 128463 벤처나라 지정·128454 BI 지정·127806 포상).
 * 제목·해시태그·해설 한 줄에 `포상`·`지정`(지정학적 같은 진입어 제외)이 있거나,
 * 요약이 `(지정)`·`지정 신청·공고·모집·계획·심사·제도`를 말할 때만이다 — 첨부 서류·다른 사업 문구의 `지정받은` 은 뺀다.
 */
const AWARD_HEAD = /포상|지정(?!학)/;
const AWARD_SUMMARY = /\(지정\)|지정\s*(?:신청|공고|모집|계획|심사|제도)/;

export function isDesignationOrAward(input: {
  name?: string | null;
  hashtags?: readonly string[] | null;
  headline?: string | null;
  summary?: string | null;
}): boolean {
  const head = `${input.name ?? ""} ${(input.hashtags ?? []).join(" ")} ${input.headline ?? ""}`;
  if (AWARD_HEAD.test(head)) return true;
  return AWARD_SUMMARY.test(String(input.summary ?? ""));
}
