import { periodText, statusOf, todayKst, STATUS_LABEL } from "@/lib/program-filter";
import { CARD_ITEMS } from "@/lib/program-list";
import type { ProgramCardItem } from "@/lib/card-item";
import { limitAmount } from "@/lib/limit-amount";
import { FUNDS } from "@/lib/funds";
import { COMPARE_SLUGS } from "@/lib/compare";
import { INDEXNOW_KEY } from "@/lib/indexnow";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";

/**
 * /llms.txt — AI 검색(ChatGPT·Claude·Perplexity 등)이 사이트 구조를 빠르게 파악하도록 하는 안내문.
 * llmstxt.org 형식.
 *
 * 2026-12-02 보강: 계산기 URL 파라미터 예시(에이전트가 조건을 담은 링크를 만들 수 있게),
 * 정적 조견표가 있는 페이지 명시, 비교 가이드 3편, 서식 다운로드 규칙.
 *
 * 2026-12-16 — 124KB 였던 것을 **30KB 아래**로 줄였다(P2).
 *  전에는 접수 중 공고 190여 건마다 원문 요약 160자를 붙여, 정작 인용에 필요한 **한도·마감**이
 *  문단 속에 묻혔다. 지금은 상위 30건에 이름·마감·한도·지역·분야를 한 줄로 적고, 나머지는
 *  이름·기간만 적는다(주소·구역 구조는 그대로라 이 파일을 읽던 쪽은 고칠 것이 없다).
 *  데이터도 매 요청 DB 가 아니라 시작할 때 만든 카드 목록(lib/program-list.ts)에서 가져온다.
 */
// 배포 때 만든 안내문을 그대로 — 시간 갱신(ISR) 없음(docs/isr-cache.md)
export const revalidate = false;

function sortedOpen(programs: ProgramCardItem[], today: string): ProgramCardItem[] {
  const live = programs.filter((program) => statusOf(program, today) !== "closed");
  return [...live].sort((a, b) => {
    const ea = a.apply_end ?? "9999-12-31";
    const eb = b.apply_end ?? "9999-12-31";
    if (ea !== eb) return ea.localeCompare(eb);
    return b.views - a.views;
  });
}

/**
 * 에이전트가 바로 인용할 수 있는 공고 — 이름·마감·한도·지역·분야·상태 한 줄(2026-12-05, 2026-12-16 보강).
 * 해설의 한 줄 요약(headline)이 있으면 앞에 붙여 "무엇을 주는 공고인가"를 문장 없이도 알 수 있게 한다.
 */
function topOpen(sorted: ProgramCardItem[], today: string, limit: number): string[] {
  return sorted.slice(0, limit).map((program) => {
    const name = program.name.replace(/\[/g, "(").replace(/\]/g, ")");
    const amount = limitAmount(program.limit_text);
    const state = statusOf(program, today);
    // 2027-01-01: 끝 날짜가 없는 공고도 공고문 메모(apply_note)가 있으면 그 기간 문구를 쓴다 —
    // 128625(통합 공고)가 "상시 접수(예산 소진 시 마감)"로 인용되던 자리, 128599(자금별 접수일)
    const deadline = program.apply_end
      ? `${program.apply_end}${program.deadline_time ? ` ${program.deadline_time}` : ""} 마감`
      : program.apply_note
        ? periodText(program, state)
        : "상시 접수(예산 소진 시 마감)";
    const status = STATUS_LABEL[state] ?? "";
    const lead = program.blurb ? `${program.blurb} — ` : "";
    return `- [${name}](${SITE_URL}/programs/${encodeURIComponent(program.id)}): ${lead}${deadline} · 한도 ${amount?.text ?? "공고 확인"} · ${program.region} · ${program.category} · ${status}`;
  });
}

