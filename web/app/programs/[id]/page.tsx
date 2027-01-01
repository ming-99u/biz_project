import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  getProgram,
  getPrograms,
  periodText,
  isExpired,
  statusOf,
  guideOf,
  excerpt,
  reviewsOf,
  partialExtraction,
  todayKst,
  updatedOn,
  kstDate,
  excludesSmallBusiness,
} from "@/lib/programs";
import { formsOf, downloadPath, attachmentLabel } from "@/lib/forms";
import { isExtendedNotice, isStaleFirstCome, STALE_FIRSTCOME_LABEL } from "@/lib/program-filter";
import AdGate from "@/components/AdGate";
import { DeadlineBadge, DeadlineFact, ExpiredNotice } from "@/components/Deadline";
import RepayPreviewCard from "@/components/RepayPreviewCard";
import SubsidyRateNote from "@/components/SubsidyRateNote";
import { repayPreview, repayHref, isLoanProgram, subsidyRateText } from "@/lib/repay-preview";
import { cleanTargets, firstUsableText, isTargetText } from "@/lib/target";
import { programFaq, faqJsonLd, FAQ_MIN } from "@/lib/faq";
import { loadCalcRules } from "@/lib/calc-config";
import RelatedForms from "@/components/RelatedForms";
import RelatedPrograms from "@/components/RelatedPrograms";
import CommunityProgramReviews from "@/components/CommunityProgramReviews";
import ProgramReviews from "@/components/ProgramReviews";
import AddToCalendar from "@/components/AddToCalendar";
import CompareLinks from "@/components/CompareLinks";
import CrossSiteHint from "@/components/CrossSiteHint";
import TrustBox from "@/components/TrustBox";
import { pickRelated } from "@/lib/related";
import { limitAmount } from "@/lib/limit-amount";
import { amountFact, rateFact } from "@/lib/fact-labels";
import { SITE_URL, metaDescription } from "@/lib/site";
import { FUNDS_CHECKED } from "@/lib/site";
import { SITE_NAME } from "@/lib/site";
// 유사 공고 후보는 시작할 때 한 번 만든 목록에서 고른다 — 상세를 그릴 때마다 DB 337행을 다시
// 읽고 다듬던 자리(실측 63ms)가 캐시가 빈 순간 503(1102) 이 되던 원인이었다(2026-12-16).
import { KNOWN_IDS, RELATED_POOL } from "@/lib/program-pool";

interface PageProps {
  params: Promise<{ id: string }>;
}

/**
 * 한 번에 미리 그리는 상세 페이지 수 — 지금 공개+마감 전체(150건 남짓)를 덮을 만큼 크게 둔다.
 * (빌드 시간은 페이지당 수십 ms 수준이다. 넘치면 그 글만 요청 때 그린다.)
 */
const STATIC_PARAM_LIMIT = 1000;

/**
 * 공고 id 모양 — `bizinfo:PBLN_000000000128332` (원문 id·source_id 둘 다 이 모양이다).
 * 상세 주소에 이 모양이 아닌 값이 오면 DB 를 보기 전에 404 로 끝낸다.
 */
const PROGRAM_ID_SHAPE = /^[a-z][a-z0-9_]{0,20}:[0-9A-Za-z_-]{2,80}$/;

/**
 * 없는 상세 주소를 **빨리 404** 로 돌려보낸다 (2026-12-17).
 *
 * 예전에는 봇이 임의의 주소(`/programs/bizinfo:PBLN_…9999`, `/programs/abc`)를 훑으면 매번 DB 를
 * 두 번(id·source_id) 조회하고 화면을 끝까지 그리려 했다 — 배포 뒤 새 글이 아닌데도 wall 0.29~2.16s 가
 * 걸렸고, 그 CPU 가 무료 플랜 10ms 를 넘기면 1102 가 된다. 지금은 모양이 틀리거나 스냅샷에 없는 id 면
 * 여기서 끝낸다. 배포는 스냅샷을 DB 공개분과 맞춘 뒤(`ai-snapshot`) 일어나므로, 스냅샷에 없는 id 는
 * 화면에 나가는 글도 아니다.
 */
function definitelyMissing(id: string): boolean {
  return !PROGRAM_ID_SHAPE.test(id) || !KNOWN_IDS.has(id);
}

/** 배열이 아닌 값(옛 DB 행·문자열)이 와도 화면이 깨지지 않게 — 렌더 예외가 500 이 되던 자리를 막는다 */
function list<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value : [];
}

/**
 * 빌드 시 커밋된 스냅샷(또는 DB)으로 상세 페이지를 미리 만든다(색인·속도).
 *
 * 2026-12-05: 상한을 120건에서 **전체**로 넓혔다. 120건 밖의 공고(마감 14건 + 모집 중 밖)는 요청이 올 때
 * Worker 에서 그렸는데, 그 경로에서 간헐적으로 500(Internal Server Error)이 나왔다.
 * 지금 공개·마감된 글은 모두 빌드 때 그리고, 그 뒤 새로 공개된 글만 요청 때 그린다(dynamicParams).
 */
export async function generateStaticParams() {
  const programs = await getPrograms();
  // 지금 신청 가능한 공고를 먼저 미리 만든다 — 마감 글까지 같은 상한을 나눠 쓰면 모집 중 공고가 밀린다.
  const live = programs.filter((program) => !isExpired(program));
  const closed = programs.filter((program) => isExpired(program));
  // 넘치는 만큼은 요청 때 그린다(noindex, lib/program-filter.ts 의 isExpired).
  return [...live, ...closed].slice(0, STATIC_PARAM_LIMIT).map((program) => ({ id: program.id }));
}

export const dynamicParams = true;

/**
 * 상세 화면은 **배포 때 한 번** 그린다(시간 갱신 없음) — 2026-12-03 네 사이트 통일(docs/isr-cache.md).
 *
 * Workers 무료 플랜에서 `revalidate = 300` 같은 시간 갱신을 켜면, 캐시가 STALE 이 된 뒤의 재생성이
 * 요청 수명이 끝나며 버려져 그 화면이 500 으로 끝나는 사고가 났다(복지모아 실측 40~50%).
 * 배포 뒤 새로 공개된 글은 dynamicParams 로 요청 때 그리고, 그 결과는 다음 배포까지 캐시된다.
 *
 * 그래서 "공개 직전에 한 번 열렸던 주소가 404 로 굳는" 문제(2026-12-09 128298)는 revalidate 로 풀지 않고,
 * **AI 가 공개한 직후 사이트를 다시 배포**해 풀는다(.github/workflows/ai-apply.yml).
 */
