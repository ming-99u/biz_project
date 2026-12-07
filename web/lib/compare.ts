/**
 * 비교·가이드 페이지(`/compare`)의 글 — 마감이 지나도 1년 내내 검색·AI 인용이 쌓이는 자산.
 *
 * 개별 공고는 마감되면 유입이 끊기지만, "정책 대환 vs 은행 대환", "경영안정자금 vs 긴급경영안정자금"
 * 같은 비교 글은 계속 검색된다. 숫자는 모두 `biz_calc_rules`(web/data/calc-rules.json)에서 와서
 * 분기 금리표가 바뀌면 글 속 숫자도 함께 바뀐다 — 글에 숫자를 손으로 박지 않는다.
 *
 * 문체: 사장님이 읽는 한국어. 짧게, 숫자를 먼저. 승인·수익 보장 표현 금지(CLAUDE.md 규칙 5).
 */
import { simulateRefinance } from "./loan";
import type { CalcRules } from "./calc-rules";

export interface CompareRow {
  label: string;
  left: string;
  right: string;
}

export interface CompareTable {
  head: string[];
  rows: string[][];
  note?: string;
}

export interface CompareSection {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
  table?: CompareTable;
}

export interface CompareGuide {
  slug: string;
  title: string;
  eyebrow: string;
  description: string;
  left: string;
  right: string;
  /** 카드·목록에 쓰는 한 줄 */
  summary: string;
  rows: CompareRow[];
  sections: CompareSection[];
  faq: { q: string; a: string }[];
  links: { href: string; label: string }[];
  checkedAt: string;
  keywords: string[];
}

export interface CompareContext {
  quarterLabel: string;
  baseRate: number;
  refinanceRate: number;
  refinanceYear: number;
  generalRate: number;
  generalLimitManwon: number;
  innovationRate: number;
  creditWeakRate: number;
  /** 직접대출 대표 상품(혁신성장촉진자금) 금리 — 직접/대리 비교글(2026-12-07) */
  directRate: number;
  /** 대리대출 대표 상품(일반경영안정자금) 금리 — 직접/대리 비교글(2026-12-07) */
  agencyRate: number;
  companyLimitWorking: string;
  graceYears: number;
  termYears: number;
  splitPercent: number;
  splitIntervalMonths: number;
  checkedAt: string;
}

/** 화면·파이프라인이 읽는 기준값(CalcRules) → 글에 필요한 숫자만 */
export function compareContext(rules: CalcRules): CompareContext {
  const byId = new Map(rules.funds.products.map((item) => [item.id, item]));
  return {
    quarterLabel: rules.funds.quarterLabel,
    baseRate: rules.funds.baseRate,
    refinanceRate: byId.get("refinance")?.rate ?? rules.refinance.rate,
    refinanceYear: rules.refinance.year,
    generalRate: byId.get("general-stability")?.rate ?? 4.72,
    generalLimitManwon: rules.repay.generalLimitManwon,
    innovationRate: byId.get("innovation-growth")?.rate ?? 4.52,
    creditWeakRate: byId.get("credit-weak")?.rate ?? 5.72,
    // 직접대출·대리대출 대표 상품 — 18개 상품의 방식을 대표하는 두 줄(2026-12-07)
    directRate: byId.get("innovation-growth")?.rate ?? 4.52,
    agencyRate: byId.get("general-stability")?.rate ?? 4.72,
    companyLimitWorking: rules.funds.companyLimit.working,
    graceYears: rules.repay.standard.graceYears,
    termYears: rules.repay.standard.termYears,
    splitPercent: Math.round(rules.repay.standard.splitRatio * 100),
    splitIntervalMonths: rules.repay.standard.splitIntervalMonths,
    checkedAt: rules.funds.checkedAt,
  };
}

const won = (value: number): string => `${Math.round(value).toLocaleString("en-US")}원`;

