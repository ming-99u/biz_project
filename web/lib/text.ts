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

/**
 * 바로 이어서 같은 말이 되풀이된 덩어리 — HWP 표를 글자로 풀면 `공고공고공고`,
 * `참여기업 모집 공고(3차)참여기업 모집 공고(3차)` 처럼 같은 줄이 여러 번 붙는다(2026-12-07).
 * 2~40자짜리 덩어리가 두 번 이상 그대로 이어지면 한 번만 남긴다.
 */
const REPEATED_PHRASE = /(.{2,40}?)\1{1,}/g;
/** 한글이 든 덩어리인가 — 되풀이를 접어도 되는지 가르는 기준(파이프라인과 같은 규칙) */
const HANGUL = /[가-힣]/;

/**
 * 되풀이를 한 번만 남긴다 — **한글이 든 덩어리만** 접는다.
 *
 * 2026-12-18: 이 함수가 숫자·이메일까지 접어 값을 망가뜨렸다. `,000` 이 되풀이된 것을 보고
 * `임의부담금 5,000,000원` → `5,000원`, `jwjwjw@kead.or.kr` → `jw@kead.or.kr`, `02-000-0000` → `02-00`,
 * `2026.11.11` → `2026.11` 로 만들어 128033 화면에는 잘못된 신청 이메일이 나갔다.
 * 수집 파이프라인(`pipeline/src/biz_data/normalize.py` 의 `collapse_repeats`)은 2026-12-10 에 같은 가드를
 * 넣었는데 화면 쪽 함수만 그 수정을 못 받았다. 두 곳이 같은 값을 내도록 규칙을 똑같이 맞춘다 —
 * 숫자·기호만 되풀이된 것은 값이므로 그대로 둔다.
 */
export function collapseRepeats(value: string | null | undefined): string {
  let text = String(value ?? "");
  // `((A)(A))(A)` 처럼 겹쳐 줄어든 결과가 또 되풀이될 수 있어 세 번까지 돌린다
  for (let pass = 0; pass < 3; pass += 1) {
    const next = text.replace(REPEATED_PHRASE, (match, chunk: string) => (HANGUL.test(chunk) ? chunk : match));
    if (next === text) break;
    text = next;
  }
  return text;
}

/**
 * 원문 API·공고문의 알려진 오타 — 그대로 두면 상세 신청 방법·FAQ 에 나간다(2026-12-24 128493).
 * 기업마당 API `apply_method` 가 "중소기업기수개발사업 종합관리시스템"으로 오는데 실제는 기술개발사업이다.
 * 파이프라인 normalize.fix_source_typos 와 같은 규칙을 둔다.
 */
const KNOWN_SOURCE_TYPOS: [RegExp, string][] = [[/중소기업\s*기수\s*개발\s*사업/g, "중소기업기술개발사업"]];

export function fixSourceTypos(value: string | null | undefined): string {
  let out = String(value ?? "");
  for (const [pattern, replacement] of KNOWN_SOURCE_TYPOS) out = out.replace(pattern, replacement);
  return out;
}

/** 문장 안에 섞여 든 첨부 파일 이름 — `[[공고문 및 서식]2026년 … 계획.hwpx]` 를 지운다(2026-12-07) */
const INLINE_FILE = /\[{1,2}[^[\]]{0,80}(?:\][^[\]]{0,80})?\.(?:hwpx|hml|hwp|pdf|docx|xlsx|pptx|zip|alz|7z|rar)(?=[\]\s]|$)\]{0,2}/gi;