export const revalidate = false;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const programId = decodeURIComponent(id);
  if (definitelyMissing(programId)) return { title: "공고를 찾을 수 없습니다" };
  const program = await getProgram(programId);
  if (!program) return { title: "공고를 찾을 수 없습니다" };
  /**
   * 메타 설명 = 한 줄 해설(없으면 요약) + **한도·마감**.
   *
   * 2026-12-16: 전에는 원문 요약을 150자에서 그냥 잘라 `…`를 붙였다. 그래서 검색 결과 스니펫이
   * "…그 결과를 신규 군수품 채택 및 상용전환 결정 …" 처럼 문장 중간에서 끊기고, 정작 사람이
   * 찾는 **얼마까지·언제까지**가 잘려 나갔다(128328·128368). 지금은 한도·마감을 먼저 자리로 잡고
   * 남는 글자만 해설로 채운다.
   */
  const guide = guideOf(program);
  const amount = limitAmount(filled(guide?.limit_text, program.limit_text));
  const facts = [
    amount ? `지원 한도 ${amount.text}` : "",
    program.apply_end ? `${program.apply_end} 마감` : "",
  ].filter(Boolean).join(" · ");
  const room = Math.max(60, 150 - facts.length - 3);
  const lead = metaDescription(firstUsableText(guide?.headline, guide?.attachment_summary, program.summary, program.target), room);
  const description = metaDescription([lead, facts].filter(Boolean).join(" · "), 150);
  return {
    title: program.name,
    description,
    alternates: { canonical: `/programs/${encodeURIComponent(program.id)}` },
    openGraph: { title: program.name, description, type: "article", url: `${SITE_URL}/programs/${encodeURIComponent(program.id)}` },
    // 마감된 공고 — 주소는 살아 있고 링크로는 열리지만, 검색 결과에 지난 공고를 남기지 않는다
    ...(isExpired(program) && { robots: { index: false, follow: true } }),
  };
}

function paragraphs(text: string): string[] {
  return text
    .split(/\n{2,}|\r\n\r\n/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 12);
}

/**
 * 여러 칸 중 실제 값이 있는 첫 값 — '공고 확인' 빈칸 표시가 다른 칸의 금액을 가리지 않게.
 * (2026-12-04: 요약 카드가 '공고 확인'인데 본문에는 금액이 있던 불일치)
 */
function filled(...values: (string | null | undefined)[]): string {
  for (const value of values) {
    const text = (value ?? "").trim();
    if (text && text !== "공고 확인" && text !== "-" && text !== "—") return text;
  }
  return "";
}

