import type { Metadata } from "next";
import LegalPage from "@/components/LegalPage";
import { OPERATOR, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "문의·오류 신고",
  description: `${SITE_NAME}에 금리·공고 오류를 알리거나 문의하는 방법을 안내합니다.`,
  alternates: { canonical: "/contact" },
};

export default function ContactPage() {
  const email = OPERATOR.email;
  return (
    <LegalPage
      title="문의·오류 신고"
      intro="숫자가 틀렸거나 공고가 잘못 정리됐다면 알려 주세요. 확인해서 바로 고치겠습니다."
    >
      <h2>이메일</h2>
      {email ? (
        <p>
          <a href={`mailto:${email}`} className="font-bold">{email}</a>
        </p>
      ) : (
        <p>문의 이메일을 준비하고 있습니다. 준비되는 대로 이 페이지에 표시하겠습니다.</p>
      )}

      <h2>오류를 알릴 때 함께 적어 주세요</h2>
      <ul>
        <li>공고라면 <strong>공고번호</strong>(예: PBLN_000000000128155) 또는 화면 주소</li>
        <li>금리·한도라면 <strong>상품명</strong>과 화면에 보인 값</li>
        <li>계산 결과가 이상하다면 <strong>입력한 값</strong>(대출금·금리·거치·상환기간·상환방식)</li>
        <li>근거 자료가 있으면 공식 안내 주소나 공고문 링크</li>
      </ul>

      <h2>답변</h2>
      <p>보통 2~3일 안에 답장합니다. 데이터 출처 확인이 필요한 경우 조금 더 걸릴 수 있습니다.</p>

      <h2>알아 두세요</h2>
      <ul>
        <li>대출 신청·한도 상담은 할 수 없습니다. 이 사이트는 중개·대행을 하지 않습니다.</li>
        <li>지원 자격·접수 문의는 소상공인시장진흥공단(1533-0100)이나 해당 공고의 문의처로 해 주세요.</li>
        <li>이메일에 주민등록번호·계좌번호 같은 민감한 개인정보는 적지 마세요.</li>
      </ul>
    </LegalPage>
  );
}