/** 대환 손익분기 예시 — 잔액 3천·5천·1억, 기존 9.5%, 5년 원리금균등, 수수료 0.7% */
function refinanceTable(ctx: CompareContext): CompareTable {
  const balances = [30_000_000, 50_000_000, 100_000_000];
  const rows = balances.map((balance) => {
    const result = simulateRefinance({
      balance,
      oldRate: 9.5,
      remainYears: 5,
      newRate: ctx.refinanceRate,
      prepayFeeRate: 0.7,
    });
    return [
      won(balance),
      won(result.old.monthly),
      won(result.next.monthly),
      won(result.monthlySaving),
      won(result.feeAmount),
      result.breakEvenMonths === null ? "회수 어려움" : `${result.breakEvenMonths}개월`,
    ];
  });
  return {
    head: ["잔액", "지금 월 납부", `대환 후(${ctx.refinanceRate}%)`, "월 절감", "수수료 0.7%", "회수 기간"],
    rows,
    note: "5년 원리금균등, 기존 금리 연 9.5%, 중도상환수수료 0.7%로 계산했습니다. 실제 수수료율·상환 방식은 은행마다 다릅니다.",
  };
}

/** 네 편의 글 — 숫자만 넘겨받아 만든다(테스트에서 같은 함수로 검증). */
export function compareGuides(ctx: CompareContext): CompareGuide[] {
  return [refinanceGuide(ctx), stabilityGuide(ctx), growthGuide(ctx), channelGuide(ctx)];
}

