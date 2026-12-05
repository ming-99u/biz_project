/**
 * 지원 한도 문구(`1,000만원`·`3억원`)를 구조화 데이터용 숫자로 바꾼다.
 *
 * 상세 JSON-LD 의 `MonetaryAmount`(지원 한도)에 넣으면 검색·AI 에이전트가 "얼마까지 주는 공고인가"를
 * 문장에서 다시 읽지 않고 바로 꺼내 쓸 수 있다(2026-12-05).
 * 문구는 pipeline/refine.py 의 `_format_won` 이 만든 모양(억원·만원·원)을 기준으로 읽는다.
 */

const UNIT_WON: Record<string, number> = {
  억원: 100_000_000,
  억: 100_000_000,
  천만원: 10_000_000,
  천만: 10_000_000,
  백만원: 1_000_000,
  백만: 1_000_000,
  만원: 10_000,
  만: 10_000,
  원: 1,
};

export interface LimitAmount {
  /** 원 단위 금액 */
  value: number;
  /** 화면·구조화 데이터에 함께 적는 원문 문구 */
  text: string;
}

/** 한도 문구에서 첫 금액을 읽는다 — 금액이 없으면 null (추측하지 않는다) */
export function limitAmount(text?: string | null): LimitAmount | null {
  const raw = String(text ?? "").trim();
  if (!raw) return null;
  const match = raw.match(/(\d[\d,]*(?:\.\d+)?)\s*(억원|억|천만원|천만|백만원|백만|만원|만|원)/);
  if (!match) return null;
  const number = Number(match[1].replace(/,/g, ""));
  const unit = UNIT_WON[match[2]];
  if (!Number.isFinite(number) || !unit || number <= 0) return null;
  const value = Math.round(number * unit);
  if (value <= 0) return null;
  return { value, text: raw };
}
