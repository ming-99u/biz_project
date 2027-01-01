/**
 * 상세 '자주 묻는 질문' — 4개 사이트 공통 포맷(2026-12-14).
 *
 * 왜
 *  gov·edu·home 상세에는 FAQ 블록과 `FAQPage` 구조화 데이터가 있는데 비즈모아만 없었다.
 *  4개 사이트를 오가는 사람에게 한 곳만 다른 모양이었고, 검색·AI 답변에서 '자주 묻는 질문' 리치 결과를
 *  받을 자리도 비어 있었다.
 *
 * 원칙 — **없는 내용을 만들지 않는다**
 *  - 질문·답은 공고 데이터(원문 요약·해설·첨부 공고문에서 뽑은 값)에 있는 것만 쓴다.
 *  - 값이 없는 질문은 아예 만들지 않고, 답이 2개 미만이면 FAQ 블록도 그리지 않는다
 *    (구조화 데이터만 있고 화면에 없는 상태를 만들지 않는다 — gov·home 이 같은 이유로 지킨 규칙).
 *  - 해설에 AI 가 쓴 `faq`(문답 목록)가 있으면 그걸 먼저 쓴다 — 원문을 읽고 쓴 답이라 더 구체적이다.
 *    없으면 아래 규칙으로 원문 칸에서 문답을 만든다.
 *
 * 이 파일은 import 가 없다 — tests/ux-2026-12-14.test.cjs 가 그대로 실행한다.
 */

export interface FaqItem {
  q: string;
  a: string;
}

export interface FaqInput {
  name?: string | null;
  /** 해설에 AI 가 쓴 문답 (있으면 우선) */
  guideFaq?: unknown;
  /** 지원 대상 후보 — 첫 값을 쓴다 */
  targets?: (string | null | undefined)[] | null;
  /** 원문 대상 칸 */
  target?: string | null;
  /** 지원 금액·내용 */
  amountText?: string | null;
  /** 지원 비율·금리 문구 */
  rateText?: string | null;
  /** 신청 기간 문구 ('12월 23일까지' 등 화면과 같은 문구) */
  periodText?: string | null;
  /** 신청 방법 */
  applyMethod?: string | null;
  /** 제출 서류 */
  documents?: (string | null | undefined)[] | null;
  /** 지원 제외 대상 */
  exclusions?: (string | null | undefined)[] | null;
  /** 놓치면 안 되는 조건 */
  pitfalls?: (string | null | undefined)[] | null;
  /** 문의처 */
  contact?: string | null;
}

/** FAQ 블록·FAQPage 를 그리는 최소 문답 수 — 하나짜리는 본문과 다를 게 없다 */
export const FAQ_MIN = 2;
/** 한 화면에 올리는 최대 문답 수 */
export const FAQ_MAX = 5;

function text(value: unknown, max: number): string {
  const raw = String(value ?? "")
    .replace(/\s+/g, " ")
    // 원문 칸에서 "방문 접수 접수처 : …" 처럼 겹쳐 온 낱말은 하나로 (2026-12-14)
    .replace(/접수\s*접수처/g, "접수처")
    // 기업마당 API 원문 오타 — FAQ 신청 방법에 그대로 나가지 않게 (2026-12-24 128493)
    .replace(/중소기업\s*기수\s*개발\s*사업/g, "중소기업기술개발사업")
    .trim();
  if (!raw) return "";
  return raw.length > max ? `${raw.slice(0, max - 1).trimEnd()}…` : raw;
}

/** 목록 → "가 · 나 · 다" (서류·제외 대상처럼 짧은 항목 나열) */
function joinList(values: unknown, max = 4, limit = 160): string {
  const items = (Array.isArray(values) ? values : [])
    .map((value) => text(value, 60))
    .filter(Boolean)
    .slice(0, max);
  const joined = items.join(" · ");
  return joined.length > limit ? `${joined.slice(0, limit - 1).trimEnd()}…` : joined;
}

/** 값 뒤에 서술어를 붙일지 — 이미 문장·괄호로 끝나면 그대로 둔다(`…(세부 자금마다 조건이 달라요)`) */
function clause(value: string): string {
  const t = value.trim();
  if (!t) return "";
  if (/[.!?)]$/.test(t) || /(다|요|음|함|까)$/.test(t)) return t;
  return `${t}입니다.`;
}

/**
 * 뒤에 다른 문장이 이어 붙을 자리 — 괄호로 끝난 설명에 마침표를 채운다 (2026-12-23 128485).
 *
 * `clause()` 는 "…(선착순)" 처럼 괄호로 끝나면 그대로 두는데, 그 값 뒤에 " 신청 기간은 …" 이 바로 붙으면
 * "최대 2억원(첨단제조·기후에너지 확장단계) 신청 기간은" 처럼 두 문장이 이어져 버린다. 안쪽이 서술어로
 * 끝난 괄호(`…(세부 자금마다 조건이 달라요)`)는 문장이므로 그대로 두고, 명사 괄호에만 "입니다." 를 붙인다.
 */
