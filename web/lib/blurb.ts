/**
 * 목록 카드 소개문 — 공고 요약을 카드 두 줄에 맞게 다듬는다.
 *
 * 왜 (2026-12-15 통합 점검)
 *  카드가 기업마당 원문 요약(`summary`)을 그대로 그려, 첫 문단 상투구가 그대로 나갔다 —
 *  "「…앵커)사업」의 일환으로 … 공고하오니, 관심 있는 기업의 많은 참여 바랍니다. 강원대학교 앵커사업단의…".
 *  원문 요약은 줄바꿈으로 항목을 나눠 두어, 두 줄만 보여 주는 카드에서는 문장이 중간에서 끊겼다.
 *
 * 규칙 — 없는 내용을 만들지 않는다
 *  1) 2차 가공이 쓴 한 줄 해설(`headline`)이 있으면 그것을 쓴다 — 공고문을 읽고 쓴 문장이다.
 *  2) 없으면 공고문에서 뽑은 요약(`attachment_summary`), 그것도 없으면 원문 요약(`summary`).
 *  3) 줄바꿈·겹친 공백은 한 칸으로 뭉치고, 줄마다 붙은 머리 기호(`·`)·번호는 뗀다.
 *  4) 인사말만 있는 문장("…다음과 같이 공고하오니 관심 있는 기업의 많은 참여 바랍니다")은 뺀다.
 *     문장으로 끝나지 않는 줄(지원 대상·금액만 적은 칸)은 뒤에 붙이지 않는다 — 붙이면 서로 다른 칸이 한 문단이 된다.
 *  5) 카드 폭에 맞춰 **문장 경계**에서 자른다 — 문장이 다 들어가지 않으면 마지막 띄어쓰기에서 줄이고 `…`.
 *
 * 이 파일은 import 가 없다 — web/tests/ux-2026-12-15.test.cjs 가 그대로 실행한다.
 */

/** 카드가 담는 소개문 길이 — 13px 두 줄(모바일 360px)에 문장 하나가 들어가는 크기 */
export const BLURB_MAX = 90;

/** 인사말·공고 머리에만 쓰는 상투구 — 이 말이 문장의 뼈대면 내용이 없다 */
const BOILERPLATE =
  /(?:다음과|아래와|이와)\s*같이\s*(?:공고|모집|안내|알려)|붙임과\s*같이|(?:공고|모집|안내)하오니|관심\s*있는\s*(?:기업|업체|업소|분들?|여러분)|많은\s*(?:지원|참여|관심|신청)|(?:지원|참여|신청|모집)\s*(?:을|를)?\s*바랍니다|위와\s*같이/;

/** 머리 기호·번호 — 원문 요약의 항목 표시(가운데점 U+00B7 포함) */
const LIST_MARK = /^(?:[·•∙○❍◯ㅇㅁ□▪▫■◆◇\-–—*]|\d{1,2}[.)]|[①-⑳]|[가-하][.)])\s*/;

function squish(value: string | null | undefined): string {
  let text = String(value ?? "").replace(/\s+/g, " ").trim();
  for (let guard = 0; guard < 4; guard += 1) {
    const next = text.replace(LIST_MARK, "").trim();
    if (next === text) break;
    text = next;
  }
  return text;
}

/** 원문 요약을 줄 단위로 — 줄바꿈으로 항목을 나눈 공고문이 많다 */
function linesOf(value: string): string[] {
  return String(value ?? "")
    .split(/[\n\r]+/)
    .map((line) => squish(line))
    .filter((line) => line.length > 0);
}

/** 문장 나누기 — 줄 안은 문장부호로 나눈다(소수점·날짜의 마침표는 문장 끝이 아니다) */
function sentences(value: string): string[] {
  const out: string[] = [];
  for (const line of linesOf(value)) {
    const guarded = line.replace(/(\d)\s*\.\s*(\d)/g, "$1\u0001$2");
    for (const piece of guarded.match(/[^.!?。]*[.!?。]+|[^.!?。]+$/g) ?? []) {
      const sentence = piece.replace(/\u0001/g, ".").trim();
      if (sentence) out.push(sentence);
    }
  }
  return out;
}

/** 내용 없이 인사말만 하는 문장인가 — 숫자가 들어 있으면 내용이 있는 문장으로 본다 */
function isBoilerplate(sentence: string): boolean {
  if (!BOILERPLATE.test(sentence)) return false;
  if (/\d/.test(sentence) && !/(?:바랍니다|하오니)/.test(sentence)) return false;
  return true;
}

/** 문장 경계에서 자르기 — 절반 넘게 들어가는 문장이 있으면 거기서 끝내고, 아니면 마지막 띄어쓰기에서 줄인다 */
function trimToSentence(text: string, max: number): string {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  const head = clean.slice(0, max);
  // 뒤에서부터 문장 끝을 찾는다 — 소수점(1.1~2.5%p)의 마침표는 문장 끝이 아니다
  let cut = -1;
  for (let index = head.length - 1; index >= 0; index -= 1) {
    const char = head[index];
    if (char === "!" || char === "?" || char === "。") {
      cut = index + 1;
      break;
    }
    if (char === "." && !/[\d]/.test(head[index + 1] ?? "")) {
      cut = index + 1;
      break;
    }
  }
  if (cut >= Math.floor(max / 2)) return head.slice(0, cut).trim();
  const space = head.lastIndexOf(" ");
  return `${(space > 0 ? head.slice(0, space) : head).trimEnd()}…`;
}

/** 문장 목록에서 카드에 쓸 만한 것만 — 상투구·제목 되풀이를 빼고 `max` 까지 모은다 */
function joinSentences(pool: string, title: string, max: number): string {
  const picked: string[] = [];
  let length = 0;
  for (const sentence of sentences(pool)) {
    if (isBoilerplate(sentence)) continue;
    // 제목을 그대로 되풀이하는 머리문장은 뺀다 — 카드가 이미 제목을 크게 보여 준다
    if (picked.length === 0 && title.length >= 6 && sentence.replace(/\s+/g, "").startsWith(title)) continue;
    picked.push(sentence);
    length += sentence.length + 1;
    if (length >= max) break;
  }
  return picked.join(" ").trim();
}

/**
 * 목록 카드 소개문 — 값이 없으면 빈 문자열(카드가 요약 줄을 그리지 않는다).
 * `summary` 는 전문을 두고 `blurb` 로 따로 넘긴다 — 검색은 전문(`summary`)으로 계속 한다.
 */
export function listBlurb(
  source: {
    summary?: string | null;
    headline?: string | null;
    attachmentSummary?: string | null;
    name?: string | null;
  },
  max: number = BLURB_MAX,
): string {
  const headline = squish(source.headline);
  if (headline.length >= 8 && !isBoilerplate(headline)) return trimToSentence(headline, max);

  const raw = String(source.attachmentSummary ?? "").trim() || String(source.summary ?? "");
  if (!raw) return "";
  const title = squish(source.name).replace(/\s+/g, "").slice(0, 12);
  const lines = linesOf(raw);
  // 문장으로 끝나는 줄을 먼저 — 다른 칸 값(대상·금액만 적은 줄)이 문단에 섞이지 않게
  const complete = lines.filter((line) => /[.!?。]$/.test(line));
  const text = joinSentences((complete.length ? complete : lines).join("\n"), title, max);
  if (text) return trimToSentence(text, max);
  // 첫 줄이 인사말뿐이면 남은 줄로 한 번 더 (없는 내용을 만들지는 않는다)
  return trimToSentence(joinSentences(lines.join("\n"), title, max), max);
}
