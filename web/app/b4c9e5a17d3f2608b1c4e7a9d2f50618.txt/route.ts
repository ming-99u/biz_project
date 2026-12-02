/**
 * IndexNow 키 확인 파일 — `/{INDEXNOW_KEY}.txt`
 *
 * IndexNow 에 주소를 보내는 쪽(파이프라인 `pipeline/src/biz_data/indexnow.py`)은 이 파일을
 * 열어 키가 맞는지 확인한다. 파일명이 곧 키이고, 내용도 키 한 줄이어야 한다.
 * 키 값은 `lib/indexnow.ts` 한 곳에서만 관리한다.
 */
import { INDEXNOW_KEY } from "@/lib/indexnow";

export const dynamic = "force-static";

export function GET() {
  return new Response(`${INDEXNOW_KEY}\n`, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
