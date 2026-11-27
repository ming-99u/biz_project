import { ADSENSE_PUB_ID } from "@/lib/site";

/**
 * ads.txt — 애드센스 게시자 ID 가 환경변수에 있을 때만 실제 내용을 준다.
 * 없으면 404(빈 파일을 200으로 주면 애드센스가 "잘못된 ads.txt"로 본다).
 *
 * NEXT_PUBLIC_ADSENSE_CLIENT=ca-pub-… 또는 NEXT_PUBLIC_ADSENSE_PUB_ID=pub-… 를 넣으면 켜진다.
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