function refinanceGuide(ctx: CompareContext): CompareGuide {
  return {
    slug: "policy-vs-bank-refinance",
    eyebrow: "대환 비교",
    title: `정책 대환 ${ctx.refinanceRate}% vs 시중은행 대환 — 손익분기 계산`,
    description: `고금리 대출을 정책 대환대출(연 ${ctx.refinanceRate}% 고정)로 바꿀 때와 시중은행 대환상품으로 바꿀 때를 비교합니다. 중도상환수수료를 언제 회수하는지(손익분기)를 잔액별 예시로 보여 드립니다.`,
    left: "정책 대환대출",
    right: "시중은행 대환",
    summary: `정책 대환은 연 ${ctx.refinanceRate}% 고정이지만 대상·한도가 좁고, 은행 대환은 금리가 높은 대신 문턱이 낮습니다. 수수료 회수 기간으로 판단하세요.`,
    rows: [
      { label: "금리", left: `연 ${ctx.refinanceRate}% 고정(${ctx.refinanceYear}년 기준)`, right: "신용도·은행별로 다름(대체로 연 6~12% 변동)" },
      { label: "대상", left: "중·저신용 소상공인의 은행권·비은행권 고금리 대출, 만기연장이 어려운 대출", right: "은행 자체 신용평가 통과 필요(연체·한도 영향)" },
      { label: "한도", left: "공고에서 확인(분기별 접수)", right: "기존 대출 잔액·신용도에 따라" },
      { label: "중도상환수수료", left: "없는 것으로 안내(0으로 입력)", right: "은행·상품마다 다름(남은 기간에 따라 줄어듦)" },
      { label: "신청 창구", left: "소상공인정책자금 온라인 접수(ols.semas.or.kr)", right: "거래 은행 창구·앱" },
      { label: "주의", left: "승인 전에 기존 대출을 먼저 갚으면 안 됩니다", right: "기존 대출 상환 후 새 대출 실행 순서" },
    ],
    sections: [
      {
        heading: "손익분기는 '수수료 ÷ 월 절감액'입니다",
        paragraphs: [
          "대환은 새 대출로 기존 대출을 먼저 갚는 구조예요. 그래서 중도상환수수료가 붙는 상품이라면, 갈아탄 뒤 매달 아끼는 돈이 그 수수료를 다 메우는 데 몇 개월이 걸리는지를 먼저 봐야 합니다.",
          "계산은 간단합니다. 중도상환수수료를 월 절감액으로 나누면 회수 기간이 나옵니다. 남은 기간이 그보다 짧으면 갈아타도 이득이 없어요.",
        ],
      },
      {
        heading: "잔액별 예시 — 5년 남았고 기존 금리가 9.5%라면",
        table: refinanceTable(ctx),
        paragraphs: [
          "잔액이 클수록 월 절감액도 커져서 수수료를 빨리 회수합니다. 잔액 3,000만원처럼 작으면 회수에 1년 가까이 걸릴 수 있어요. 남은 기간이 2년도 안 남았다면 수수료를 메우기 전에 대출이 끝납니다.",
        ],
      },
      {
        heading: "정책 대환이 유리한 경우",
        bullets: [
          "지금 대출 금리가 7%를 넘고, 만기가 2년 이상 남아 있다.",
          "만기연장 심사에서 거절됐거나 한도가 줄었다.",
          "신용점수가 중·저신용 구간(NCB 839점 이하)이라 은행 대환 상품을 쓰기 어렵다.",
          "여러 고금리 대출을 하나로 합쳐 매달 갚는 돈을 줄이고 싶다.",
        ],
      },
      {
        heading: "은행 대환이 나은 경우",
        bullets: [
          "신용점수가 높아 은행 우대금리(연 4~5%대)를 받을 수 있다.",
          "정책 대환은 분기별 접수라 지금 공고가 없고, 만기가 다음 달이다.",
          "기존 대출이 정책 대환 대상(은행권·비은행권 고금리)에 해당하지 않는다.",
        ],
      },
      {
        heading: "신청 순서 — 이 순서를 틀리면 대환이 안 됩니다",
        bullets: [
          "1. 거래 은행에 기존 대출의 중도상환수수료율과 대환 가능 여부를 확인한다.",
          "2. 소상공인정책자금 사이트에서 대환대출 공고와 접수 기간을 확인한다.",
          "3. 승인을 받은 뒤에 새 대출로 기존 대출을 상환한다. 승인 전 상환은 금물이에요.",
          "4. 새 대출의 상환일·자동이체를 등록하고, 기존 대출 해지 확인서를 받아 둔다.",
        ],
      },
    ],
    faq: [
      {
        q: "정책 대환대출 금리는 왜 고정인가요?",
        a: `중·저신용 소상공인의 이자 부담을 줄이려고 연 ${ctx.refinanceRate}% 고정으로 운영합니다(${ctx.refinanceYear}년 기준). 시중 금리가 오르내려도 대환 후 금리는 바뀌지 않습니다.`,
      },
      {
        q: "대환하면 신용점수가 떨어지나요?",
        a: "대환 자체보다 새 대출 심사·기존 대출 해지 기록이 함께 반영됩니다. 단정할 수 없으니, 신용점수에 민감하면 실행 전에 은행·보증기관에 확인하세요.",
      },
      {
        q: "중도상환수수료가 0이면 무조건 이득인가요?",
        a: "수수료가 없어도 대환 금리가 기존 금리보다 높으면 손해입니다. 계산기에 기존 금리와 대환 금리를 넣어 총 이자를 비교해 보세요.",
      },
      {
        q: "정책 대환은 아무 때나 신청할 수 있나요?",
        a: "분기별로 접수하고 예산이 소진되면 마감됩니다. 접수 기간은 지원사업 공고에서 확인하세요.",
      },
    ],
    links: [
      { href: `/calculator/refinance?balance=50000000&oldRate=9.5&years=5`, label: "내 잔액·금리로 절감액 계산" },
      { href: "/funds", label: "정책자금 18개 상품 금리 비교" },
      { href: "/programs?category=금융", label: "지금 접수 중인 금융 공고" },
    ],
    checkedAt: ctx.checkedAt,
    keywords: ["정책 대환", "대환대출", "손익분기", "중도상환수수료", "고금리 대출"],
  };
}

