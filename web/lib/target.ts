/**
 * '지원 대상'으로 쓰면 안 되는 값 걸러 내기 (2026-12-14).
 *
 * 라이브: 127845 소상공인 법률·노무 상담 공고의 지원 대상이
 *   "법률 부문 : 상가임대차 분쟁, 불공정 거래, 법률 계약서 검토 및 제반 법률 자문 등 소상공인 이메일 접수 (cabeceo@kfme.or.kr)"
 * 로 나왔다. 상담 분야 목록에 담당자 이메일까지 붙은 값이라 **대상**이 아니다. 같은 문자열이
 * 구조화 데이터(JSON-LD)의 설명에도 들어가 검색·AI 인용에 그대로 노출됐다.
 *
 * 원칙
 *  - 원문에서 뽑은 값은 그대로 쓴다. 다만 **대상이 아닌 것**(연락처·목록 머리·항목 나열)은 화면에 올리지 않는다.
 *  - 판단은 값의 생김새만 본다(난이도 낮은 규칙). 걸러진 값이 있으면 화면은 다음 후보로 넘어간다.
 *
 * 이 파일은 import 가 없다 — tests/ux-2026-12-14.test.cjs 가 그대로 실행한다.
 */

/** 이메일·전화·홈페이지 주소 — 대상 문장이 아니라 연락처다 */
const CONTACT = /[\w.+-]+@[\w-]+\.[\w.-]+|https?:\/\/|0\d{1,2}[-)\s]?\d{3,4}[-\s]?\d{4}/;

/** 목록 머리 — "법률 부문 :", "상담 분야 :" 처럼 값이 아니라 항목 이름이 앞에 붙은 줄 */
const LIST_HEAD = /^\s*[가-힣A-Za-z()·\s]{1,20}?(?:부문|분야|항목|과제|유형)\s*[:：]/;

/** 대상 문장이 아니라 안내문인 꼬리 — "이메일 접수", "방문 접수", "문의처" */
const RECEIPT_TAIL = /(?:이메일|우편|방문|온라인|팩스)\s*접수\s*(?:\(|$)/;

/**
 * 값이 '지원 대상'으로 쓸 수 없는 모양이면 그 이유를 돌려준다(맞으면 null).
 * 화면·구조화 데이터·FAQ 가 모두 이 함수 하나를 본다.
 */
export function targetProblem(text?: string | null): string | null {
  const raw = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!raw) return "비어 있음";
  if (raw === "공고 확인" || raw === "-" || raw === "—") return "값 없음";
  if (CONTACT.test(raw)) return "연락처·주소 포함";
  if (LIST_HEAD.test(raw) || RECEIPT_TAIL.test(raw)) return "상담·접수 분야 목록";
  return null;
}

/** 지원 대상으로 쓸 수 있는 값인가 */
export function isTargetText(text?: string | null): boolean {
  return targetProblem(text) === null;
}

/**
 * 후보 목록에서 쓸 수 있는 대상만 남긴다 — 순서는 원문 그대로(첫 값이 핵심 요약에 나간다).
 * 같은 내용을 두 번 쓰지 않도록 공백을 지운 문장으로 중복을 없앤다.
 */
export function cleanTargets(values?: (string | null | undefined)[] | null): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of Array.isArray(values) ? values : []) {
    const text = String(value ?? "").replace(/\s+/g, " ").trim();
    if (!isTargetText(text)) continue;
    const key = text.replace(/[\s·∙.,]/g, "").slice(0, 80);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

/**
 * 설명문(구조화 데이터·메타)으로 쓸 수 있는 첫 문장 — 대상 목록·연락처가 섞인 값은 건너뛴다.
 * 127845 처럼 첨부 요약이 "대상 법률 부문 : … (이메일)" 로 시작하면 다음 후보(한 줄 해설)를 쓴다.
 */
export function firstUsableText(...values: (string | null | undefined)[]): string {
  for (const value of values) {
    const text = String(value ?? "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    // 설명문은 길어도 되지만 연락처·목록 머리가 섞인 값은 설명으로도 읽히지 않는다
    if (CONTACT.test(text) || LIST_HEAD.test(text)) continue;
    return text;
  }
  return "";
}
