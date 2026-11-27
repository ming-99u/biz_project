/** 숫자·금액 표시 — 화면과 테스트가 같은 함수를 쓴다 */

/** 12345678 → "12,345,678" */
export function num(n: number): string {
  if (!Number.isFinite(n)) return "0";
  return Math.round(n).toLocaleString("en-US");
}

/** 12345678 → "12,345,678원" */
export function won(n: number): string {
  return `${num(n)}원`;
}

/** 12345678 → "1,235만원" (읽기용, 만원 미만은 반올림) */
export function manwon(n: number): string {
  return `${num(Math.round(n / 10000))}만원`;
}

/** 150000000 → "1억 5,000만원" */
export function shortWon(n: number): string {
  const abs = Math.abs(Math.round(n));
  if (abs >= 100000000) {
    const eok = Math.floor(abs / 100000000);
    const rest = Math.round((abs % 100000000) / 10000);
    return rest > 0 ? `${eok}억 ${num(rest)}만원` : `${eok}억원`;
  }
  if (abs >= 10000) return manwon(abs);
  return won(abs);
}

/** "4.5" → "4.5%", 4 → "4%" */
export function pct(n: number): string {
  return `${Number(n.toFixed(2))}%`;
}

/** 입력값 정리 — 콤마·원·공백을 걷어낸 숫자만 */
export function digits(s: string): string {
  return (s ?? "").replace(/[^\d]/g, "");
}

/** 3자리 콤마 — 입력 중에도 보이게 */
export function withCommas(s: string): string {
  const d = digits(s);
  if (!d) return "";
  return Number(d).toLocaleString("en-US");
}
