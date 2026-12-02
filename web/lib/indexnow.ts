/**
 * IndexNow 키 — 검색엔진(Bing·ChatGPT Search·네이버 등 IndexNow 참여 엔진)이
 * 우리 사이트의 주소를 신뢰하고 받아들이려면 `{사이트}/{(키)}.txt` 가 이 값과 같아야 한다.
 *
 * 파일: `web/app/b4c9e5a17d3f2608b1c4e7a9d2f50618.txt/route.ts` (파일명 = 키)
 * 파이프라인: `pipeline/src/biz_data/indexnow.py` 의 `KEY` 와 같은 값이어야 한다
 * (`pipeline/tests/test_indexnow.py` 가 두 값을 대조한다).
 *
 * 키는 비밀이 아니다 — 누구나 열 수 있는 확인용 파일이다. 다만 바꾸면 사이트 재배포와
 * 파이프라인 상수를 함께 바꿔야 하므로 아무 때나 바꾸지 않는다.
 */
export const INDEXNOW_KEY = "b4c9e5a17d3f2608b1c4e7a9d2f50618";

/** 키 파일 주소 — `/llms.txt` 안내와 점검에 쓴다 */
export function indexNowKeyPath(): string {
  return `/${INDEXNOW_KEY}.txt`;
}
