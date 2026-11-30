import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { CONTACT_BOARD_HREF } from "@/components/LegalPage";
import { OPERATOR, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "문의·오류 신고",
  description: `${SITE_NAME}에 금리·공고 오류를 알리거나 문의하는 방법을 안내합니다. 지원 접수·자격 문의는 해당 기관으로 해 주세요.`,
  alternates: { canonical: "/contact" },
};

export default function ContactPage() {
  return (
    <LegalPage
      title="문의·오류 신고"
      intro="숫자가 틀렸거나 공고가 잘못 정리됐다면 알려 주세요. 확인해서 바로 고치겠습니다."
    >
      <h2>문의·오류 제보는 게시판으로 받습니다</h2>
      <p>
        정보가 틀렸거나 바뀐 것을 발견하셨다면{" "}
        <Link href={CONTACT_BOARD_HREF} className="font-bold">후기·건의 게시판의 &lsquo;건의·제보&rsquo;</Link>에 남겨 주세요.
        로그인한 뒤 <strong>글쓰기</strong>에서 분류를 &lsquo;건의·제보&rsquo;로 고르면 올라갑니다. 글쓰기는 스팸을 막으려고 회원만
        할 수 있고, 남긴 글은 <strong>작성한 본인과 관리자만</strong> 볼 수 있어요. 공고번호처럼 확인에 필요한 내용을 적어 주세요.
      </p>
      <ul>
        <li>운영: {OPERATOR.name || "운영자"}</li>
        {OPERATOR.email ? (
          <li>
            이메일: <a href={`mailto:${OPERATOR.email}`}>{OPERATOR.email}</a>
          </li>
        ) : null}
      </ul>
      <p>
        남겨 주신 글을 확인하고, 정보를 고친 경우에는 그 게시판에 댓글로 알려 드립니다. 보통 영업일 기준 3일 안에 확인합니다.
      </p>

      <h2>오류를 알릴 때 함께 적어 주세요</h2>
      <ol>
        <li>공고라면 <strong>공고번호</strong>(예: PBLN_000000000128155) 또는 화면 주소</li>
        <li>금리·한도라면 <strong>상품명</strong>과 화면에 보인 값</li>
        <li>계산 결과가 이상하다면 <strong>입력한 값</strong>(대출금·금리·거치·상환기간·상환방식)</li>
        <li>근거 자료가 있으면 공식 안내 주소나 공고문 링크</li>
      </ol>

      <h2>이런 문의는 공식 기관으로 해 주세요</h2>
      <p>
        {SITE_NAME}는 <strong>공식 정부 사이트가 아니라서</strong> 대출 신청 접수, 한도·금리 심사, 개인 서류 확인은 할 수 없습니다.
        아래 기관이나 각 공고에 적힌 담당 기관으로 문의해 주세요.
      </p>
      <ul>
        <li>
          소상공인 정책자금: 소상공인시장진흥공단 <strong>1533-0100</strong> ·{" "}
          <a href="https://ols.semas.or.kr" target="_blank" rel="noopener noreferrer">소상공인정책자금</a>
        </li>
        <li>
          지원사업 공고: 기업마당 <a href="https://www.bizinfo.go.kr" target="_blank" rel="noopener noreferrer">bizinfo.go.kr</a>
        </li>
        <li>
          창업 지원: <a href="https://www.k-startup.go.kr" target="_blank" rel="noopener noreferrer">K-Startup</a>
        </li>
      </ul>

      <h2>계정·개인정보 관련</h2>
      <p>
        회원 탈퇴는 로그인 후 <Link href="/mypage">내 정보</Link> 화면 맨 아래에서 바로 할 수 있습니다. 그 밖의 내 정보 열람·정정·삭제는{" "}
        <Link href={CONTACT_BOARD_HREF}>건의·제보 게시판</Link>에 가입한 계정(이메일 또는 소셜 로그인 종류)을 적어 남겨 주세요.
        자세한 내용은 <Link href="/privacy">개인정보처리방침</Link>을 확인해 주세요.
      </p>
    </LegalPage>
  );
}
