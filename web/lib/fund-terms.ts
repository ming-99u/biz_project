/**
 * 상품별 대출한도·기간·상환방식 — 「2026년 중소벤처기업부 소상공인 정책자금 융자사업」 공고에서 옮긴 값.
 *
 * 출처: 중소벤처기업부 공고 제2026–616호(2026-10-30, 6차 변경 공고)
 *   https://www.mss.go.kr/... (공고 원문 PDF 8쪽 특별경영안정자금 표 · 17쪽 성장기반자금 표)
 *   · 특별경영안정자금 표(8쪽): 긴급경영안정자금(재해 1억·5년/2년, 일시적 경애 7천만·5년/2년,
 *     홈플러스피해 1억·5년/2년), 신용취약 3천만·5년/2년, 대환 5천만·10년, 재도전(일반 7천만·희망 1억·도약 2억),
 *     장애인기업 1억·7년/2년, 청년고용 7천만·5년/2년
 *   · 일반경영안정자금(7쪽): 연간 7천만원 · 5년 이내(거치 2년 포함)
 *   · 성장기반자금 표(17쪽)와 각 자금 절(18~23쪽): 소공인특화(운전 1억·시설 5억),
 *     혁신성장촉진(혁신형 운전 2억·시설 10억 / 일반형 운전 1억·시설 5억),
 *     민간투자연계형 매칭(민간투자금의 5배와 5억원 중 낮은 금액, 8년/3년 거치),
 *     상생성장(일반형 운전 7천만 / 성장형 운전 1억·시설 5억 / 도약형 운전 2억·시설 10억)
 *   · 거제·통영 호우피해 특별지원(9쪽): 대리 1.4%·직접 1.5%, 최대 3억원, 10년 이내(5년 거치)
 *
 * 여기 값은 **공고문에 적힌 그대로**다. 확인하지 못한 칸은 비워 두고 화면에서 "공고 확인"으로 보여 준다.
 * 금리·기준은 분기마다 바뀌지만, 한도·기간은 연 1회(융자계획)와 변경 공고 때만 바뀐다 — 새 공고가 나오면 이 파일만 고친다.
 *
 * special: 소상공인 대부분에게 해당하지 않는 특수자금(재해·호우피해·장애인·홈플러스피해).
 *   금리표 첫 화면에서는 일반 자금을 먼저 보여 주고, 특수자금은 탭으로 나눠 본다.
 */
export interface FundTerms {
  /** 화면에 그대로 쓰는 한도 문구 */
  limitText: string;
  /** 화면에 그대로 쓰는 기간 문구 */
  termText: string;
  /** 상환방식 — 공고문에 적힌 경우에만 채운다 */
  repayText?: string;
  /** 계산기·표에서 숫자로 쓸 연간 한도(만원). 한도가 하나로 정해지지 않는 상품은 비운다 */
  limitAnnualManwon?: number | null;
  /** 특수자금 — 재해·호우피해·장애인·홈플러스피해 */
  special?: boolean;
  /** 표 아래에 붙는 한 줄 — 왜 이 한도인지 */
  limitNote?: string;
}

export const FUND_TERMS: Record<string, FundTerms> = {
  // ── 성장기반자금 ────────────────────────────────────────────
  "innovation-growth": {
    limitText: "혁신형 운전 2억·시설 10억 / 일반형 운전 1억·시설 5억",
    termText: "운전 5년(거치 2년) · 시설 8년(거치 3년)",
    limitAnnualManwon: null,
    limitNote: "혁신형·일반형에 따라 한도가 다릅니다. 연간 기준입니다.",
  },
  "private-matching": {
    limitText: "민간투자금의 5배와 5억원 중 낮은 금액",
    termText: "8년(거치 3년)",
    limitAnnualManwon: null,
  },
  "small-maker": {
    limitText: "연간 운전 1억 · 시설 5억",
    termText: "운전 5년(거치 2년) · 시설 8년(거치 3년)",
    limitAnnualManwon: 10000,
    limitNote: "운전자금 기준 연간 한도입니다. 시설자금은 5억원까지 별도입니다.",
  },
  "win-win": {
    limitText: "일반형 운전 7천만 / 성장형 운전 1억·시설 5억 / 도약형 운전 2억·시설 10억",
    termText: "운전 5년(거치 2년) · 시설 8년(거치 3년)",
    limitAnnualManwon: null,
    limitNote: "TOPS 1단계·2단계, 상생협약 플랫폼 추천, 점프업 선정 여부로 유형이 갈립니다.",
  },

  // ── 일반경영안정자금 ────────────────────────────────────────
  "general-stability": {
    limitText: "연 7,000만원",
    termText: "5년 이내 (거치 2년 포함)",
    limitAnnualManwon: 7000,
  },

  // ── 특별경영안정자금 — 일반 소상공인 ─────────────────────────
  "credit-weak": {
    limitText: "3,000만원",
    termText: "5년(거치 2년)",
    limitAnnualManwon: 3000,
  },
  "temp-hardship": {
    limitText: "7,000만원",
    termText: "5년(거치 2년)",
    limitAnnualManwon: 7000,
  },
  "temp-hardship-agency": {
    limitText: "7,000만원",
    termText: "5년(거치 2년)",
    limitAnnualManwon: 7000,
  },
  "retry-general": {
    limitText: "7,000만원",
    termText: "5년(거치 2년)",
    limitAnnualManwon: 7000,
  },
  "retry-hope": {
    limitText: "1억원",
    termText: "5년(거치 2년)",
    limitAnnualManwon: 10000,
  },
  "retry-leap": {
    limitText: "2억원",
    termText: "5년(거치 2년)",
    limitAnnualManwon: 20000,
  },
  "youth-hire": {
    limitText: "7,000만원",
    termText: "5년(거치 2년)",
    limitAnnualManwon: 7000,
  },
  refinance: {
    limitText: "5,000만원",
    termText: "10년(2년 거치 후 8년 분할, 또는 10년 분할)",
    repayText: "2년 거치·8년 분할 또는 10년 분할 중 선택",
    limitAnnualManwon: 5000,
    limitNote: "기존 대환대출 실행액은 한도에서 차감됩니다.",
  },

  // ── 특수자금 — 해당 사유가 확인된 소상공인만 ─────────────────
  disaster: {
    limitText: "1억원",
    termText: "5년(거치 2년)",
    limitAnnualManwon: 10000,
    special: true,
    limitNote: "재해 소상공인 유형 대출잔액과 합산해 1억원입니다.",
  },
  "geoje-direct": {
    limitText: "최대 3억원",
    termText: "10년 이내(거치 5년)",
    limitAnnualManwon: null,
    special: true,
    limitNote: "거제·통영 특별재난지역(2026-08-21 선포) 특별지원 기준입니다.",
  },
  "geoje-agency": {
    limitText: "최대 3억원",
    termText: "10년 이내(거치 5년)",
    limitAnnualManwon: null,
    special: true,
    limitNote: "거제·통영 특별재난지역(2026-08-21 선포) 특별지원 기준입니다.",
  },
  homeplus: {
    limitText: "1억원",
    termText: "5년(거치 2년)",
    limitAnnualManwon: 10000,
    special: true,
    limitNote: "일시적 경영애로 유형 대출잔액과 합산해 1억원입니다.",
  },
  disabled: {
    limitText: "1억원",
    termText: "7년(거치 2년)",
    limitAnnualManwon: 10000,
    special: true,
  },
};
