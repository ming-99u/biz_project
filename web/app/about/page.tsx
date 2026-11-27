import type { Metadata } from "next";
import LegalPage from "@/components/LegalPage";
import { FUNDS, FUNDS_CHECKED } from "@/lib/funds";
import { FUNDS_SOURCE, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "서비스 소개",
  description: `${SITE_NAME}는 소상공인 정책자금 ${FUNDS.length}개 상품의 금리·한도를 비교하고 상환액·대환 절감액을 계산하는 정보 서비스입니다. 데이터 출처와 계산 방식을 공개합니다.`,
  alternates: { canonical: "/about" },
};

export default function AboutPage() {
  return (
    <LegalPage
      title="서비스 소개"
      intro={`${SITE_NAME}는 소상공인·자영업자가 정책자금을 빌리기 전에 숫자로 판단할 수 있게 돕는 정보 서비스입니다.`}
    >
      <h2>무엇을 해 주나요</h2>
      <ul>
        <li><strong>금리 비교</strong> — 소상공인 정책자금 {FUNDS.length}개 상품의 기준금리·가산금리·적용금리·한도·상환방식을 한 표에 모았습니다.</li>
        <li><strong>상환 계산</strong> — 소진공 기본 구조(5년·거치 2년·원금 70% 3개월 분할·30% 만기)와 보증료를 반영해 월 납부액과 총 이자를 계산합니다.</li>
        <li><strong>대환 절감 계산</strong> — 고금리 대출을 4.50% 정책 대환으로 바꿨을 때의 월·총 이자 절감과 손익분기 개월을 보여 줍니다.</li>
        <li><strong>3분 자가진단</strong> — 업종·업력·매출·근로자·신용점수로 18개 상품을 조건 충족·확인 필요·제외로 나누고, 제외 사유를 설명합니다.</li>
        <li><strong>공고 모아 보기</strong> — 기업마당 공개 데이터로 받은 지원사업 공고를 분야·지역·마감으로 찾아볼 수 있게 정리합니다.</li>
      </ul>

      <h2>숫자는 어디서 왔나요</h2>
      <ul>
        <li>금리·한도: 소상공인시장진흥공단 «소상공인정책자금» 금리안내(2026년 4분기, 2026-10-06 적용)와 중소벤처기업부 「2026년 소상공인 정책자금 융자사업」 공고</li>
        <li>우대금리: 같은 금리안내의 우대금리 5유형(합계 최대 0.8%p)</li>
        <li>공고: 기업마당(중소벤처기업부) 지원사업정보 공개 API — 원문 링크를 공고마다 표시합니다</li>
        <li>확인일: {FUNDS_CHECKED} · 금리 출처: <a href={FUNDS_SOURCE} target="_blank" rel="noopener noreferrer nofollow">semas.or.kr</a></li>
      </ul>

      <h2>계산 방식</h2>
      <p>
        이자는 월 단위 단리(잔액 × 연이율 ÷ 12)로 계산합니다. 정책자금은 거치기간에 이자만 내고, 그 뒤 원금의 70%를 3개월마다
        나눠 갚으며 30%는 만기에 갚는 구조로 계산합니다. 보증료는 잔액에 연 요율을 적용해 매달 더합니다. 실제 은행 전산은 일수
        계산과 휴일 이자를 반영하므로 몇 천원의 차이가 날 수 있습니다.
      </p>

      <h2>하지 않는 일</h2>
      <ul>
        <li>대출 중개·알선·대행을 하지 않습니다. 금융상품 판매나 승인 보장도 하지 않습니다.</li>
        <li>공고문 원문을 그대로 복제하지 않습니다. 요약과 원문 링크를 함께 제공합니다.</li>
        <li>회원가입을 받지 않고, 자가진단에 입력한 조건을 서버에 저장하지 않습니다.</li>
      </ul>

      <h2>공식 사이트가 아닙니다</h2>
      <p>
        이 사이트는 소상공인시장진흥공단·중소벤처기업부와 관계없는 민간 정보 서비스입니다. 지원 여부·실제 금리·한도는 해당 기관과
        보증기관·은행의 심사로 정해집니다. 신청과 문의는 소상공인정책자금(ols.semas.or.kr)과 기업마당에서 하세요.
      </p>

      <h2>고치고 싶은 숫자가 있다면</h2>
      <p>공고번호와 함께 알려 주시면 확인해 바로잡겠습니다. <a href="/contact">문의·오류 신고</a></p>
    </LegalPage>
  );
}