function stabilityGuide(ctx: CompareContext): CompareGuide {
  return {
    slug: "stability-vs-emergency-fund",
    eyebrow: "자금 비교",
    title: `일반경영안정자금 vs 긴급경영안정자금 — 이름은 비슷, 조건은 다릅니다`,
    description: `일반경영안정자금(연 ${ctx.generalRate}%, 연 ${Math.round(ctx.generalLimitManwon).toLocaleString("ko-KR")}만원)과 긴급경영안정자금(재해·일시적 경영애로 등)의 대상·금리·준비물을 비교합니다.`,
    left: "일반경영안정자금",
    right: "긴급경영안정자금",
    summary: `문턱이 낮은 쪽은 일반경영안정자금, 금리가 낮은 쪽은 사유가 확인되는 긴급경영안정자금입니다. 둘 다 되면 금리가 낮은 쪽을 먼저 봅니다.`,
    rows: [
      { label: "대상", left: "업력과 관계없이 「소상공인기본법」상 소상공인", right: "재해 피해, 일시적 경영애로, 홈플러스 피해 등 사유가 확인되는 소상공인" },
      { label: "금리", left: `연 ${ctx.generalRate}% 변동(기준금리+가산)`, right: "사유별로 다름 — 재해 연 2.0%, 일시적 경영애로 연 4.12%, 홈플러스 피해 연 2.5% 고정" },
      { label: "한도", left: `연 ${Math.round(ctx.generalLimitManwon).toLocaleString("ko-KR")}만원`, right: "공고 확인(사유별로 다름, 홈플러스 피해 최대 1억원)" },
      { label: "기간·상환", left: `${ctx.termYears}년 이내(거치 ${ctx.graceYears}년 포함), 원금 ${ctx.splitPercent}%는 ${ctx.splitIntervalMonths}개월마다 분할`, right: "공고 확인" },
      { label: "필요 서류", left: "사업자등록증, 매출 증빙, 납세 증명 등 기본 서류", right: "기본 서류 + 피해 확인증·교육 수료증 등 사유 증빙" },
      { label: "신청 시기", left: "분기별 접수, 예산 소진 시 마감", right: "사유 발생·공고에 따라 수시" },
    ],
    sections: [
      {
        heading: "먼저 확인할 것 — 내가 '긴급' 사유에 해당하나",
        paragraphs: [
          "긴급경영안정자금은 이름처럼 급할 때 쓰는 자금이지만, 아무나 신청할 수 있는 게 아니에요. 재해 확인증, 매출 급감 같은 사유 증빙이 있어야 합니다. 사유가 없으면 일반경영안정자금으로 가야 해요.",
          "사유가 확인되면 금리 차이가 큽니다. 일반경영안정자금이 연 " + ctx.generalRate + "%일 때 재해 피해는 연 2.0%, 홈플러스 피해는 연 2.5% 고정입니다. 같은 금액이라면 이자 부담이 절반 가까이 줄어요.",
        ],
        bullets: [
          "재해 피해 — 지자체의 '재해 중소기업(소상공인) 확인증'",
          "일시적 경영애로 — 매출 감소·영업 제한 등을 증빙할 자료",
          "홈플러스 피해 — 2025.3.4.~2026.7.3. 홈플러스 입점·거래 사실 확인",
        ],
      },
      {
        heading: "일반경영안정자금이 맞는 경우",
        bullets: [
          "특별한 피해 사유는 없지만 운전자금이 필요하다.",
          "처음 정책자금을 신청해 문턱이 낮은 상품부터 시작하고 싶다.",
          "필요한 금액이 연 7,000만원 이내다.",
        ],
        paragraphs: [
          `일반경영안정자금은 업력과 관계없이 소상공인이면 신청할 수 있는 대신, 분기마다 접수하고 예산이 소진되면 마감됩니다. 접수 시작일에 맞춰 서류를 미리 준비해 두는 편이 안전해요.`,
        ],
      },
      {
        heading: "둘 다 되면 어느 쪽을 먼저?",
        paragraphs: [
          "금리가 낮은 긴급경영안정자금을 먼저 확인하세요. 다만 긴급자금은 한도가 공고마다 달라서, 필요한 금액이 한도를 넘으면 일반경영안정자금을 함께 검토해야 합니다.",
          "중복 지원이 제한되는 경우가 있으니, 두 상품을 동시에 신청하기 전에 담당 기관에 확인하는 게 좋아요.",
        ],
      },
      {
        heading: "준비물에서 갈리는 부분",
        bullets: [
          "일반경영안정자금 — 사업자등록증, 부가세 과세표준증명, 납세증명서, 매출 증빙",
          "긴급경영안정자금 — 위 기본 서류에 피해 확인증(또는 교육 수료증·거래 확인 자료)이 더해진다",
          "공통 — 신청서에 적는 매출·근로자 수가 증빙과 같아야 한다(다르면 보완 요청)",
        ],
      },
    ],
    faq: [
      {
        q: "일반경영안정자금과 긴급경영안정자금을 같이 받을 수 있나요?",
        a: "상품·공고마다 중복 제한이 있습니다. 같은 기간에 두 건을 신청하려면 소진공 지역센터나 보증기관에 먼저 확인하세요.",
      },
      {
        q: "긴급경영안정자금은 정말 급할 때만 되나요?",
        a: "사유 증빙이 핵심입니다. 재해 확인증이나 매출 감소 자료가 없으면 일반경영안정자금으로 안내받는 경우가 많아요.",
      },
      {
        q: "일반경영안정자금 한도는 얼마인가요?",
        a: `연 ${Math.round(ctx.generalLimitManwon).toLocaleString("ko-KR")}만원입니다. 기업당 전체 한도(${ctx.companyLimitWorking} 이내)와 별도로 적용됩니다.`,
      },
    ],
    links: [
      { href: "/calculator/repay?principal=30000000&rate=" + ctx.generalRate, label: "일반경영안정자금 상환액 계산" },
      { href: "/me", label: "내가 받을 수 있는 자금 진단" },
      { href: "/programs?category=금융", label: "금융 분야 공고 보기" },
    ],
    checkedAt: ctx.checkedAt,
    keywords: ["일반경영안정자금", "긴급경영안정자금", "소상공인 정책자금", "재해 확인증", "홈플러스 피해"],
  };
}