export async function GET() {
  const today = todayKst();
  const open = sortedOpen(CARD_ITEMS, today);
  // 상단 30건(자세히)과 아래 전체 목록(이름·기간)이 겹치지 않게 나눈다
  const TOP = 30;
  const rest = open.slice(TOP);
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
    "## 핵심 경로",
    "",
    `- [지금 신청 가능한 공고](${SITE_URL}/open): 접수 중인 공고만 마감 임박 순으로 모았습니다.`,
    `- [자금 금리 비교](${SITE_URL}/funds): 소상공인 정책자금 ${FUNDS.length}개 상품의 기준금리·가산금리·한도·상환방식 (표가 HTML 로 렌더링됨)`,
    `- [계산기](${SITE_URL}/calculator): 상환 계산기·대환 절감 계산기. 아래 URL 파라미터로 조건을 담아 바로 계산할 수 있습니다.`,
    `- [비교 가이드](${SITE_URL}/compare): 정책 대환 vs 은행 대환, 일반/긴급경영안정자금, 창업/성장 자금을 같은 금리표로 비교한 글 ${COMPARE_SLUGS.length}편`,
    `- [3분 자가진단](${SITE_URL}/me): 업종·업력·매출·근로자·신용점수로 상품별 조건 충족·확인 필요·제외 사유`,
    `- [지원사업 공고](${SITE_URL}/programs): 분야·지역·마감일로 찾는 소상공인 지원사업`,
    `- [서식 안내·다운로드](${SITE_URL}/programs/{공고ID}/download?i={번호}): 파일 정보·준비 서류와 함께 안내한 뒤 기업마당 원문으로 연결`,
    `- [후기·건의 게시판](${SITE_URL}/community): 신청 경험·꿀팁과 잘못된 정보 제보`,
    `- [기계용 목록 API](${SITE_URL}/api/programs?limit=50): 접수 중 공고를 JSON 으로 (아래 '기계용 API' 참고)`,
    "",
    "## 기계용 API (읽기 전용 · robots.txt 허용)",
    "",
    "스크립트·에이전트가 공고 목록을 바로 받아 갈 수 있는 경로입니다. HTML 을 긁지 않아도 됩니다.",
    `- 목록: ${SITE_URL}/api/programs?limit=50&offset=0`,
    "  - 응답: { site, total, limit, offset, includeClosed, items: [{ id, name, category, subcategory, region, provider, agency, target, limitText, rateText, rateKind, applyStart, applyEnd, deadlineTime, status, checkedOn, detailUrl, sourceUrl, attachments, summary, blurb, views, updatedAt, hashtags, hasDocuments }] }",
    "  - limit 최대 100 · offset 최대 2,000 · 기본은 **신청 가능한 공고만**(마감임박순). 마감된 공고까지 보려면 include_closed=1",
    "  - rateKind: loan_rate = 대출금리 / support_rate = 이차보전·이자 지원 비율(대출금리가 아닙니다)",
    "  - status: open(접수 중) · soon(마감 7일 이내) · always(상시) · firstcome(예산 소진 시까지) · closed(마감) · unknown(기간 확인)",
    `- 검색: ${SITE_URL}/api/programs?q=${encodeURIComponent("운전자금")} → { items: [{ id, name, category, region, provider, detailUrl, limitText, applyStart, applyEnd, deadlineTime, status, hasDocuments }], total, hasMore, pageSize }`,
    "  - 2글자부터 검색 · 기본 8건 · pageSize(별칭 limit) 최대 20건 · `total` 은 전체 일치 수, `hasMore` 는 더 남은 결과 여부",
    "  - 검색 범위: 공고 이름·요약·기관·지역·해시태그 (마감된 공고는 빼고 찾습니다)",
    "  - 띄어쓰기는 가리지 않습니다 — `통합공고` 와 `통합 공고` 는 같은 결과입니다 (2026-12-30)",
    `- 검색 별칭: ${SITE_URL}/api/search?q=${encodeURIComponent("운전자금")} → 위 검색 주소로 이동(307). 응답 모양은 같습니다`,
    "- 목록과 검색 모두 `limit`·`pageSize` 중 아무거나 쓰셔도 됩니다(목록 최대 100·검색 최대 20).",
    "- 두 경로 모두 캐시됩니다(브라우저 1~5분·엣지 1시간). 같은 주소를 반복해서 부르지 마세요.",
    "",
    "## 계산기 URL 파라미터 (조건을 담은 링크 만들기)",
    "",
    "계산기·자가진단은 URL 쿼리로 입력값을 미리 채울 수 있습니다. 사용자 조건을 알고 있다면 값을 담아 링크하세요.",
    "**한글 값은 반드시 URL 인코딩합니다** — 인코딩하지 않은 주소(예: `region=수도권`)는 서버가 400 으로 돌려줍니다. 브라우저 주소창은 자동으로 인코딩하지만, 스크립트에서는 `encodeURIComponent` 를 쓰세요.",
    `- 상환 계산기: ${SITE_URL}/calculator/repay?principal=50000000&rate=4.72&grace=2&term=3&method=split70&fee=0.5`,
    "  - principal 대출금(원, 100만~100억) · rate 연금리(%, 0~30) · grace 거치기간(년) · term 상환기간(년)",
    "  - method: split70(소진공 표준) | equal-payment(원리금균등) | equal-principal(원금균등) · fee 보증료율(%)",
    `- 대환 절감 계산기: ${SITE_URL}/calculator/refinance?balance=50000000&oldRate=9.5&years=5&newRate=4.5&fee=0`,
    "  - balance 남은 잔액(원) · oldRate 기존 금리(%) · years 남은 기간(년) · newRate 대환 금리(%) · fee 중도상환수수료율(%)",
    `- 3분 자가진단: ${SITE_URL}/me?type=retail&years=5&age=45&revenue=80000000&employees=2&credit=850&region=${encodeURIComponent("수도권")}&flags=woman`,
    "  - type: manufacturing | construction | transport | mining | retail | food | service | beauty | realestate | finance | professional | leisure | other",
    `  - region: ${encodeURIComponent("수도권")} | ${encodeURIComponent("비수도권")} (인코딩된 값) · credit NCB 신용점수(1~1000)`,
    "  - flags(콤마): woman · disability · youthWorker · creditEducation · highRateLoan · rehab · growth · disaster · homeplus · geoje · taxDelinquency · closed",
    `- 금리 비교표 필터: ${SITE_URL}/funds?channel=${encodeURIComponent("대리대출")}&group=${encodeURIComponent("일반경영안정자금")}&sort=rate&prefer=1&q=${encodeURIComponent("청년")}`,
    "",
    "## 계산기 페이지의 정적 표",
    "",
    "계산기 페이지의 초기 HTML 에는 대표 조건의 표가 그대로 들어 있어, 브라우저 없이도 숫자를 읽고 인용할 수 있습니다.",
    "- /calculator/repay — 대출금(3천만·5천만·1억원) × 금리별 월 평균 납부액·총 이자",
    "- /calculator/refinance — 잔액 × 기존 금리(7·9.5·12%)별 5년 총 이자 절감액",
    "- /me — 정책자금 18개 상품의 적용금리·한도·기간 표",
    "",
    `## 비교 가이드`,
    "",
    "상황별 비교 글 — 표와 숫자가 HTML 로 렌더링되어 있습니다.",
    ...COMPARE_SLUGS.map((slug) => `- [${SITE_URL}/compare/${slug}](${SITE_URL}/compare/${slug})`),
    "",
    `## 지금 신청 가능한 공고 (마감 임박 상위 ${Math.min(TOP, open.length)}건)`,
    "",
    "이 글을 쓰는 시점(배포 시점)의 목록입니다. 마감일·한도는 공고 원문과 상세 페이지에서 다시 확인하세요.",
    ...topOpen(open, today, TOP),
    "",
    `## 지원사업 공고 (접수 중 ${open.length}건 — 위 상위 ${Math.min(TOP, open.length)}건은 빼고 나머지)`,
    "",
    ...rest.map((p) => {
      const name = p.name.replace(/\[/g, "(").replace(/\]/g, ")");
      return `- [${name}](${SITE_URL}/programs/${encodeURIComponent(p.id)}): ${p.region} · ${p.category} · ${periodText(p, statusOf(p, today))}`;
    }),
    "",
    "## 서식 다운로드",
    "",
    "공고 상세의 서식은 `/programs/{id}/download?i={번호}` 에서 파일 정보·준비 서류·관련 공고와 함께 안내하고, 공식 원본 주소로 연결합니다.",
    "파일을 복사해 두지 않으며, i 는 0~7 입니다.",
    "",
    `사이트맵: ${SITE_URL}/sitemap.xml`,
    `IndexNow 키 파일: ${SITE_URL}/${INDEXNOW_KEY}.txt`,
    "",
  ];
  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "s-maxage=3600, stale-while-revalidate=86400" },
  });
}
