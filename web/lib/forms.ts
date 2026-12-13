/**
 * 서식(공고문 첨부) 다운로드 — 순수 함수만 둔다.
 *
 * 상세 페이지의 `다운로드 ↗` 는 정부·기업마당 파일 주소로 바로 가지 않고, 우리 사이트의
 * 서식 다운로드 안내(`/programs/[id]/download?i=N`)를 새 창으로 연다. 그 화면에서 이 파일이 어느
 * 사업의 무엇인지, 함께 준비할 서류와 놓치기 쉬운 점을 먼저 보여 준 뒤 공식 파일 주소로 보낸다.
 * (기업마당에는 광고를 넣을 수 없어, 받는 사람에게 광고가 닿는 자리를 우리 쪽에 두는 것이기도 하다)
 *
 * 보안: 주소를 쿼리(`url=`)로 받지 않는다 — 받으면 우리 주소로 아무 데나 보내는 오픈 리다이렉트가 된다.
 * 글(id)과 서식 번호(i)만 받고, 실제 파일 주소는 서버가 `guide.forms[i]` 에서 https 인지 확인한 것만 쓴다.
 */
import type { ProgramGuide, ProgramForm } from "./programs";

/** `guide.forms` 는 최대 8개 — 서식 번호는 0~7 만 유효하다 */
export const MAX_FORM_INDEX = 7;

