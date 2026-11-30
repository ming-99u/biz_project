import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { ContactChannel } from "@/components/LegalPage";
import { FUNDS } from "@/lib/funds";
import { OPERATOR, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "서비스 소개",
  description: `${SITE_NAME}는 소상공인 정책자금 ${FUNDS.length}개 상품의 금리·한도를 비교하고 상환액·대환 절감액을 계산하는 정보 서비스입니다.`,
  alternates: { canonical: "/about" },
};

/**
 * 서비스 소개.
 *
 * 2026-11-30 사용자 지시: 데이터를 어디서 가져오고 어떻게 수집·정리·갱신하는지 설명하는 문구는 빼고,
 * ① 서비스가 무엇을 보여 주는지 ② 민간 안내 서비스라는 고지 ③ 운영자와 건의·제보 창구만 남긴다.
 * (비즈모아 `/about` 과 같은 정리)
 */
export default function AboutPage() {
  return (
    <LegalPage
      title="서비스 소개"
      intro={`${SITE_NAME}는 소상공인·자영업자가 정책자금을 빌리기 전에 숫자로 판단할 수 있게 돕는 정보 서비스입니다.`}
    >
      <h2>무엇을 볼 수 있나요</h2>
      <ul>
        <li>
          <strong>금리 비교</strong> — 소상공인 정책자금 {FUNDS.length}개 상품의 기준금리·가산금리·적용금리·한도·상환방식을
          한 표에 모았습니다.
        </li>
        <li>
          <strong>상환 계산</strong> — 소진공 기본 구조(5년·거치 2년·원금 70% 3개월 분할·30% 만기)와 보증료를 반영해 월
          납부액과 총 이자를 계산합니다.
        </li>
        <li>
          <strong>대환 절감 계산</strong> — 고금리 대출을 4.50% 정책 대환으로 바꿨을 때의 월·총 이자 절감과 손익분기
          개월을 보여 줍니다.
        </li>
        <li>
          <strong>3분 자가진단</strong> — 업종·업력·매출·근로자·신용점수로 18개 상품을 조건 충족·확인 필요·제외로
          나누고, 제외 사유를 설명합니다.
        </li>
        <li>
          <strong>공고 모아 보기</strong> — 소상공인 지원사업 공고를 분야·지역·마감으로 찾아보고, 공고문에서 뽑은
          한도·서류·놓치기 쉬운 조건과 내려받을 서식을 함께 볼 수 있습니다.
        </li>
        <li>
          <strong>후기·건의 게시판</strong> — 신청해 본 사장님의 경험과 꿀팁을 나누고, 잘못된 정보나 바라는 점을
          남길 수 있습니다.
        </li>
      </ul>

      <h2>공식 사이트가 아닙니다</h2>
      <p>
        이 사이트는 소상공인시장진흥공단·중소벤처기업부와 관계없는 <strong>민간 정보 서비스</strong>입니다. 대출 중개·알선·대행을
        하지 않고, 금융상품 판매나 승인 보장도 하지 않습니다. 지원 여부와 실제 금리·한도는 해당 기관과 보증기관·은행의 심사로
        정해지므로, 신청과 문의는 소상공인정책자금(ols.semas.or.kr)과 기업마당에서 해 주세요.
      </p>

      <h2>운영자</h2>
      <ul>
        <li>운영: {OPERATOR.name || "운영자"}</li>
        <li>
          문의: <ContactChannel email={OPERATOR.email} /> · <Link href="/contact">문의·오류 신고 안내</Link>
        </li>
      </ul>

      <h2>고치고 싶은 숫자가 있다면</h2>
      <p>
        금리·한도가 원문과 다르거나 공고가 잘못 정리됐다면 공고번호와 함께 알려 주세요. 확인해서 바로 고치겠습니다.{" "}
        <Link href="/community?category=suggestion">건의·제보 게시판</Link>에 남겨 주시면 되고, 남긴 글은 작성한 본인과 관리자만
        볼 수 있습니다.
      </p>
    </LegalPage>
  );
}