function growthGuide(ctx: CompareContext): CompareGuide {
  return {
    slug: "startup-vs-growth-fund",
    eyebrow: "자금 비교",
    title: `창업 초기 vs 성장 단계 — 일반경영안정자금과 혁신성장촉진자금`,
    description: `업력이 짧아도 받을 수 있는 일반경영안정자금(연 ${ctx.generalRate}%)과 성장 요건이 필요한 혁신성장촉진자금(연 ${ctx.innovationRate}%)을 대상·한도·심사 기준으로 비교합니다.`,
    left: "일반경영안정자금",
    right: "혁신성장촉진자금",
    summary: `문턱은 일반경영안정자금이 낮고, 금리는 혁신성장촉진자금이 조금 낮습니다. 성장 요건(수출·매출 신장·스마트공장 등)이 있으면 후자를 먼저 보세요.`,
    rows: [
      { label: "대상", left: "업력과 관계없이 「소상공인기본법」상 소상공인", right: "혁신형(수출, 2년 연속 매출 10% 이상 신장, 스마트공장 도입, 강한 소상공인·로컬크리에이터 등) 또는 일반형(스마트기술, 백년가게, 신사업창업사관학교 수료생 등)" },
      { label: "금리", left: `연 ${ctx.generalRate}% 변동`, right: `연 ${ctx.innovationRate}% 변동` },
      { label: "한도", left: `연 ${Math.round(ctx.generalLimitManwon).toLocaleString("ko-KR")}만원`, right: "공고 확인(성장 단계별로 다름)" },
      { label: "기간·상환", left: `${ctx.termYears}년 이내(거치 ${ctx.graceYears}년 포함)`, right: "공고 확인" },
      { label: "심사에서 보는 것", left: "소상공인 여부, 매출·업력, 융자 제한 업종", right: "성장 요건 증빙(수출 실적, 매출 신장률, 스마트공장 구축 등)" },
      { label: "신청 시기", left: "분기별 접수", right: "연 1~2회 공고(요건별로 다름)" },
    ],
    sections: [
      {
        heading: "금리 차이는 크지 않습니다 — 준비물 차이가 큽니다",
        paragraphs: [
          `일반경영안정자금 연 ${ctx.generalRate}%, 혁신성장촉진자금 연 ${ctx.innovationRate}%로 금리 차이는 ${(ctx.generalRate - ctx.innovationRate).toFixed(2)}%p입니다. 5,000만원을 1년 빌린다면 이자 차이는 10만원 안팎이에요.`,
          "대신 혁신성장촉진자금은 성장 요건을 증빙해야 합니다. 수출 실적, 2년 연속 매출 10% 신장, 스마트공장 도입, 강한 소상공인 선정 같은 자료가 없으면 신청 자체가 어려워요. 준비물이 없다면 일반경영안정자금이 현실적입니다.",
        ],
      },
      {
        heading: "혁신성장촉진자금을 노려볼 만한 경우",
        bullets: [
          "수출 실적이 있거나 수출 계약을 앞두고 있다.",
          "최근 2년 매출이 10% 이상씩 늘었다(증빙 가능).",
          "스마트공장·자동화 설비를 도입했거나 도입 예정이다.",
          "강한 소상공인·로컬크리에이터·신사업창업사관학교 등 선정 이력이 있다.",
        ],
      },
      {
        heading: "창업 초기라면 순서를 이렇게",
        bullets: [
          "1. 사업자등록과 매출 증빙을 먼저 갖춘다(초기에는 부가세 신고 자료가 기준이 된다).",
          "2. 융자 제한 업종인지 확인한다 — 부동산업·금융업·유흥업 등은 제외된다.",
          "3. 일반경영안정자금 접수 기간에 맞춰 신청하고, 한도가 부족하면 다른 자금을 더한다.",
          "4. 성장 요건이 생기면 다음 공고에서 혁신성장촉진자금으로 갈아탄다.",
        ],
        paragraphs: [
          "정책자금은 한 번 받으면 끝이 아니라, 성장 단계에 따라 상품을 바꿔 가는 구조예요. 처음에는 문턱이 낮은 자금으로 시작하고, 요건이 갖춰지면 금리·한도가 나은 상품으로 옮기는 편이 낫습니다.",
        ],
      },
      {
        heading: "둘 다 신청할 수 있나요?",
        paragraphs: [
          "같은 기간에 여러 상품을 신청하는 것은 가능하지만, 기업당 전체 한도(운전자금 " + ctx.companyLimitWorking + " 이내)와 중복 지원 제한이 적용됩니다. 승인 전에 담당 기관에 총 한도를 확인하세요.",
        ],
      },
    ],
    faq: [
      {
        q: "업력 1년 미만도 일반경영안정자금을 받을 수 있나요?",
        a: "업력 제한은 없지만, 매출·사업 실적을 확인하는 심사가 있습니다. 사업자등록증과 매출 증빙을 준비하세요.",
      },
      {
        q: "혁신성장촉진자금은 금리가 얼마인가요?",
        a: `연 ${ctx.innovationRate}% 변동금리입니다(${ctx.quarterLabel}). 기준금리와 가산금리로 구성되고, 우대금리를 받으면 더 낮아질 수 있습니다.`,
      },
      {
        q: "매출이 줄었는데 혁신성장촉진자금을 신청할 수 있나요?",
        a: "매출 신장 요건을 못 채우면 다른 요건(수출, 스마트공장, 선정 이력 등)으로 신청해야 합니다. 해당 요건이 없으면 일반경영안정자금이 맞습니다.",
      },
      {
        q: "두 자금의 한도를 합쳐서 받을 수 있나요?",
        a: `기업당 전체 한도(운전자금 ${ctx.companyLimitWorking} 이내)가 따로 있습니다. 상품별 한도와 별개로 이 한도를 넘을 수 없습니다.`,
      },
    ],
    links: [
      { href: "/me", label: "내 조건으로 받을 수 있는 자금 진단" },
      { href: "/funds", label: "18개 상품 금리·한도 비교" },
      { href: `/calculator/repay?principal=50000000&rate=${ctx.innovationRate}`, label: "혁신성장촉진자금 상환액 계산" },
    ],
    checkedAt: ctx.checkedAt,
    keywords: ["혁신성장촉진자금", "일반경영안정자금", "창업 정책자금", "소상공인 성장", "스마트공장"],
  };
}