/** 공식 파일 주소인지 — https 만 (http·javascript·상대 주소는 버린다) */
export function isFormUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    // 자격증명(user:pw@)·IP·로컬 주소는 공식 파일 주소가 아니다
    if (parsed.protocol !== "https:" || !parsed.hostname) return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (!host.includes(".") || host === "localhost" || /^[0-9.]+$/.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

/** 원문이 실제 파일 대신 주는 자리표시 이름 — 다운로드 버튼으로 두면 눌러도 빈 파일을 받는다 */
const FORM_PLACEHOLDER_NAMES = new Set([
  "첨부파일없음",
  "첨부파일없습니다",
  "첨부파일이없습니다",
  "첨부파일없슴",
  "첨부파일미첨부",
  "첨부없음",
  "첨부없습니다",
  "첨부없슴",
  "첨부파일",
  "파일없음",
  "서식없음",
  "서식없습니다",
  "별첨없음",
  "미첨부",
  "무첨부",
  "해당없음",
  "해당사항없음",
  "해당사항없슴",
  "없음",
  "na",
  "none",
  "null",
  "placeholder",
]);

const EXT = /\.(?:hwp|hwpx|hml|pdf|docx?|xlsx?|pptx?|zip|alz|7z|rar|txt|csv|jpe?g|png|gif|bmp|tiff?)$/i;
const NOISE = /[\s.,·、…\-_~'"“”‘’()[\]{}<>|/\\]+/g;

/** 서식명 비교용 키 — 확장자·공백·문장부호를 떼고 소문자로 */
export function formNameKey(name: string): string {
  return (name ?? "").replace(EXT, "").replace(NOISE, "").toLowerCase();
}

/** `첨부파일없음.hwp` 처럼 파일이 없는 자리표시 이름인가. 빈 이름은 false(주소에서 이름을 얻는다) */
export function isPlaceholderFormName(name: string | null | undefined): boolean {
  const raw = (name ?? "").trim();
  if (!raw) return false;
  const key = formNameKey(raw);
  if (!key) return true;
  if (FORM_PLACEHOLDER_NAMES.has(key)) return true;
  return FORM_PLACEHOLDER_NAMES.has(key.replace(/\d+$/, ""));
}

function nameFromUrl(url: string): string {
  try {
    const base = new URL(url).pathname.split("/").pop() ?? "";
    const name = decodeURIComponent(base);
    return name.includes(".") ? name : "";
  } catch {
    return "";
  }
}

/**
 * 첨부 목록(`{name,url}` 또는 `"이름 https://…"`) → 서식 목록.
 * 주소가 없거나 https 가 아닌 항목, 자리표시 이름은 버리고 같은 주소는 한 번만 둔다.
 * 2차 가공(pipeline `parse_forms`)과 같은 규칙 — 화면·DB 어느 쪽에서도 빈 버튼을 만들지 않는다.
 */
export function parseForms(items: unknown): ProgramForm[] {
  const list = Array.isArray(items) ? items : items && typeof items === "object" ? [items] : [];
  const out: ProgramForm[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    let name = "";
    let url = "";
    if (typeof item === "string") {
      const match = item.match(/https?:\/\/[^\s"'<>]+/);
      url = match ? match[0] : "";
      name = match ? item.slice(0, match.index).trim() : item.trim();
    } else if (item && typeof item === "object") {
      const obj = item as { name?: unknown; url?: unknown };
      name = typeof obj.name === "string" ? obj.name.trim() : "";
      url = typeof obj.url === "string" ? obj.url.trim() : "";
    }
    if (!isFormUrl(url) || seen.has(url)) continue;
    if (isPlaceholderFormName(name)) continue;
    const label = name || nameFromUrl(url);
    if (isPlaceholderFormName(label)) continue;
    seen.add(url);
    out.push({ name: (label || "서식").slice(0, 120), url });
    if (out.length >= MAX_FORM_INDEX + 1) break;
  }
  return out;
}

/** 공고의 서식 목록 — guide.forms 가 있으면 그것, 없으면 첨부 목록에서 만든다 */
export function formsOf(guide: ProgramGuide | null | undefined, attachments: { name: string; url: string }[]): ProgramForm[] {
  const fromGuide = guide?.forms;
  const parsed = parseForms(fromGuide && fromGuide.length ? fromGuide : attachments);
  return parsed;
}

/**
 * 첨부 파일이 '신청 서식'인지 '첨부 공고문'인지 — 파일 이름으로만 가른다(파일을 열어 보지 않는다).
 *
 * 2026-12-13: 기업마당 첨부는 대부분 공고문 PDF 인데 화면이 모두 '신청 서식 N개 / 서식을 먼저 받아 두면…'
 * 으로 보여, 서식이 따로 없는 공고에서 없는 서식을 찾아가게 만들었다(128349·128359·…통합공고.pdf).
 * 서식/신청서/양식 같은 말이 있을 때만 '서식', 공고/안내/계획 같은 말이면 '공고문', 둘 다 없으면 서식으로 본다.
 * ("사업계획서 양식"처럼 둘 다 있는 이름은 서식 — 실제로 내려받아 적는 파일이다)
 */
const FORM_NAME = /서식|신청서|양식|별지|동의서|확인서|계획서|신고서/;
const NOTICE_NAME = /공고|안내|계획|모집|시행|지침|공지|요강|설명회/;

export type AttachmentLabel = "서식" | "공고문";

export function attachmentLabel(name: string | null | undefined): AttachmentLabel {
  const key = formNameKey(name ?? "");
  if (!key) return "서식";
  if (FORM_NAME.test(key)) return "서식";
  if (NOTICE_NAME.test(key)) return "공고문";
  return "서식";
}

/** 이 첨부가 공고문(안내·계획·공고 PDF)인가 — '신청 서식' 이라는 라벨을 붙이지 않게 */
export function isNoticeAttachment(name: string | null | undefined): boolean {
  return attachmentLabel(name) === "공고문";
}

/**
 * `?i=` 값 → 서식 번호.
 * - 없음(undefined·빈 값) → 0 (첫 번째 서식 — 링크에 i 가 빠져도 열린다)
 * - "0"~"7" 만 받는다. "1.5"·"-1"·"1abc"·" 1" 같은 값은 null → 호출부가 notFound()
 */
export function parseFormIndex(raw: string | string[] | undefined): number | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === undefined || value === "") return 0;
  if (!/^[0-9]$/.test(value)) return null;
  const index = Number(value);
  return index <= MAX_FORM_INDEX ? index : null;
}

/** 번호에 해당하는 서식 — 없거나 주소가 https 공식 주소가 아니면 null */
export function pickForm(forms: ProgramForm[] | undefined, index: number): ProgramForm | null {
  if (!forms || !Number.isInteger(index) || index < 0 || index >= forms.length) return null;
  const form = forms[index];
  if (!form || !form.name || !isFormUrl(form.url)) return null;
  return form;
}

/** 같은 글의 다른 서식 — 현재 서식을 뺀 나머지 (번호는 `guide.forms` 의 원래 자리) */
export function otherForms(forms: ProgramForm[] | undefined, index: number): { form: ProgramForm; index: number }[] {
  if (!forms) return [];
  return forms
    .map((form, i) => ({ form, index: i }))
    .filter(({ form, index: i }) => i !== index && !!form.name && isFormUrl(form.url))
    .slice(0, MAX_FORM_INDEX);
}

/** 서식 다운로드 안내 페이지 주소 — 공고 주소는 id 그대로(인코딩) */
export function downloadPath(id: string, index: number): string {
  return `/programs/${encodeURIComponent(id)}/download?i=${index}`;
}

/** 파일 형식 이름 — 서식 이름의 확장자로만 판단한다 (파일을 열어 보지 않는다) */
const FILE_KIND: Record<string, string> = {
  hwp: "한글(HWP)",
  hwpx: "한글(HWPX)",
  hml: "한글(HML)",
  pdf: "PDF",
  doc: "Word",
  docx: "Word",
  xls: "Excel",
  xlsx: "Excel",
  ppt: "PowerPoint",
  pptx: "PowerPoint",
  zip: "압축(ZIP)",
};

/** 서식 이름 → 화면에 적을 파일 형식 (모르는 확장자는 대문자로) */
export function fileKind(name: string): string | undefined {
  const ext = /\.([a-z0-9]{2,5})$/i.exec(name.trim())?.[1]?.toLowerCase();
  return ext ? FILE_KIND[ext] ?? ext.toUpperCase() : undefined;
}
