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
