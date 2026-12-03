import Link from "next/link";

/**
 * 공고 상세 → 자금 비교·계산기 동선.
 *
 * 공고는 마감되면 사라지지만 "내 금리·상환액이 적당한가"는 계속 찾는다.
 * 분야에 맞는 비교 글·계산기를 상세 안에서 이어 줘, 공고를 읽은 사장님이
 * 바로 자기 숫자를 넣어 보고 다른 상품과 비교하게 한다.
 */

interface GuideLink {
  href: string;
  label: string;
  note: string;
}

const BY_CATEGORY: Record<string, GuideLink[]> = {
  금융: [
    { href: "/compare/policy-vs-bank-refinance", label: "정책 대환 vs 은행 대환 손익분기", note: "중도상환수수료까지 넣어 유리한 쪽을 계산해요." },
    { href: "/compare/stability-vs-emergency-fund", label: "일반경영안정자금 vs 긴급경영안정자금", note: "이름은 비슷하지만 대상과 조건이 달라요." },
    { href: "/calculator/repay", label: "월 상환액·총 이자 계산", note: "금리·거치기간·상환방식을 넣어 계산해요." },
  ],
  경영: [
    { href: "/compare/stability-vs-emergency-fund", label: "일반경영안정자금 vs 긴급경영안정자금", note: "내 상황에 맞는 자금이 어느 쪽인지 비교해요." },
    { href: "/calculator/repay", label: "월 상환액·총 이자 계산", note: "빌리기 전에 매달 나가는 돈을 확인해요." },
    { href: "/funds", label: "정책자금 18개 상품 금리·한도", note: "같은 조건으로 상품별 금리를 나란히 봐요." },
  ],
  창업: [
    { href: "/compare/startup-vs-growth-fund", label: "창업 초기 vs 성장 단계 자금", note: "업력에 따라 어느 자금이 맞는지 비교해요." },
    { href: "/me", label: "3분 자가진단", note: "업종·매출·신용점수로 받을 수 있는 자금을 확인해요." },
    { href: "/funds", label: "정책자금 18개 상품 금리·한도", note: "상품별 금리와 한도를 표로 비교해요." },
  ],
  기술: [
    { href: "/compare/startup-vs-growth-fund", label: "혁신성장촉진자금 비교", note: "성장 단계 기업에 맞는 자금 조건을 봐요." },
    { href: "/funds", label: "정책자금 18개 상품 금리·한도", note: "기술 사업화 자금의 금리·한도를 비교해요." },
    { href: "/me", label: "3분 자가진단", note: "업종·매출·신용점수로 가능한 상품을 확인해요." },
  ],
  수출: [
    { href: "/funds", label: "정책자금 18개 상품 금리·한도", note: "수출 자금의 금리·한도를 상품별로 비교해요." },
    { href: "/me", label: "3분 자가진단", note: "내 조건으로 받을 수 있는 자금을 확인해요." },
    { href: "/compare", label: "상황별 비교 가이드", note: "대환·경영안정자금·성장자금을 숫자로 비교했어요." },
  ],
  인력: [
    { href: "/me", label: "3분 자가진단", note: "인력 지원과 함께 받을 수 있는 자금을 확인해요." },
    { href: "/funds", label: "정책자금 18개 상품 금리·한도", note: "상품별 금리와 한도를 표로 비교해요." },
    { href: "/compare", label: "상황별 비교 가이드", note: "자금 종류별 조건 차이를 정리했어요." },
  ],
  내수: [
    { href: "/calculator/repay", label: "월 상환액·총 이자 계산", note: "빌리기 전에 매달 나가는 돈을 확인해요." },
    { href: "/me", label: "3분 자가진단", note: "업종·매출·신용점수로 가능한 자금을 확인해요." },
    { href: "/compare", label: "상황별 비교 가이드", note: "대환·경영안정자금을 숫자로 비교했어요." },
  ],
};

const FALLBACK: GuideLink[] = [
  { href: "/funds", label: "정책자금 18개 상품 금리·한도", note: "상품별 금리와 한도를 같은 기준으로 비교해요." },
  { href: "/compare", label: "상황별 비교 가이드", note: "대환·경영안정자금·성장자금을 숫자로 비교했어요." },
  { href: "/calculator/repay", label: "월 상환액·총 이자 계산", note: "금리·거치기간을 넣어 바로 계산해요." },
];

export default function CompareLinks({ category }: { category?: string }) {
  const links = (category && BY_CATEGORY[category]) || FALLBACK;
  return (
    <section aria-label="함께 보면 좋은 비교·계산" className="rounded-[14px] border border-[var(--border)] p-4">
      <h2 className="text-[15px] font-extrabold">이 공고와 함께 볼 비교·계산</h2>
      <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
        지원 여부와 별개로, 빌리는 조건은 같은 기준으로 견줘 봐야 합니다. 금리·한도·상환액을 숫자로 비교해 보세요.
      </p>
      <ul className="mt-3 divide-y divide-[var(--border)]">
        {links.map((link) => (
          <li key={link.href} className="py-2 first:pt-0 last:pb-0">
            <Link href={link.href} className="text-[13.5px] font-bold text-[var(--accent-dark)] underline underline-offset-2">
              {link.label} →
            </Link>
            <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--text-muted)]">{link.note}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