export function cleanNoticeText(value: string | null | undefined): string {
  if (!value) return "";
  return collapseRepeats(value)
    .replace(INLINE_FILE, " ")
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
const LIST_MARK = /^(?:ž|ㅇ|○|◦|❍|□|￭|‣|·|∙|•|▶|▷|❏|◇|◆|■|◈|◎|●|※|☞|➊|➋|➌|[①-⑳]|[가-하][.)]|\d{1,2}\))[\s:：]*/;
/** 원문의 번호 매김 — 화면에서 다시 매기므로 뺀다 */
const LIST_NUMBER = /^\d{1,2}[.)]\s*/;
/** `1 공고문 …` 처럼 점 없이 붙은 번호 — 단위(개월·년·부·명 …)가 따라오면 숫자다 */
const LIST_ORDINAL = /^\d{1,2}\s+(?![개년월일부명인회차원%])(?=[가-힣(（\[])/;
/**
 * 다른 칸의 라벨이 섞여 들어온 줄 — `구비서류 — 1. 관광객 시설 이용 확인서 …`, `사업기간 : …`.
 * 지원 대상 칸에 서류 목록이 올라가면 "누가 받나"를 못 읽는다(2026-12-07).
 */
const OTHER_FIELD_LABEL =
  /^(?:구비|제출|첨부|신청|필요|준비|청구)\s*서류\s*(?:[:：—]|$)|^(?:사업|접수|신청|모집)\s*기간\s*[:：—]|^(?:사업\s*개요|지원\s*규모|지원\s*내용|지원\s*한도|신청\s*방법|접수\s*처|문의\s*처|평가\s*방법|사업\s*비)\s*[:：—]/;
/** 띄어쓰기 없이 붙은 긴 한글 — 표 열이 붙어 버린 조각 (`민간에이전트를통해참가할경우`) */
const STUCK_HANGUL = /[가-힣]{14,}/;

/**
 * 첨부 파일 이름이 그대로 올라온 항목 — `[[공고문 및 서식]2026년 … .hwpx]` (2026-12-07).
 * `*.pdf` 처럼 확장자만 적은 안내(`… 1부 · *.pdf`)는 파일 이름이 아니므로 잡지 않는다.
 */
const FILE_NAME = /(?:^|[\s\]])([A-Za-z0-9가-힣()\][_-]{2,}\.(?:hwp|hwpx|hml|pdf|docx?|xlsx?|pptx?|zip|alz|7z|rar))/i;
/** 대괄호가 `[[…]` 처럼 겹쳤거나 짝이 안 맞는 조각 — 파일명 머리의 흔적 */
const BRACKET_MESS = /^\s*\[{2,}|\[[^\]]{0,120}\.[a-z0-9]{2,5}\]/i;

/** 화면에 보여 줄 만한 항목인가 — 너무 길거나(다른 칸 문장이 통째로) 붙여쓴 덩어리는 뺀다 */
export function usableListItem(value: string): boolean {
  const text = value.trim();
  if (text.length < 2 || text.length > 160) return false;
  if (STUCK_HANGUL.test(text)) return false;
  return true;
}

/**
 * 표의 절차 흐름 줄인가 — `기업체 ↔ 협약은행 — 구미시(문자메시지)`, `신청 → 검토 → 선정`.
 * 지원 대상 칸에 올라오면 "누가 받나"를 못 읽는다(2026-12-07).
 */
export function isFlowRow(value: string): boolean {
  const text = String(value ?? "");
  if (!/[↔→]/.test(text)) return false;
  return !/(대상|자격)/.test(text);
}

/** 서류 칸에 올리면 안 되는 줄 — 첨부 파일명·대괄호 잔재 */
export function isFileOrBracketArtifact(value: string): boolean {
  const text = String(value ?? "").trim();
  if (!text) return false;
  if (FILE_NAME.test(text)) return true;
  if (BRACKET_MESS.test(text)) return true;
  const open = (text.match(/\[/g) ?? []).length;
  const close = (text.match(/\]/g) ?? []).length;
  return open !== close;
}

/** 서류 목록의 머리말만 있는 줄 — `구비서류`, `제출서류(각 1부)` 같은 제목은 항목이 아니다 */
const DOC_HEADER = /^(?:구비|제출|첨부|신청|필요|준비|청구|확인|지급)?\s*서\s*류(?:\s*(?:목록|안내|참고|제출|확인|구비|첨부|일체))*\s*(?:\(.*\))?$/;
/** 서류가 아니라 유의사항·조건·심사 절차인 **문장** — 끝이 서술형일 때만 뺀다(문서 이름은 끝이 명사다) */
const DOC_SENTENCE =
  /(?:하여야|해야\s*(?:함|한다|합니다)|하십시오|바랍니다|합니다|한다|된다|됩니다|완료하고|점검|인정|불인정|불필요|환수|누락|미제출|제외|반환|제출|작성|확인)\s*[.。]?$/;
/** 서식의 입력칸 이름만 옮겨 온 줄 — `사업자등록번호 — 법인등록번호` */
const DOC_FIELD_ROW = /^(?:성명|주소|연락처|전화번호|팩스|이메일|대표자|사업자등록번호|법인등록번호|생년월일|소\s*재\s*지)\s*(?:\(|—|-|:)/;

/** 서류 목록에 남길 만한 줄인가 — 머리말·조건문·서식 입력칸은 뺀다(2026-12-07) */
export function isDocumentItem(value: string): boolean {
  const text = String(value ?? "").trim();
  if (!text) return false;
  if (DOC_HEADER.test(text)) return false;
  if (DOC_FIELD_ROW.test(text)) return false;
  if (isFileOrBracketArtifact(text)) return false;
  // 서류 이름이 아니라 "…완료하고 보고서를 제출" 같은 조건·절차 문장
  if (text.length >= 40 && DOC_SENTENCE.test(text) && !/1부|사본|각\s*1부/.test(text)) return false;
  return true;
}

/**
 * 해설 리스트 하나를 정리한다 — `ž` 로 이어진 여러 항목은 나누고, 머리 기호·번호를 다듬는다.
 * 번호가 1·2·3·5 처럼 건너뛰거나 사라져도 화면에서는 1부터 다시 매긴다(`numbered`).
 *
 * `documents: true` 면 서류 목록 규칙을 더한다 — `구비서류` 같은 머리말과 유의사항 문장을 뺀다.
 * `fieldLabels: true`(지원 대상·서류)면 `구비서류 — …`·`지원내용 : …` 처럼 **다른 칸의 라벨**이 붙은 줄을 뺀다.
 */
export function cleanGuideList(
  values: string[] | null | undefined,
  options: { limit?: number; numbered?: boolean; documents?: boolean; fieldLabels?: boolean } = {},
): string[] {
  const items: string[] = [];
  for (const value of Array.isArray(values) ? values : []) {
    // `ž` 는 나열 구분자로 찍히는 경우가 많다 — 한 항목 안의 여러 조건을 나눠 살린다
    for (const piece of String(value ?? "").split(/ž/)) {
      // 정리하기 전에 본다 — cleanNoticeText 가 파일명을 지우면 남은 제목 조각이 항목처럼 보인다
      if (isFileOrBracketArtifact(piece)) continue;
      let text = cleanNoticeText(piece);
      for (let guard = 0; guard < 3; guard += 1) text = text.replace(LIST_MARK, "").trim();
      // `1. 1` · `1. ૦` 처럼 번호가 두 번 붙은 줄 — 남은 번호도 떼고, 원문 글꼴이 남긴 다른 숫자(૦)도 지운다
      for (let guard = 0; guard < 4; guard += 1) {
        const next = text
          .replace(LIST_NUMBER, "")
          .replace(LIST_ORDINAL, "")
          .replace(/^[૦౦০੦]\s*[.)]?\s*/, "")
          .trim();
        if (next === text) break;
        text = next;
      }
      text = text.replace(/\s*…$/, "").trim();
      if (!usableListItem(text)) continue;
      if (isFileOrBracketArtifact(text)) continue;
      if (options.fieldLabels && OTHER_FIELD_LABEL.test(text)) continue;
      if (options.fieldLabels && isFlowRow(text)) continue;
      if (options.documents && !isDocumentItem(text)) continue;
      if (items.includes(text)) continue;
      items.push(text);
    }
  }
  const capped = options.limit ? items.slice(0, options.limit) : items;
  return options.numbered ? capped.map((text, index) => `${index + 1}. ${text}`) : capped;
}
