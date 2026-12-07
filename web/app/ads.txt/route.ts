import { ADSENSE_PUB_ID } from "@/lib/site";

/**
 * ads.txt — mmooaa.com 하위 사이트가 함께 쓰는 게시자 ID 를 내보낸다(2026-12-07).
 *
 * 종전에는 환경변수가 없으면 404(빈 파일 200 은 애드센스가 "잘못된 ads.txt" 로 본다)였는데,
 * 루트(mmooaa.com)는 같은 게시자의 ads.txt 를 이미 내보내고 있어서 하위 사이트만 404 가 났다.
 * 이제 기본값(lib/site.ts ADSENSE_PUB_ID_DEFAULT)을 쓰므로 바로 200 이 된다.
 */
export const dynamic = "force-static";

export function GET() {
  if (!ADSENSE_PUB_ID) {
    return new Response("ads.txt is not configured\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  const body = `google.com, ${ADSENSE_PUB_ID}, DIRECT, f08c47fec0942fa0\n`;
  return new Response(body, {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
