/**
 * 공고문에서 옮겨 온 글의 자잘한 오염을 걷어 낸다.
 *
 * 왜 (2026-12-04)
 *  HWP·PDF 표를 글자로 풀면 글꼴(CMap) 매핑이 어긋나 `없ß¶ 으며`, `지원Ã 받을` 처럼
 *  라틴-1 조각이 한글 사이에 끼는 일이 있다. 화면·검색 설명·AI 인용에 그대로 나가면
 *  읽기 어렵고 "자동 생성" 티가 난다.
 *
 * 원칙 — 글자를 **지우기만** 한다. 없는 말을 만들거나 문장을 새로 쓰지 않는다.
 */

/** 한글 사이에 끼는 글꼴 조각 — 라틴-1 Supplement 구간의 흔한 값들 */
const MOJIBAKE_CHARS = "ÃÂß¶§¨©ª«¬®¯°±²³µ¸¹º»¼½¾¿";
const BETWEEN_HANGUL = new RegExp(`(?<=[가-힣])\\s*[${MOJIBAKE_CHARS}]+\\s*(?=[가-힣])`, "g");
/** 한글 옆(한쪽만)에 붙은 조각도 띄어쓰기로 바꾼다 — `없ß 으며` */
const NEXT_TO_HANGUL = new RegExp(`(?<=[가-힣])\\s*[${MOJIBAKE_CHARS}]+|[${MOJIBAKE_CHARS}]+\\s*(?=[가-힣])`, "g");
/** 홀로 남은 흔한 조각 — ß¶ 처럼 두 글자가 공백 사이에 있는 경우 */
const LOOSE_PAIR = new RegExp(`\\s[${MOJIBAKE_CHARS}]{2,}\\s`, "g");

export function cleanNoticeText(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .replace(BETWEEN_HANGUL, " ")
    .replace(NEXT_TO_HANGUL, " ")
    .replace(LOOSE_PAIR, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ ([,.·)])/g, "$1")
    .trim();
}

// ── 해설 리스트(제외 대상·제출서류·대상) 정리 (2026-12-05) ────────────────
//
// HWP·PDF 표를 글자로 풀면 머리 기호(`ž ㅇ ○ ◦ ❍ □ ￭ ‣`)가 붙은 조각이 서류·제외 항목으로 들어온다.
// 그대로 두면 “□ ž 출발국이 한국이아닌해외국가간…” 처럼 체크리스트가 원문 표가 돼 버린다.

/** 항목 머리의 표 기호 — `ž`(PDF 글꼴 깨짐), `ㅇ`(HWP 최다 표기)까지 */
const LIST_MARK = /^(?:ž|ㅇ|○|◦|❍|□|￭|‣|·|∙|•|▶|▷|❏|◇|◆|■|◈|◎|●|※|☞|[①-⑳]|[가-하][.)]|\d{1,2}\))[\s:：]*/;
/** 원문의 번호 매김 — 화면에서 다시 매기므로 뺀다 */
const LIST_NUMBER = /^\d{1,2}[.)]\s*/;
/** 띄어쓰기 없이 붙은 긴 한글 — 표 열이 붙어 버린 조각 (`민간에이전트를통해참가할경우`) */
const STUCK_HANGUL = /[가-힣]{14,}/;

/** 화면에 보여 줄 만한 항목인가 — 너무 길거나(다른 칸 문장이 통째로) 붙여쓴 덩어리는 뺀다 */
export function usableListItem(value: string): boolean {
  const text = value.trim();
  if (text.length < 2 || text.length > 160) return false;
  if (STUCK_HANGUL.test(text)) return false;
  return true;
}

/**
 * 해설 리스트 하나를 정리한다 — `ž` 로 이어진 여러 항목은 나누고, 머리 기호·번호를 다듬는다.
 * 번호가 1·2·3·5 처럼 건너뛰거나 사라져도 화면에서는 1부터 다시 매긴다(`numbered`).
 */
export function cleanGuideList(
  values: string[] | null | undefined,
  options: { limit?: number; numbered?: boolean } = {},
): string[] {
  const items: string[] = [];
  for (const value of Array.isArray(values) ? values : []) {
    // `ž` 는 나열 구분자로 찍히는 경우가 많다 — 한 항목 안의 여러 조건을 나눠 살린다
    for (const piece of String(value ?? "").split(/ž/)) {
      let text = cleanNoticeText(piece);
      for (let guard = 0; guard < 3; guard += 1) text = text.replace(LIST_MARK, "").trim();
      text = text.replace(LIST_NUMBER, "").replace(/\s*…$/, "").trim();
      if (!usableListItem(text)) continue;
      if (items.includes(text)) continue;
      items.push(text);
    }
  }
  const capped = options.limit ? items.slice(0, options.limit) : items;
  return options.numbered ? capped.map((text, index) => `${index + 1}. ${text}`) : capped;
}
