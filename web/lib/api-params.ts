/**
 * 목록 API 의 숫자 파라미터(`limit`·`offset`) 읽기 — 없거나 비었으면 기본값.
 *
 * 왜 (2026-12-15 통합 점검, P0)
 *  `Number(null)`·`Number("")` 이 **0** 이라 "값이 없다"와 "0을 보냈다"가 구별되지 않았다.
 *  2026-12-14 목록 API(#52)를 넣으면서 `clampNumber(p.get("limit"), 20, 1, 100)` 을 썼는데,
 *  파라미터 없이 부르면 0 → 하한 1로 깎여 **206건 중 1건**만 나갔다(llms.txt 를 보고 온 에이전트가
 *  "공고 1건"으로 답할 수 있는 상태). 값이 없으면 기본값 20 이 나와야 한다.
 *
 * 정한 선
 *  - 비었거나(`null`·`""`·공백) 숫자가 아니면 기본값.
 *  - 0·음수도 기본값 — `?limit=0` 은 "0건"이 아니라 "값을 안 준 것"으로 본다(빈 목록을 내려 주지 않는다).
 *  - 그 밖에는 `min`~`max` 로 자른다(과도한 부하 방지).
 *
 * 이 파일은 import 가 없다 — web/tests/ux-2026-12-15.test.cjs 가 그대로 실행한다.
 */
export function paramInt(
  value: string | null | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = String(value ?? "").trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  const whole = Math.trunc(parsed);
  if (whole <= 0) return fallback;
  return Math.min(Math.max(whole, min), max);
}

/** 목록 API 가 한 번에 내려 주는 기본 건수 — `limit` 없이 부르면 이만큼 */
export const DEFAULT_LIST_LIMIT = 20;
