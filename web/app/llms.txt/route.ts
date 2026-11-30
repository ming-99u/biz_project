import { getPrograms, statusOf, periodText, todayKst } from "@/lib/programs";
import { FUNDS } from "@/lib/funds";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL, plainTextForLlms } from "@/lib/site";

/**
 * /llms.txt — AI 검색(ChatGPT·Claude·Perplexity 등)이 사이트 구조를 빠르게 파악하도록 하는 안내문.
 * llmstxt.org 형식. 공고 목록은 저장소 스냅샷(또는 DB)에서 읽는다.
 */
export const revalidate = 3600;

export async function GET() {
  const programs = await getPrograms().catch(() => []);
  const open = programs.filter((p) => statusOf(p, todayKst()) !== "closed");
  const lines: string[] = [
    `# ${SITE_NAME}`,
    "",
    `> ${SITE_DESCRIPTION}`,
    "",
    `${SITE_NAME}는 소상공인시장진흥공단·중소벤처기업부의 공식 사이트가 아닌 민간 정보 서비스입니다.`,
    "정책자금 상품의 금리·한도를 비교하고, 상환액·대환 절감액을 계산하며, 소상공인 지원사업 공고를 분야·지역·마감으로 정리해 보여 줍니다.",
    "각 공고 페이지에는 원문 링크와 공고번호, 정리 기준일을 함께 적습니다.",
    `운영: 민간 개인 서비스 (소개: ${SITE_URL}/about, 문의: ${SITE_URL}/contact)`,
    "",
    "## 주요 페이지",
    "",
    `- [홈](${SITE_URL}/): 정책자금 금리 비교·상환 계산·지원사업 공고 입구`,
    `- [자금 금리 비교](${SITE_URL}/funds): 소상공인 정책자금 ${FUNDS.length}개 상품의 기준금리·가산금리·한도·상환방식`,
    `- [상환 계산기](${SITE_URL}/calculator/repay): 5년·거치 2년·원금 70% 3개월 분할·30% 만기 구조로 월 납부액·총 이자 계산`,
    `- [대환 절감 계산기](${SITE_URL}/calculator/refinance): 고금리 대출을 정책 대환으로 바꿀 때의 이자 절감·손익분기`,
    `- [3분 자가진단](${SITE_URL}/me): 업종·업력·매출·근로자·신용점수로 상품별 조건 충족·확인 필요·제외 사유`,
    `- [지원사업 공고](${SITE_URL}/programs): 분야·지역·마감일로 찾는 소상공인 지원사업`,
    `- [후기·건의 게시판](${SITE_URL}/community): 신청 경험·꿀팁과 잘못된 정보 제보`,
    "",
    "## 지원사업 공고",
    "",
    ...open.slice(0, 120).map((p) => {
      const desc = plainTextForLlms(p.summary || p.target || "").slice(0, 160);
      const name = p.name.replace(/\[/g, "(").replace(/\]/g, ")");
      return `- [${name}](${SITE_URL}/programs/${encodeURIComponent(p.id)}): ${p.region} · ${p.category} · ${periodText(p)}${desc ? ` — ${desc}` : ""}`;
    }),
    "",
    "## 서식 다운로드",
    "",
    "공고 상세의 서식은 `/programs/{id}/download?i={번호}` 에서 파일 안내와 공식 원본 주소를 함께 제공합니다.",
    "",
    `사이트맵: ${SITE_URL}/sitemap.xml`,
  ];
  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "s-maxage=3600, stale-while-revalidate=86400" },
  });
}