/**
 * 직접대출 vs 대리대출 (2026-12-07 추가)
 *
 * 정책자금 18개 상품은 **돈이 나오는 곳**이 둘로 갈린다. 직접대출은 소진공이 직접 심사해 실행하고,
 * 대리대출은 소진공이 추천하면 은행이 자체 심사로 실행한다. 금리 차이는 0.2%p 안팎이지만,
 * 문턱·서류·한도에서 갈리므로 "어느 쪽이 내 상황에 맞나"가 더 중요하다.
 */
function channelGuide(ctx: CompareContext): CompareGuide {
  const diff = Math.abs(ctx.agencyRate - ctx.directRate).toFixed(2);
  return {
    slug: "direct-vs-agency-loan",
    eyebrow: "대출 방식 비교",
    title: `직접대출 ${ctx.directRate}% vs 대리대출 ${ctx.agencyRate}% — 심사하는 곳도, 돈이 나오는 곳도 다릅니다`,
    description: `소상공인 정책자금은 소진공이 직접 실행하는 직접대출(대표 혁신성장촉진자금 연 ${ctx.directRate}%)과 소진공 추천 뒤 은행이 실행하는 대리대출(대표 일반경영안정자금 연 ${ctx.agencyRate}%)로 나뉩니다. 대상·한도·준비물·신청 순서를 비교합니다.`,
    left: "직접대출",
    right: "대리대출",
    summary: `금리는 직접대출이 ${diff}%p 낮지만 요건 증빙이 필요합니다. 문턱이 낮고 한도가 작은 쪽은 대리대출(일반경영안정자금)이에요.`,
    rows: [
      {
        label: "대표 상품",
        left: "혁신성장촉진자금·신용취약소상공인자금 등",
        right: "일반경영안정자금·소공인특화자금·긴급경영안정자금 등",
      },
      {
        label: "대상",
        left: "수출·매출 신장·스마트공장 도입 같은 성장 요건을 증빙할 수 있는 소상공인",
        right: "업력과 관계없이 「소상공인기본법」상 소상공인(상품별 요건은 따로)",
      },
      {
        label: "금리",
        left: `연 ${ctx.directRate}% 변동(대표 상품 기준)`,
        right: `연 ${ctx.agencyRate}% 변동(일반경영안정자금 기준)`,
      },
      {
        label: "한도",
        left: "혁신형 운전 2억·시설 10억 / 일반형 운전 1억·시설 5억",
        right: `연 ${Math.round(ctx.generalLimitManwon).toLocaleString("ko-KR")}만원(일반경영안정자금)`,
      },
      {
        label: "돈이 나오는 곳",
        left: "소상공인시장진흥공단이 직접 심사해 실행",
        right: "소진공이 추천하면 은행이 자체 신용심사로 실행(보증서가 필요한 경우가 많다)",
      },
      {
        label: "기간·상환",
        left: `${ctx.termYears}년 이내(거치 ${ctx.graceYears}년 포함), 원금 ${ctx.splitPercent}%는 ${ctx.splitIntervalMonths}개월마다 분할`,
        right: "공고·은행 약정에 따라 다름(대체로 같은 표준 구조)",
      },
      {
        label: "준비물",
        left: "사업자등록증, 매출·성장 요건 증빙(수출실적·스마트공장 구축 등)",
        right: "사업자등록증, 매출 증빙, 납세증명서, 보증기관 서류",
      },
      {
        label: "신청 창구",
        left: "소상공인정책자금 온라인 접수(ols.semas.or.kr)",
        right: "소진공 접수·추천 뒤 거래 은행 창구·앱",
      },
      {
        label: "주의",
        left: "요건 증빙이 없으면 신청 자체가 어렵다",
        right: "추천을 받아도 은행 심사에서 한도가 줄거나 거절될 수 있다",
      },
    ],
    sections: [
      {
        heading: "금리 차이는 작고, 문턱 차이는 큽니다",
        paragraphs: [
          `직접대출 대표 상품이 연 ${ctx.directRate}%, 대리대출 대표 상품이 연 ${ctx.agencyRate}%로 ${diff}%p 차이입니다. 5,000만원을 1년 빌린다면 이자 차이는 10만원 안팎이에요.`,
          "대신 직접대출은 성장 요건을 증빙해야 합니다. 수출 실적, 2년 연속 매출 신장, 스마트공장 도입 같은 자료가 없으면 신청 자체가 어려워요. 준비물이 없다면 대리대출(일반경영안정자금)이 현실적입니다.",
        ],
      },
      {
        heading: "돈이 나오는 곳이 다릅니다",
        paragraphs: [
          "직접대출은 소진공이 심사하고 소진공 자금으로 실행합니다. 대리대출은 소진공이 '이 사람은 대상'이라고 추천하면, 은행이 자체 신용심사를 거쳐 대출을 실행해요. 그래서 같은 추천을 받아도 은행·신용도에 따라 한도가 달라집니다.",
          "보증기관(지역신용보증재단 등) 보증서가 필요한 상품이 많아, 보증 심사까지 함께 걸립니다. 신청 전에 거래 은행과 보증기관에 한 번에 물어보면 서류를 두 번 준비하지 않습니다.",
        ],
      },
      {
        heading: "어느 쪽부터 볼까",
        bullets: [
          "성장 요건(수출·매출 신장·스마트공장) 증빙이 있다 — 직접대출 상품을 먼저 확인한다.",
          "처음 신청하고 특별한 요건이 없다 — 대리대출(일반경영안정자금)로 시작한다.",
          "필요한 금액이 7,000만원을 넘는다 — 대리대출 한도로는 모자라므로 직접대출·시설자금을 함께 본다.",
          "은행 거래·신용도가 약하다 — 추천 뒤에도 은행 심사에서 막힐 수 있으니 보증기관 상담을 먼저 한다.",
        ],
      },
      {
        heading: "신청 순서 — 추천과 실행을 나눠서",
        bullets: [
          "1. 소상공인정책자금 온라인 접수에서 지금 열린 공고와 접수 기간을 확인한다.",
          "2. 직접대출은 요건 증빙을, 대리대출은 은행·보증기관 서류를 먼저 준비한다.",
          "3. 대리대출은 소진공 추천서를 받은 뒤 은행에 제출한다. 추천 없이 은행부터 가면 다시 돌아온다.",
          "4. 승인·한도는 심사에서 정해진다. 다른 정책자금과 중복 지원 제한도 함께 확인한다.",
        ],
      },
    ],
    faq: [
      {
        q: "직접대출과 대리대출을 같이 받을 수 있나요?",
        a: `기업당 전체 한도(운전자금 ${ctx.companyLimitWorking} 이내)와 중복 지원 제한이 함께 걸립니다. 두 방식을 동시에 신청하기 전에 소진공 지역센터나 보증기관에 총 한도를 확인하세요.`,
      },
      {
        q: "대리대출은 은행에서 직접 신청하면 되나요?",
        a: "아닙니다. 소진공 접수·추천이 먼저입니다. 추천서 없이 은행에 가면 대상 확인부터 다시 해야 합니다.",
      },
      {
        q: "금리만 보면 직접대출이 유리한가요?",
        a: `금리는 직접대출이 ${diff}%p 낮은 경우가 많지만, 요건 증빙이 없으면 신청할 수 없습니다. 문턱과 한도를 함께 보고 고르세요.`,
      },
      {
        q: "대출 기간과 상환 방식은 어떻게 되나요?",
        a: `정책자금은 대체로 ${ctx.termYears}년 이내(거치 ${ctx.graceYears}년 포함)이고, 원금의 ${ctx.splitPercent}%는 ${ctx.splitIntervalMonths}개월마다 나눠 갚고 나머지는 만기에 갚습니다. 상품·공고에 따라 다를 수 있습니다.`,
      },
    ],
    links: [
      { href: "/funds?channel=직접대출", label: "직접대출 상품만 보기" },
      { href: "/funds?channel=대리대출", label: "대리대출 상품만 보기" },
      { href: `/calculator/repay?principal=30000000&rate=${ctx.directRate}`, label: "3,000만원 상환액 계산" },
      { href: "/me", label: "내가 받을 수 있는 자금 진단" },
    ],
    checkedAt: ctx.checkedAt,
    keywords: ["직접대출", "대리대출", "소상공인 정책자금", "혁신성장촉진자금", "일반경영안정자금"],
  };
}

export function findGuide(slug: string, ctx: CompareContext): CompareGuide | undefined {
  return compareGuides(ctx).find((guide) => guide.slug === slug);
}

export const COMPARE_SLUGS = [
  "policy-vs-bank-refinance",
  "stability-vs-emergency-fund",
  "startup-vs-growth-fund",
  "direct-vs-agency-loan",
] as const;