function sentenceBefore(value: string): string {
  const t = value.trim();
  if (!/\)$/.test(t)) return t;
  const open = t.lastIndexOf("(");
  const inner = open >= 0 ? t.slice(open + 1, -1).trim() : "";
  if (/[.!?]$/.test(inner) || /(다|요|음|함|까)$/.test(inner)) return t;
  return `${t}입니다.`;
}

/**
 * 기간 문구를 우리 말로 — `2026-11-19 ~ 2026-12-21` → `2026년 11월 19일부터 12월 21일까지`.
 * 값은 그대로 두고 **표기만** 바꾼다(문장 안에 ISO 날짜가 그대로 들어가면 기계가 쓴 글처럼 읽힌다).
 */
export function koreanPeriod(value: string): string {
  const range = value.match(/^(\d{4})-(\d{2})-(\d{2})\s*~\s*(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{1,2}:\d{2})까지)?$/);
  if (range) {
    const [, y1, m1, d1, y2, m2, d2, time] = range;
    const tail = y1 === y2 ? `${Number(m2)}월 ${Number(d2)}일` : `${y2}년 ${Number(m2)}월 ${Number(d2)}일`;
    // 2026-12-21: 마감 시각이 있으면 그대로 붙인다 — `12월 24일 17:00까지`
    return `${y1}년 ${Number(m1)}월 ${Number(d1)}일부터 ${tail}${time ? ` ${time}까지` : "까지"}`;
  }
  const end = value.match(/^~\s*(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{1,2}:\d{2})까지)?$/);
  if (end) return `${end[1]}년 ${Number(end[2])}월 ${Number(end[3])}일${end[4] ? ` ${end[4]}까지` : "까지"}`;
  // 날짜 하나뿐인 공고(마감일만 적힌 경우) — "2026-12-18입니다" 대신 "2026년 12월 18일까지"(2026-12-15)
  const single = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{1,2}:\d{2})까지)?$/);
  if (single) return `${single[1]}년 ${Number(single[2])}월 ${Number(single[3])}일${single[4] ? ` ${single[4]}까지` : "까지"}`;
  const always = value.match(/^(\d{4})-(\d{2})-(\d{2})\s*~\s*상시 접수$/);
  if (always) return `${always[1]}년 ${Number(always[2])}월 ${Number(always[3])}일부터 상시 접수`;
  // 2026-12-21: 선착순(firstcome) 공고 — 시작일이 있어도 "상시 접수"가 아니라 "예산 소진 시까지(선착순)"
  const firstcome = value.match(/^(\d{4})-(\d{2})-(\d{2})\s*~\s*예산 소진 시까지\(선착순\)$/);
  if (firstcome) return `${firstcome[1]}년 ${Number(firstcome[2])}월 ${Number(firstcome[3])}일부터 예산 소진 시까지(선착순)`;
  // 2027-01-01: 시작일만 있고 끝 날짜가 없어 자금별 일정을 괄호로 붙인 공고 — `2027-01-04 ~ (대리대출 1/4 · … 접수 개시)`
  const schedule = value.match(/^(\d{4})-(\d{2})-(\d{2})\s*~\s*\((.+)\)$/);
  if (schedule) {
    const [, y, m, d, inner] = schedule;
    const rest = inner
      .replace(/\s*접수\s*개시$/, "")
      .replace(/(?<!\d)(\d{1,2})\/(\d{1,2})(?!\d)/g, (_, mm, dd) => `${Number(mm)}월 ${Number(dd)}일`)
      .trim();
    return `${y}년 ${Number(m)}월 ${Number(d)}일부터 접수해요. ${rest} 일정이에요`;
  }
  return value;
}

/** 해설의 `faq`(AI 가 원문을 읽고 쓴 문답) — 모양이 맞는 것만 */
function guideFaqItems(raw: unknown): FaqItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      const pair = (item ?? {}) as Record<string, unknown>;
      return { q: text(pair.q, 120), a: text(pair.a, 600) };
    })
    .filter((item) => item.q && item.a)
    .slice(0, FAQ_MAX);
}

/**
 * 공고 하나의 문답 — 원문 칸에 있는 것만 묻고 답한다.
 * 화면(상세)과 구조화 데이터가 **같은 함수**를 봐서 보이는 내용과 마크업이 어긋나지 않는다.
 */