export default async function ProgramDetailPage({ params }: PageProps) {
  const { id } = await params;
  const programId = decodeURIComponent(id);
  if (definitelyMissing(programId)) notFound();
  const program = await getProgram(programId);
  if (!program) notFound();

  const closed = isExpired(program);
  // 마감 배지·마감 칸은 브라우저가 오늘 날짜로 다시 센다(components/Deadline.tsx) —
  // 캐시된 화면에서 이미 끝난 공고가 'D-3' 로 남지 않게.
  const today = todayKst();
  // 화면 안 모든 마감 문구가 같은 값을 쓰게 한다(선착순은 '기간 확인'이 아니라 예산 소진 표기)
  const status = statusOf(program, today);
  const guide = guideOf(program);
  const reviews = reviewsOf(guide);
  // 2026-12-20: PDF 추출이 크게 깨진 공고(128438) — 상세에 '일부 내용만 확인됨' 배지를 단다
  const partialExtract = partialExtraction(program);
  const limit = limitAmount(filled(guide?.limit_text, program.limit_text));
  // 금액·기간을 못 뽑은 공고 — 빈 칸에 '공고 확인'을 써 넣는 대신 '공고문 확인 필요'로 안내한다 (2026-12-10)
  const hasAmount = Boolean(filled(guide?.limit_text, program.limit_text));
  const hasPeriod = Boolean(program.apply_start || program.apply_end);
  const needsNotice = !hasAmount && !hasPeriod;
  const periodLabel = program.apply_start && program.apply_end && program.apply_start !== program.apply_end ? "신청 기간" : "신청 마감";
  const forms = formsOf(guide, list(program.attachments));
  /**
   * 서식과 공고문을 파일 이름으로 가른다(2026-12-13) — …통합공고.pdf 를 '신청 서식'이라 하지 않게.
   * index 는 `guide.forms` 의 원래 자리 — 다운로드 안내 주소(`?i=`)가 그 번호를 쓴다.
   */
  const formEntries = forms.map((form, index) => ({ form, index }));
  const applicationForms = formEntries.filter(({ form }) => attachmentLabel(form.name) === "서식");
  const noticeFiles = formEntries.filter(({ form }) => attachmentLabel(form.name) === "공고문");
  const primaryFile = applicationForms[0] ?? noticeFiles[0];
  /**
   * 공고문이 "별지 1~5호" 처럼 **서식을 본문에 붙여 둔** 공고인가 (2026-12-16).
   *
   * 128328(국방부)·128184(하동군)은 첨부된 공고문 PDF 안에 별지 서식이 들어 있는데,
   * 서식 파일을 따로 첨부하지 않았다는 이유로 화면이 "서식이 따로 없는 공고예요"라고 단정했다.
   * 사실과 다른 안내라, 첨부 본문·해설에 별지·붙임 서식 언급이 있으면 그 사실을 먼저 알린다.
   */
  const annexForms = /별지\s*제?\s*\d|별지\s*서식|붙임\s*\d*\s*(?:서식|양식)|서식\s*제?\s*\d\s*호/.test(
    `${program.attachment_text ?? ""} ${guide?.guide_text ?? ""} ${guide?.attachment_summary ?? ""}`,
  );
  /** 첨부 목록 중 서식 카드에 이미 나온 파일 — 같은 PDF 를 두 번 나열하지 않는다(모바일 중복) */
  const formUrls = new Set(forms.map((form) => form.url));
  const otherAttachments = list(program.attachments).filter((file) => !formUrls.has(file.url));
  // 이 공고가 융자라면 첫 화면에서 월 상환액을 미리 보여 준다(보조금·바우처 공고에는 붙이지 않는다)
  const calcRules = await loadCalcRules();
  // 비교·계산 블록도 같은 기준 — 보조금·바우처 공고에 금리·상환 계산을 권하지 않는다(2026-12-13)
  const loanProgram = isLoanProgram({
    name: program.name,
    category: program.category,
    summary: program.summary,
    rateText: guide?.rate_text ?? program.rate_text,
    guide,
  });
  const preview = repayPreview(
    {
      name: program.name,
      category: program.category,
      summary: program.summary,
      rateText: guide?.rate_text ?? program.rate_text,
      limitText: program.limit_text,
      guide,
    },
    calcRules.repay,
    calcRules.funds.baseRate,
  );
  // 계산기 링크에 공고의 한도·금리를 실어 보낸다 — 융자 공고인데 계산기에서 다시 입력하던 자리(2026-12-08).
  // 계산기는 `principal`·`rate`·`balance`·`newRate` 쿼리를 이미 받는다(lib/prefill.ts).
  const repayCalcHref = preview ? repayHref(preview) : "/calculator/repay";
  const refinanceCalcHref = preview
    ? `/calculator/refinance?balance=${preview.principal}&newRate=${preview.rate}`
    : "/calculator/refinance";
  // 이차보전(이자 지원) 공고는 상환 카드 대신 안내를 둔다 — 지원율은 대출금리가 아니다(2026-12-14)
  const subsidyText = closed ? null : subsidyRateText({ rateText: guide?.rate_text ?? program.rate_text, guide });
  // 핵심 요약과 '공고문에서 뽑은 핵심'이 같은 문장을 두 번 보여 주지 않게 —
  // 요약에 이미 나온 대상 문장은 아래 목록에서 뺀다(2026-12-07).
  //
  // 2026-12-14: '지원 대상' 칸에 대상이 아닌 값(상담 분야 목록·연락처)이 올라간 글을 걸러 낸다.
  //  127845 는 "법률 부문 : … 이메일 접수 (cabeceo@kfme.or.kr)" 이 대상으로 나갔고, 같은 문장이
  //  JSON-LD 설명에도 들어가 검색·AI 인용에 노출됐다. 값의 생김새로 거르고(lib/target.ts) 가능한 후보를 쓴다.
  const guideTargets = cleanTargets(list(guide?.targets));
  const rawTarget = isTargetText(program.target) ? String(program.target ?? "").trim() : "";
  const keyTarget = (guideTargets[0] || rawTarget || "").trim();
  const squashed = (text: string) => text.replace(/[\s·∙.,·]/g, "").slice(0, 60);
  const extraTargets = guideTargets.filter((target) => squashed(target) !== squashed(keyTarget));
  /**
   * 아래 '지원 대상' 섹션 — 요약 카드가 세 줄에서 자를 수 있는 **긴 원문 대상**만 펼쳐 보여 준다.
   * (126643 처럼 요약은 정확한데 아래에서 '중소기업' 한 단어로 자기모순이 생기던 자리, 2026-12-14)
   */
  const longTarget =
    rawTarget && rawTarget.length > 60 && squashed(rawTarget) !== squashed(keyTarget) && !extraTargets.some((t) => squashed(t) === squashed(rawTarget))
      ? rawTarget
      : "";
  // '공고문에서 뽑은 핵심'의 한도·금리 카드는 핵심 요약과 **같은 값**이다(filled() 가 guide.limit_text 를 먼저 쓴다).
  // 그래서 그 칸을 없애고, 요약에 없는 내용(대상 목록·정리 문장)만 남긴다 — 남는 게 없으면 구획을 접는다.
  const hasKeyDetail = extraTargets.length > 0 || Boolean(guide?.guide_text);
  /**
   * 이 '핵심' 구획은 어디서 나온 것인가 — 첨부 공고문을 읽었을 때만 "공고문에서 뽑은 핵심 / 첨부 공고문 자동 정리"다.
   * 첨부가 없거나 하나도 못 읽었거나(0자) 200자 미만이면 기업마당 요약에서 정리한 것이라 그대로 적는다(2026-12-13).
   * (127845: 공고문 PDF 를 못 읽었는데 '공고문에서 뽑은 핵심'이라 적혀 있었다)
   */
  const attachmentChars = Number(guide?.quality?.attachment_chars ?? guide?.attachment_chars ?? 0);
  const summaryBased =
    list(program.attachments).length === 0 ||
    !program.attachment_hash ||
    (attachmentChars > 0 && attachmentChars < 200);
  const keyHeading = summaryBased ? "공고에서 뽑은 핵심" : "공고문에서 뽑은 핵심";
  const keyNote = summaryBased ? "공고 요약으로 정리" : "첨부 공고문 자동 정리";
  const hasDocuments = list(guide?.documents).length > 0;
  /** 기간을 연장한 공고 — 시작일이 몇 달 전으로 보이는 이유를 화면에서도 설명한다(2026-12-16) */
  const extended = isExtendedNotice(program.name);
  // 2026-12-21: 시작일이 60일 넘게 지난 선착순 공고 — 잔여 예산 확인 안내·배지
  const staleFirstCome = isStaleFirstCome(program, today);
  // 공고문에서 뽑은 마감 시각 HH:MM — 날짜 칸(apply_end)과 따로 병기한다
  const deadlineTime = program.deadline_time ?? null;
  const endTimeSuffix = deadlineTime ? `${deadlineTime.length === 5 ? `${deadlineTime}:00` : deadlineTime}` : "23:59:59";
  const endIso = program.apply_end ? `${program.apply_end}T${endTimeSuffix}+09:00` : null;
  // 첨부 목록의 링크도 전용 다운로드 페이지를 거치게 한다 — 기업마당 파일 주소로 바로 내보내지 않는다(2026-12-02)
  const formIndexOfUrl = new Map(forms.map((form, index) => [form.url, index]));
  const quotes = excerpt(program, 4);
  // 화면 표시·JSON-LD·사이트맵이 같은 날짜를 쓰게 한다 — 재작성하면 함께 갱신된다(2026-12-09)
  const checkedOn = updatedOn(program, guide);
  /**
   * JSON-LD 설명문 — 기업마당 원문 요약(`❍` 기호·줄바꿈 섞인 문장)보다 **AI 해설**을 먼저 쓴다(2026-12-08).
   * 답변 엔진이 인용하는 자리라, 공고문에서 뽑은 3줄 정리(attachment_summary) → 한 줄 해설(headline)
   * → 원문 요약 순으로 고르고 한 줄로 뭉친다.
   */
  const jsonLdDescription =
    firstUsableText(guide?.attachment_summary, guide?.headline, program.summary, program.target);
  /**
   * 자주 묻는 질문 — 4개 사이트 공통 포맷(2026-12-14). gov·edu·home 상세에는 있는데 biz 만 없었다.
   * 질문·답은 공고 데이터에 있는 것만 쓰고(lib/faq.ts), 답이 2개 미만이면 블록도 구조화 데이터도 그리지 않는다.
   */
  const faqItems = programFaq({
    name: program.name,
    guideFaq: (guide as { faq?: unknown } | null | undefined)?.faq,
    targets: keyTarget ? [keyTarget] : [],
    target: rawTarget,
    amountText: filled(guide?.limit_text, program.limit_text),
    rateText: filled(guide?.rate_text, program.rate_text),
    periodText: periodText(program, status),
    applyMethod: program.apply_method,
    documents: list(guide?.documents),
    exclusions: list(guide?.exclusions),
    pitfalls: list(guide?.pitfalls),
    contact: program.contact,
  });
  const faqLd = faqJsonLd(faqItems);
  // 유사 공고 — 4개 사이트 공통 점수제(lib/related.ts): 같은 지역·분야·낱말, 마감임박 가점. 최소 3건 보장
  const related = pickRelated(RELATED_POOL, {
    category: program.category,
    region: program.region,
    keywords: [program.subcategory, program.category, ...list(program.hashtags)].filter(Boolean) as string[],
    excludeId: program.id,
    limit: 3,
  });

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "홈", item: SITE_URL },
          { "@type": "ListItem", position: 2, name: "지원사업 공고", item: `${SITE_URL}/programs` },
          { "@type": "ListItem", position: 3, name: program.name, item: `${SITE_URL}/programs/${encodeURIComponent(program.id)}` },
        ],
      },
      {
        "@type": "GovernmentService",
        name: program.name,
        description: jsonLdDescription,
        url: `${SITE_URL}/programs/${encodeURIComponent(program.id)}`,
        provider: { "@type": "GovernmentOrganization", name: program.provider || "대한민국 정부" },
        areaServed: program.region,
        serviceType: program.category || "지원사업",
        // 원문 수정일·해설 생성일 중 더 최근 날짜를 구조화한다(2026-12-09) — 에이전트가 본문을 다시 읽지 않고
        // "언제까지 받나 · 언제 갱신됐나"를 꺼내 쓸 수 있게. 마감일 당일까지 접수로 본다.
        ...(checkedOn ? { dateModified: checkedOn } : {}),
        ...(endIso ? { validThrough: endIso } : {}),
        // 지원 한도·신청 마감을 구조화한다(2026-12-05) — 검색·AI 가 "얼마를·언제까지"를 바로 꺼내 쓸 수 있게.
        // 한도는 공고문에서 읽은 문구가 있을 때만 넣는다(추측값 금지, CLAUDE.md 4항).
        ...(limit
          ? {
              offers: {
                "@type": "Offer",
                category: "지원금",
                priceCurrency: "KRW",
                ...(endIso ? { availabilityEnds: endIso, validThrough: endIso } : {}),
                availabilityStarts: program.apply_start ? `${program.apply_start}T00:00:00+09:00` : undefined,
                url: program.url || `${SITE_URL}/programs/${encodeURIComponent(program.id)}`,
                priceSpecification: {
                  "@type": "MonetaryAmount",
                  currency: "KRW",
                  maxValue: limit.value,
                  description: limit.text,
                },
              },
            }
          : program.apply_end
            ? {
                offers: {
                  "@type": "Offer",
                  category: "지원금",
                  availabilityEnds: endIso ?? undefined,
                  validThrough: endIso ?? undefined,
                },
              }
            : {}),
      },
      // 화면에 실제로 보이는 문답만 구조화한다 — 보이지 않는 FAQPage 는 구글 가이드 위반이다
      ...(faqLd ? [faqLd] : []),
    ],
  };

  return (
    <div className="shell py-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <nav aria-label="위치" className="text-[12.5px] text-[var(--text-subtle)]">
        <Link href="/" className="hover:underline">홈</Link>
        <span aria-hidden="true"> › </span>
        <Link href="/programs" className="hover:underline">지원사업 공고</Link>
      </nav>

      {/* 마감된 공고 — 주소로 들어온 사람에게 이유와 대안을 바로 준다 (2026-12-03 통일) */}
      {closed ? (
        <section
          aria-labelledby="closed-notice"
          className="mt-3 rounded-[14px] border border-[var(--warn-border)] bg-[var(--warn-soft)] p-4"
        >
          <h2 id="closed-notice" className="text-[14.5px] font-extrabold text-[var(--text)]">
            마감된 공고입니다
          </h2>
          <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-muted)]">
            신청 기간({periodText(program, status)})이 끝나 목록·검색에서 내려갔습니다. 내용은 참고용으로 남겨 두었으니,
            지금 신청할 수 있는 비슷한 공고를 함께 확인해 보세요.
          </p>
          {related.length > 0 ? (
            <ul className="mt-2.5 space-y-1.5">
              {related.map((item) => (
                <li key={item.id} className="flex flex-wrap items-baseline gap-1.5 text-[13.5px] leading-snug">
                  <DeadlineBadge
                    applyStart={item.apply_start}
                    applyEnd={item.apply_end}
                    status={item.status}
                    today={today}
                    className="text-[11.5px]"
                  />
                  <Link href={`/programs/${encodeURIComponent(item.id)}`} className="font-semibold text-[var(--accent-dark)] underline underline-offset-2">
                    {item.name}
                  </Link>
                  <span className="text-[12px] text-[var(--text-subtle)]">{item.apply_end ? `${item.apply_end} 마감` : "상시"}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="mt-2 text-[12.5px]">
            <Link href="/open" className="font-semibold text-[var(--accent-dark)] underline underline-offset-2">
              지금 신청 가능한 공고 전체 보기 →
            </Link>
          </p>
        </section>
      ) : null}

      <header className="mt-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <DeadlineBadge
            applyStart={program.apply_start}
            applyEnd={program.apply_end}
            status={program.status}
            deadlineTime={deadlineTime}
            today={today}
          />
          <span className="badge badge-muted">{program.category || "분야"}</span>
          {program.subcategory ? <span className="badge badge-muted">{program.subcategory}</span> : null}
          {deadlineTime && status !== "closed" && status !== "soon" ? (
            <span className="badge badge-warn">{deadlineTime} 마감</span>
          ) : null}
          {staleFirstCome ? <span className="badge badge-warn">{STALE_FIRSTCOME_LABEL}</span> : null}
          {program.supersededBy ? <span className="badge badge-warn">수정 공고 있음</span> : null}
          {partialExtract ? <span className="badge badge-warn">일부 내용만 확인됨</span> : null}
          <span className="text-[12.5px] text-[var(--text-subtle)]">{program.region}</span>
        </div>
        <h1 className="mt-2 max-w-3xl text-[clamp(1.5rem,3.2vw,2rem)] font-extrabold leading-snug tracking-[-0.035em]">{program.name}</h1>
        <p className="mt-1.5 text-[13.5px] text-[var(--text-muted)]">
          {program.provider}
          {program.agency ? ` · ${program.agency}` : ""}
        </p>
      </header>

      {/* 수정·재공고가 따로 공개돼 있으면 — 옛 금액·기간을 인용하지 않게 최신 공고로 이어 준다 (2026-12-26, 128085↔128526) */}
      {program.supersededBy ? (
        <p
          role="status"
          className="mt-3 rounded-[12px] border border-[var(--warn-border)] bg-[var(--warn-soft)] px-3.5 py-2.5 text-[13px] leading-relaxed text-[var(--text-muted)]"
        >
          이 공고는 <strong className="font-bold text-[var(--text)]">수정 공고</strong>가 따로 올라와 있어요 — 바뀐 금액·기간은{" "}
          <Link
            href={`/programs/${encodeURIComponent(program.supersededBy.id)}`}
            className="font-semibold text-[var(--accent-dark)] underline underline-offset-2"
          >
            {program.supersededBy.name} →
          </Link>
          에서 확인하세요.
        </p>
      ) : null}

      {/* 배포 뒤에 마감된 공고 — 캐시된 배너가 없어도 브라우저에서 한 번 더 알린다 */}
      <ExpiredNotice applyStart={program.apply_start} applyEnd={program.apply_end} status={program.status} today={today} />

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
        <div className="min-w-0">
          {/*
            핵심 3줄 — 대상·금액·마감을 광고·서식 버튼보다 먼저 둔다(2026-12-02).
            외부 에이전트(ChatGPT·Claude)는 페이지 앞부분을 잘라 읽고 인용하므로, 첫 화면 맨 위에
            숫자와 기간이 글로 있어야 "누가·얼마를·언제까지"가 그대로 전달된다.
          */}
          <section aria-labelledby="key-facts" className="rounded-[14px] border border-[var(--border)] p-3.5">
            <h2 id="key-facts" className="text-[12px] font-bold text-[var(--text-subtle)]">핵심 요약</h2>
            <dl className="mt-2 grid gap-2 sm:grid-cols-3">
              <div className="stat-card">
                <dt className="text-[12px] font-bold text-[var(--text-subtle)]">지원 대상</dt>
                <dd className="line-clamp-3 text-[14px] font-extrabold leading-snug">
                  {keyTarget || "공고문 확인"}
                </dd>
              </div>
              {hasAmount ? (
                <div className="stat-card">
                  {/* 금액이 아닌 값(`점포 입점 자격 + 임차료 지원`)은 '지원 금액'이 아니라 '지원 내용'으로 부른다 (2026-12-11) */}
                  <dt className="text-[12px] font-bold text-[var(--text-subtle)]">
                    {(amountFact(filled(guide?.limit_text, program.limit_text))?.label ?? "지원 금액")}
                  </dt>
                  <dd className="text-[14px] font-extrabold leading-snug">{filled(guide?.limit_text, program.limit_text)}</dd>
                </div>
              ) : null}
              <div className="stat-card">
                <dt className="text-[12px] font-bold text-[var(--text-subtle)]">{periodLabel}</dt>
                <dd className="text-[14px] font-extrabold leading-snug">
                  <DeadlineFact
                    applyStart={program.apply_start}
                    applyEnd={program.apply_end}
                    status={program.status}
                    deadlineTime={deadlineTime}
                    applyNote={guide?.apply_note ?? null}
                    today={today}
                  />
                </dd>
              </div>
            </dl>
            {needsNotice ? (
              // 금액·기간을 공고문에서 못 뽑은 글 — '공고 확인'만 남기지 말고 무엇을 봐야 하는지 알려 준다
              <p className="mt-2.5 rounded-[10px] bg-[var(--surface-subtle)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                이 공고는 지원 금액과 신청 기간을 첨부 공고문에서 확인해야 합니다. 아래 공고문 원문·서식에서 직접 확인하세요.
              </p>
            ) : null}
            {partialExtract ? (
              // PDF 글자 추출이 크게 깨진 공고 — 자동 정리가 일부만 됐다고 알린다 (2026-12-20, 128438)
              <p className="mt-2.5 rounded-[10px] bg-[var(--surface-subtle)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                첨부 공고문 글자가 일부 깨져 자동 정리가 덜 된 공고예요(일부 내용만 확인됨). 금액·기간·자격은 아래 공고문 원문·첨부 파일에서 확인하세요.
              </p>
            ) : null}
            {extended ? (
              // 기간 연장 공고 — 시작일이 몇 달 전인 이유를 적어 둔다(128377). 숫자는 공고문 그대로다
              <p className="mt-2.5 rounded-[10px] bg-[var(--surface-subtle)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                기간을 연장한 공고예요. 위 시작일은 원 공고의 신청 시작일이니 마감일만 다시 확인하세요.
              </p>
            ) : null}
            {staleFirstCome ? (
              // 2026-12-21: 9~10월 선착순 공고 5건이 오늘 공개됐다 — 잔여 예산 확인 안내
              <p className="mt-2.5 rounded-[10px] bg-[var(--surface-subtle)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                공고일({program.apply_start})이 60일 이상 지난 선착순 공고예요. 예산이 이미 소진됐을 수 있으니 담당 기관에 남은 예산을 먼저 확인하세요.
              </p>
            ) : null}
            {guide?.apply_note && /회차/.test(guide.apply_note) ? (
              // 2026-12-21: 회차별로 나눠 받는 공고(128425) — 대표 기간 대신 전체 회차 일정을 보여 준다
              <p className="mt-2.5 rounded-[10px] bg-[var(--surface-subtle)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                회차별 신청기간: {guide.apply_note} — 위 기간은 가장 가까운 회차 기준이에요.
              </p>
            ) : null}
            {(() => {
              // 금리 칸 — 값이 금리가 아니면 `지원 비율`·`지원 조건`으로 라벨을 바꾼다 (2026-12-11)
              const rate = rateFact(guide?.rate_text);
              return rate ? (
                <p className="mt-2 text-[12.5px] text-[var(--text-muted)]">
                  {rate.label} {rate.value}
                </p>
              ) : null;
            })()}
          </section>

          {/* 융자 공고라면 첫 화면에서 월 상환액까지 — 계산기로 내려가지 않아도 감이 잡히게(2026-12-07) */}
          {preview && !closed ? <RepayPreviewCard preview={preview} /> : null}
          {/* 이차보전·이자 지원 공고 — 지원율을 대출금리로 바꿔 숫자를 만들지 않고 뜻만 알려 준다(2026-12-14) */}
          {!preview && subsidyText ? <SubsidyRateNote text={subsidyText} /> : null}

          {/*
            공식 원문·신청 링크는 첫 화면에서 내보내지 않는다 — 글을 다 읽고 신청하러 갈 때 맨 끝에서
            보낸다(2026-12-08). 예전에는 핵심 요약 바로 아래 '원문·신청 바로가기' 버튼이 있어서,
            해설·체크리스트·계산기를 보기 전에 기업마당으로 빠져나갔다.
          */}
          {/* 서식 — 이 공고로 실제로 해야 하는 일. 휴대폰 첫 화면 안에 들어오게 맨 위에 둔다 (2026-11-30)
              서식이 없고 공고문만 있는 공고는 '신청 서식'이라 하지 않는다 — 있는 파일을 사실대로 적는다(2026-12-13) */}
          {primaryFile ? (
            <div className="mt-3 rounded-[14px] border border-[var(--accent-border)] bg-[var(--accent-soft)] p-3.5">
              <p className="text-[13px] font-bold text-[var(--accent-dark)]">
                {applicationForms.length > 0 ? `신청 서식 ${applicationForms.length}개` : `첨부 공고문 ${noticeFiles.length}개`}
              </p>
              <p className="mt-0.5 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                {applicationForms.length > 0
                  ? "서식을 먼저 받아 두면 신청할 때 빠릅니다. 파일마다 안내를 먼저 보여 드려요."
                  : annexForms
                    ? "공고문 안에 별지 서식이 붙어 있어요. 공고문에서 서식과 제출 방법을 함께 확인하세요."
                    : "신청 서식 파일은 따로 첨부되어 있지 않아요. 공고문 본문에 별지 서식이 붙어 있을 수 있으니 원문에서 확인하세요."}
              </p>
              <a
                href={downloadPath(program.id, primaryFile.index)}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary mt-2.5 h-10 w-full text-[14px] sm:w-auto sm:px-5"
              >
                {applicationForms.length > 0 ? "공식 문서 다운받기 ↗" : "공고문 보기 ↗"}
              </a>
            </div>
          ) : null}

          {/* 마감일 저장 — 서버에 파일을 만들지 않고 브라우저에서만 .ics 를 만든다(정적 캐시 유지) */}
          {!closed ? (
            <div className="mt-3" id="deadline">
              <AddToCalendar
                title={program.name}
                date={program.apply_end}
                deadlineText={periodText(program, status)}
                url={`${SITE_URL}/programs/${encodeURIComponent(program.id)}`}
                siteName={SITE_NAME}
              />
            </div>
          ) : null}

          {/* 핵심 정보 — 기간·대상은 위 핵심 요약에 이미 있다(중복 카드 제거, 2026-12-02) */}

          {/* 첫 광고 — 핵심 정보를 읽은 뒤. 서식 버튼과는 넉넉히 떨어져 있다 */}
          <AdGate surface="in-article" slot="post-top" />

          {/* 이 공고를 읽은 사장님이 바로 금리·한도·상환액을 비교하게 — 분야별 비교·계산 동선.
              보조금·바우처·상담 공고에는 붙이지 않는다 — 갚을 돈이 없는데 상환·금리 비교를 권하면 대출로 읽힌다(2026-12-13) */}
          <div className="mt-6">
            {loanProgram ? (
              <CompareLinks category={program.category} />
            ) : (
              <section aria-label="이 공고에 맞는 다음 할 일" className="rounded-[14px] border border-[var(--border)] p-4">
                <h2 className="text-[15px] font-extrabold">갚지 않아도 되는 지원이에요</h2>
                <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                  대출·융자가 아니라 지원금·바우처·상담 사업입니다. 상환액·금리 비교 대신 준비 서류와 마감일을 먼저
                  챙기세요.
                </p>
                <ul className="mt-2 space-y-1 text-[13px]">
                  {hasDocuments ? (
                    <li>
                      <a href="#documents" className="font-semibold text-[var(--accent-dark)] underline underline-offset-2">
                        서류 체크리스트 보기 →
                      </a>
                    </li>
                  ) : null}
                  {!closed ? (
                    <li>
                      <a href="#deadline" className="font-semibold text-[var(--accent-dark)] underline underline-offset-2">
                        마감일 캘린더에 저장 →
                      </a>
                    </li>
                  ) : null}
                  {program.url ? (
                    <li>
                      <a href="#official" className="font-semibold text-[var(--accent-dark)] underline underline-offset-2">
                        공고 원문에서 서류·양식 확인 →
                      </a>
                    </li>
                  ) : null}
                </ul>
              </section>
            )}
          </div>

          {guide && hasKeyDetail ? (
            <section className="mt-6">
              <div className="section-head">
                <h2>{keyHeading}</h2>
                <span className="text-[12px] text-[var(--text-subtle)]">{keyNote}</span>
              </div>
              {/* 한도·금리 카드는 위 핵심 요약과 같은 값이라 뺐다 — 남는 것(대상 목록·정리 문장)만 보여 준다(2026-12-07) */}
              {extraTargets.length > 0 ? (
                <ul className="mt-2 space-y-1.5">
                  {extraTargets.slice(0, 4).map((target) => (
                    <li key={target} className="flex gap-1.5 text-[13.5px] leading-relaxed text-[var(--text-muted)]">
                      <span aria-hidden="true" className="text-[var(--text-subtle)]">·</span>
                      <span>{target}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {guide.guide_text ? (
                <p className="mt-3 rounded-[14px] border border-[var(--accent-border)] bg-[var(--accent-soft)] p-3.5 text-[13.5px] leading-relaxed text-[var(--text-muted)]">
                  {guide.guide_text}
                </p>
              ) : null}
            </section>
          ) : null}

          {hasDocuments ? (
            <section className="mt-6" id="documents">
              <h2 className="text-[16px] font-extrabold">서류 체크리스트</h2>
              <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
                {list(guide?.documents).map((document) => (
                  <li key={document} className="flex items-start gap-2 rounded-[12px] border border-[var(--border)] px-3 py-2 text-[13px] leading-snug">
                    <span aria-hidden="true" className="mt-[1px] text-[12px] text-[var(--accent-dark)]">□</span>
                    <span>{document}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-[12px] text-[var(--text-subtle)]">공고문에 적힌 제출서류만 옮겼습니다. 원문에서 형식·부수를 다시 확인하세요.</p>
            </section>
          ) : null}

          {list(guide?.pitfalls).length > 0 ? (
            <section className="mt-6">
              <h2 className="text-[16px] font-extrabold">놓치면 안 되는 조건</h2>
              <ol className="mt-2 space-y-2">
                {list(guide?.pitfalls).slice(0, 3).map((pitfall, index) => (
                  <li key={pitfall} className="flex gap-2.5 rounded-[14px] border border-[var(--border)] p-3">
                    <span className="mt-[1px] flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[11.5px] font-extrabold text-[var(--accent-dark)]">
                      {index + 1}
                    </span>
                    <span className="text-[13.5px] leading-relaxed text-[var(--text-muted)]">{pitfall}</span>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          {list(guide?.exclusions).length > 0 ? (
            <section className="mt-6">
              <h2 className="text-[16px] font-extrabold">지원 제외 대상</h2>
              <ul className="mt-2 space-y-1.5">
                {list(guide?.exclusions).slice(0, 6).map((exclusion) => (
                  <li key={exclusion} className="flex gap-1.5 text-[13.5px] leading-relaxed text-[var(--text-muted)]">
                    <span aria-hidden="true" className="text-[var(--text-subtle)]">–</span>
                    <span>{exclusion}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {/* 소상공인이 제외 대상인 공고(중진공 중소기업 정책자금 등) — 소진공 소상공인 정책자금으로 안내 (2026-12-25, 128512) */}
          {excludesSmallBusiness(guide) ? (
            <p className="mt-3 rounded-[12px] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 py-2.5 text-[13px] leading-relaxed text-[var(--text-muted)]">
              소상공인은 이 공고 대상에서 원칙적으로 빠져요
              {String(program.agency ?? "").includes("중소벤처기업진흥공단")
                ? " — 이 공고는 중소벤처기업진흥공단(중진공)의 중소기업 정책자금으로, 소상공인시장진흥공단(소진공) 소상공인 정책자금과는 운영 기관·대상이 달라요"
                : ""}
              . 소상공인시장진흥공단(소진공) 소상공인 정책자금은{" "}
              <Link href="/funds" className="font-semibold text-[var(--accent-dark)] hover:underline">소상공인 정책자금 금리 비교</Link>
              에서 확인하세요.
            </p>
          ) : null}

          {quotes.length >= 2 ? (
            <section className="mt-6">
              <details className="card border border-[var(--border)] p-4">
                <summary className="cursor-pointer text-[15px] font-extrabold">공고문 발췌 보기</summary>
                <div className="mt-2 space-y-1.5 text-[13px] leading-relaxed text-[var(--text-muted)]">
                  {quotes.map((quote) => (
                    <p key={quote.slice(0, 40)}>{quote}</p>
                  ))}
                </div>
                <p className="mt-2 text-[11.5px] text-[var(--text-subtle)]">
                  첨부 공고문에서 뽑은 일부입니다. 전문과 서식은 아래 첨부 파일에서 확인하세요.
                </p>
              </details>
            </section>
          ) : null}

          {longTarget ? (
            <section className="mt-6">
              <h2 className="text-[16px] font-extrabold">지원 대상</h2>
              <p className="mt-2 whitespace-pre-line text-[14px] leading-relaxed text-[var(--text-muted)]">{longTarget}</p>
            </section>
          ) : null}

          {/* 자주 묻는 질문 — 화면에 보이는 문답만 구조화 데이터(FAQPage)에도 넣는다(2026-12-14) */}
          {faqItems.length >= FAQ_MIN ? (
            <section className="mt-6" id="faq">
              <h2 className="text-[16px] font-extrabold">자주 묻는 질문</h2>
              <div className="mt-2 divide-y divide-[var(--border)] rounded-[14px] border border-[var(--border)]">
                {faqItems.map((item) => (
                  <details key={item.q} className="px-3.5 py-2.5">
                    <summary className="cursor-pointer text-[13.5px] font-bold leading-snug">
                      <span aria-hidden="true" className="mr-1.5 text-[var(--accent-dark)]">Q.</span>
                      {item.q}
                    </summary>
                    <p className="mt-1.5 whitespace-pre-line text-[13px] leading-relaxed text-[var(--text-muted)]">
                      <span aria-hidden="true" className="mr-1.5 font-bold text-[var(--text-subtle)]">A.</span>
                      {item.a}
                    </p>
                  </details>
                ))}
              </div>
              <p className="mt-1.5 text-[12px] text-[var(--text-subtle)]">
                공고와 첨부 공고문에 적힌 내용만 정리했습니다. 세부 자격·서류는 원문에서 다시 확인하세요.
              </p>
            </section>
          ) : null}

          {program.summary ? (
            <section className="mt-6">
              <h2 className="text-[16px] font-extrabold">사업 개요</h2>
              <div className="prose mt-2">
                {paragraphs(program.summary).map((paragraph) => (
                  <p key={paragraph.slice(0, 40)}>{paragraph}</p>
                ))}
              </div>
            </section>
          ) : null}

          {program.apply_method ? (
            <section className="mt-6">
              <h2 className="text-[16px] font-extrabold">신청 방법</h2>
              <p className="mt-2 whitespace-pre-line text-[14px] leading-relaxed text-[var(--text-muted)]">{program.apply_method}</p>
            </section>
          ) : null}

          {/* 서식 — 신청 방법 바로 뒤(휴대폰 본문 흐름). 넓은 화면은 오른쪽 카드에도 한 번 더 둔다 */}
          <div className="lg:hidden"><RelatedForms forms={forms} id={program.id} variant="inline" /></div>

          {/* 둘째 광고 — 본문 중간 */}
          <AdGate surface="in-article" slot="post-mid" />

          {/* 공고문 첨부 — 위 서식·공고문 목록에 이미 나온 파일은 다시 나열하지 않는다(모바일 중복, 2026-12-13) */}
          {otherAttachments.length > 0 ? (
            <section className="mt-6">
              <h2 className="text-[16px] font-extrabold">공고문 첨부</h2>
              <ul className="mt-2 space-y-1.5">
                {otherAttachments.map((file) => {
                  const index = formIndexOfUrl.get(file.url);
                  return (
                    <li key={file.name}>
                      {index !== undefined ? (
                        <Link
                          href={downloadPath(program.id, index)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-[var(--accent-dark)] underline underline-offset-2"
                        >
                          {file.name}
                          <span className="text-[11.5px] font-normal text-[var(--text-subtle)]">(다운로드 안내)</span>
                        </Link>
                      ) : (
                        <span className="text-[13.5px] leading-relaxed text-[var(--text-muted)]">{file.name}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
              <p className="mt-1.5 text-[12px] text-[var(--text-subtle)]">
                세부 자격·서류는 첨부 공고문에 있습니다. 링크를 누르면 파일 안내·준비 서류를 먼저 보여 드리고 공식 사이트로
                연결합니다.
              </p>
            </section>
          ) : null}

          {list(program.hashtags).length > 0 ? (
            <section className="mt-6">
              <h2 className="text-[15px] font-extrabold">키워드</h2>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {list(program.hashtags).slice(0, 20).map((tag) => (
                  <li key={tag}>
                    <Link href={`/programs?q=${encodeURIComponent(tag)}`} className="chip h-7 text-[12px]">
                      #{tag}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {/* 웹 후기 — 직접 신청해 본 사람들 이야기. 회원 후기 칸과 겹치지 않게 웹 후기 글은 빼고 보여 준다 */}
          <ProgramReviews reviews={reviews} name={program.name} />

          {/* 후기·사례 — 이 공고를 신청해 본 사장님의 경험. 로그인 회원이 쓰고, 누구나 읽는다 */}
          <div className="mt-8">
            <CommunityProgramReviews programId={program.id} programName={program.name} />
          </div>

          {/* 유사 공고 — 4개 사이트 공통 점수제(같은 지역·분야·낱말, 마감임박). 정적 HTML 에도 실린다 */}
          {related.length > 0 ? (
            <section className="mt-8">
              <RelatedPrograms
                programs={related}
                title={closed ? "지금 신청할 수 있는 비슷한 공고" : "이 공고와 함께 볼 만한 공고"}
                note="같은 지역·분야를 먼저, 마감이 가까운 순으로 골랐습니다. 조건·마감은 공고 상세에서 다시 확인하세요."
                moreHref={closed ? "/open" : `/programs?category=${encodeURIComponent(program.category)}`}
                moreLabel={closed ? "지금 신청 가능한 공고 전체 →" : `${program.category || "전체"} 공고 전체 →`}
              />
            </section>
          ) : null}

          {/* 글 끝 광고 — 추천 공고 다음, 푸터와는 떨어짐 */}
          <AdGate surface="in-article" slot="post-bottom" />

          {/* 신뢰 박스 — 출처·최종 확인일·민간 서비스 고지·오류 신고 (2026-12-04) */}
          <TrustBox
            source={program.source === "bizinfo" ? "기업마당(중소벤처기업부) 지원사업정보" : program.source}
            sourceUrl={program.url}
            checkedAt={checkedOn ?? FUNDS_CHECKED}
            note="공고 원문과 첨부 서식은 아래 '공고 원문에서 신청하기'에서 확인하세요. 마감·자격은 담당 기관 안내를 따릅니다."
          />

          {/*
            공고 원문·신청 — 글의 맨 끝. 핵심 요약부터 해설·서류 체크리스트·계산기·비슷한 공고까지
            다 본 뒤에 나가는 자리다(2026-12-08). 위쪽·오른쪽 칸에 있던 같은 링크는 여기로 모았다.
            링크는 없애지 않는다 — 실제 접수는 기업마당 원문에서 하기 때문이다.
          */}
          {program.url ? (
            <section
              id="official"
              aria-labelledby="official-title"
              className="mt-8 rounded-[14px] border border-[var(--accent-border)] bg-[var(--accent-soft)] p-4"
            >
              <h2 id="official-title" className="text-[16px] font-extrabold">공고 원문에서 신청하기</h2>
              <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-muted)]">
                {closed
                  ? "신청 기간이 끝난 공고입니다. 원문에서 다음 공고와 접수 일정을 확인할 수 있습니다."
                  : "접수·신청은 기업마당 공고 원문에서 합니다. 위 내용을 확인한 뒤 원문에 들어가 서류·양식을 내려받으세요."}
              </p>
              <a
                href={program.url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="btn btn-primary mt-3 h-11 w-full text-[14px] sm:w-auto sm:px-6"
              >
                기업마당에서 원문·신청하기 ↗
              </a>
              <p className="mt-2 text-[12px] leading-relaxed text-[var(--text-subtle)]">
                새 창으로 기업마당 공고 페이지가 열립니다. 자격·마감·서류는 담당 기관 안내를 따릅니다.
                {program.contact ? ` 문의 ${program.contact}` : ""}
              </p>
            </section>
          ) : null}
        </div>

        {/* 사이드 */}
        <aside className="space-y-3 lg:sticky lg:top-20">
          <div className="card border border-[var(--accent-border)] bg-[var(--accent-soft)] p-4">
            <p className="text-[13.5px] font-extrabold">이 공고, 내가 받을 수 있을까?</p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
              업종·매출·신용점수를 넣으면 정책자금 18개 상품 중 가능한 것과 제외 사유를 알려 드립니다.
            </p>
            <Link href="/me" className="btn btn-primary mt-3 h-9 w-full text-[13.5px]">3분 자가진단</Link>
          </div>

          {/* 원문 링크는 오른쪽 칸에서 뺐다 — 넓은 화면에서 첫 화면에 계속 보여 바로 이탈시켰다.
              링크는 글 맨 끝 '공고 원문에서 신청하기'에 있다(2026-12-08). 여기에는 문의처만 남긴다. */}
          {program.contact ? (
            <div className="card border border-[var(--border)] p-4">
              <p className="text-[13px] font-bold text-[var(--text-subtle)]">문의처</p>
              <p className="mt-0.5 text-[13px] leading-relaxed text-[var(--text-muted)]">{program.contact}</p>
            </div>
          ) : null}

          {/* 서식 — 넓은 화면은 오른쪽 카드에 (본문 인라인은 lg 에서 숨긴다).
              휴대폰에서는 인라인 목록만 보이게 오른쪽 카드도 lg 에서만 그린다 — 같은 파일이 두 번 나오지 않게(2026-12-13) */}
          {forms.length > 0 ? (
            <div className="hidden lg:block">
              <RelatedForms forms={forms} id={program.id} variant="side" />
            </div>
          ) : null}

          <div className="card border border-[var(--border)] p-4">
            <p className="text-[13px] font-bold text-[var(--text-subtle)]">확인 정보</p>
            <ul className="mt-1 space-y-1 text-[12.5px] text-[var(--text-muted)]">
              <li>· 출처: {program.source === "bizinfo" ? "기업마당(중소벤처기업부)" : program.source}</li>
              <li>· 공고번호: {program.source_id}</li>
              {program.updated_at ? <li>· 원문 수정: {kstDate(program.updated_at) ?? program.updated_at}</li> : null}
              <li>· 정리 기준일: {checkedOn ?? FUNDS_CHECKED}</li>
            </ul>
            <p className="mt-2 text-[11.5px] leading-relaxed text-[var(--text-subtle)]">
              본 페이지는 공고를 요약한 것이며 공식 공고문이 아닙니다. 접수·자격 판단은 원문과 담당 기관 안내를 따르세요.
            </p>
          </div>

          <div className="card border border-[var(--border)] p-4">
            <p className="text-[13px] font-bold text-[var(--text-subtle)]">자금을 빌린다면</p>
            <ul className="mt-1.5 space-y-1.5 text-[13px]">
              <li><Link href="/funds" className="font-semibold text-[var(--accent-dark)] hover:underline">18개 상품 금리 비교</Link></li>
              <li><Link href="/compare" className="font-semibold text-[var(--accent-dark)] hover:underline">상황별 비교 가이드</Link></li>
              <li><Link href={repayCalcHref} className="font-semibold text-[var(--accent-dark)] hover:underline">월 상환액 계산</Link></li>
              <li><Link href={refinanceCalcHref} className="font-semibold text-[var(--accent-dark)] hover:underline">대환 절감 계산</Link></li>
            </ul>
          </div>

          {/* 문맥 링크 — 청년·창업 공고를 보는 사장님에게 복지모아의 청년·창업 지원금 */}
          {/창업|청년|주거/.test(`${program.name} ${program.category ?? ""} ${program.subcategory ?? ""} ${(program.hashtags ?? []).join(" ")}`) ? (
            <CrossSiteHint
              site="복지모아"
              href="https://gov.mmiinngg.com/category/startup"
              title="청년·창업이면 개인에게 주는 지원금도 챙기세요"
              desc="소상공인 자금과 별개로, 청년·창업·주거 지원금은 복지모아에서 조건별로 모아 봅니다."
              cta="복지모아에서 청년·창업 지원금 보기"
            />
          ) : null}
        </aside>
      </div>
    </div>
  );
}