export function programFaq(input: FaqInput): FaqItem[] {
  const written = guideFaqItems(input.guideFaq);
  if (written.length >= FAQ_MIN) return written;

  const items: FaqItem[] = [];

  // 1) 누가 받나 — 상세 첫 화면의 '지원 대상'과 같은 값(호출하는 쪽이 이미 걸러서 넘긴다)
  const target = text(input.targets?.[0] || input.target, 200);
  if (target) items.push({ q: "지원 대상은 누구인가요?", a: `지원 대상은 ${clause(target)}` });

  // 2) 얼마를 언제까지 받나 — 금액과 기간을 **한 문답에** 담는다 (2026-12-15)
  //    예전에는 "얼마까지 지원받을 수 있나요?" / "신청 기간은 언제까지인가요?" 로 나뉘는데,
  //    AI 답변엔진이 인용하는 자리에는 금액·마감일이 한 문장에 들어 있는 편이 좋고(둘 다 숫자로 답한다),
  //    사람에게도 같은 말을 두 번 묻는 목록보다 짧다.
  const amount = text(input.amountText, 160);
  const period = text(input.periodText, 120);
  const periodUsable = Boolean(period) && !/^(?:기간|공고)\s*확인$/.test(period);
  const isAmount = /\d[\d,]*(?:\.\d+)?\s*(?:억원|억|천만원|천만|백만원|백만|만원|만|원)/.test(amount);
  if (amount && periodUsable) {
    const amountLine = sentenceBefore(isAmount ? `지원 금액은 ${clause(amount)}` : `지원 내용은 ${clause(amount)}`);
    items.push({
      q: isAmount ? "지원 금액은 얼마이고 언제까지 신청할 수 있나요?" : "무엇을 언제까지 지원하나요?",
      a: `${amountLine} 신청 기간은 ${clause(koreanPeriod(period))}`,
    });
  } else if (amount) {
    // 금액이면 금액, 비율·내용이면 그대로 (금액으로 읽히지 않는 값을 '지원 금액'이라 하지 않는다)
    items.push({
      q: isAmount ? "지원 금액은 얼마인가요?" : "무엇을 지원해 주나요?",
      a: isAmount ? `지원 금액은 ${clause(amount)}` : `지원 내용은 ${clause(amount)}`,
    });
  } else if (periodUsable) {
    // 기간을 못 찾은 공고는 "신청 기간은 기간 확인입니다" 같은 말이 되므로 묻지 않는다
    items.push({ q: "신청 기간은 언제까지인가요?", a: `신청 기간은 ${clause(koreanPeriod(period))}` });
  }

  // 4) 어떻게 신청하나
  const method = text(input.applyMethod, 200);
  if (method) items.push({ q: "어떻게 신청하나요?", a: method });

  // 5) 서류
  const docs = joinList(input.documents);
  if (docs) items.push({ q: "필요한 서류는 무엇인가요?", a: `${docs} 등입니다. 공고문에서 형식·부수를 다시 확인하세요.` });

  // 6) 지원 비율·금리 — 값이 있으면 그대로 (이차보전은 금리가 아니라는 설명을 덧붙인다)
  const rate = text(input.rateText, 120);
  if (rate) {
    const subsidy = /이차\s*보전|이자\s*지원|이자\s*비용|차감|보전|지원율|지원\s*비율/.test(rate);
    items.push({
      q: subsidy ? "이자(금리)는 어떻게 지원되나요?" : "금리는 어떻게 되나요?",
      a: subsidy
        ? `${clause(rate)} 지원 비율은 실제 대출금리와 다르며, 내는 금리는 은행 대출금리에서 이 지원분을 뺀 값입니다.`
        : clause(rate),
    });
  }

  // 7) 제외 대상
  const excluded = joinList(input.exclusions, 3);
  if (excluded) items.push({ q: "지원 대상에서 빠지는 경우가 있나요?", a: `${excluded} 등은 지원 대상에서 제외됩니다.` });

  // 8) 놓치면 안 되는 조건
  const pitfall = text(input.pitfalls?.[0], 200);
  if (pitfall) items.push({ q: "신청할 때 놓치면 안 되는 점이 있나요?", a: pitfall });

  // 9) 문의처 — 값이 있을 때만
  const contact = text(input.contact, 120);
  if (contact) items.push({ q: "문의는 어디로 하나요?", a: `문의처는 ${clause(contact)}` });

  return items.slice(0, FAQ_MAX);
}

/** FAQPage 구조화 데이터 — 화면에 보이는 문답만 넣는다(FAQ_MIN 미만이면 null) */
export function faqJsonLd(items: FaqItem[]): Record<string, unknown> | null {
  const usable = items.filter((item) => item.q && item.a).slice(0, FAQ_MAX);
  if (usable.length < FAQ_MIN) return null;
  return {
    "@type": "FAQPage",
    mainEntity: usable.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };
}
