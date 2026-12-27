import type { Metadata } from "next";
import LegalPage, { CONTACT_BOARD_HREF } from "@/components/LegalPage";
import { OPERATOR, POLICY_EFFECTIVE_DATE, SITE_NAME, SITE_URL } from "@/lib/site";
import { enabledProviderNames, enabledProviders, PROVIDER_META } from "@/lib/oauth-providers";

export const metadata: Metadata = {
  title: "개인정보처리방침",
  description: `${SITE_NAME}의 개인정보 처리방침 — 수집 항목, 이용 목적, 쿠키·광고, 보유 기간, 이용자의 권리를 안내합니다.`,
  alternates: { canonical: "/privacy" },
};

// 소셜 로그인 활성화 여부는 런타임 환경변수로 정해지므로 빌드 시점에 굳히지 않는다
export const dynamic = "force-dynamic";

const ext = { target: "_blank", rel: "noopener noreferrer" } as const;

export default function PrivacyPage() {
  // 소셜 로그인은 키가 들어온 것만 켜진다 — 방침에 적는 수집 항목·수탁자도 켜진 것만
  const social = enabledProviders();
  const socialNames = enabledProviderNames();
  const kakaoNaver = social.filter((id) => id !== "google").map((id) => PROVIDER_META[id].short);

  return (
    <LegalPage
      title="개인정보처리방침"
      intro={`${OPERATOR.name || "운영자"}(이하 "운영자")는 ${SITE_NAME}(${SITE_URL.replace(/^https?:\/\//, "")}, 이하 "서비스") 이용자의 개인정보를 「개인정보 보호법」에 따라 처리하고, 아래와 같이 안내합니다.`}
    >
      <h2>1. 받는 개인정보와 이유</h2>
      <p>
        회원가입 없이도 정책자금 비교·계산기·지원사업 공고·후기 읽기는 모두 쓸 수 있습니다. 아래 정보는 해당 기능을 쓸 때만 받습니다.
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>언제</th>
              <th>받는 항목</th>
              <th>왜</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>이메일로 가입</td>
              <td>(필수) 이메일, 비밀번호(복원할 수 없게 암호화해 저장), 이름</td>
              <td>회원 식별, 로그인</td>
            </tr>
            {socialNames ? (
              <tr>
                <td>{socialNames}로 가입</td>
                <td>(필수) 각 서비스가 주는 회원 식별값, 이메일, 이름(닉네임)</td>
                <td>회원 식별, 로그인</td>
              </tr>
            ) : null}
            <tr>
              <td>게시판에 글·댓글 작성</td>
              <td>(필수) 글 제목·내용, 댓글 내용, 작성 시각. 작성자 표시는 &lsquo;김○○&rsquo;처럼 가려서 보입니다</td>
              <td>후기·건의 게시판 운영, 작성자 본인 확인</td>
            </tr>
            <tr>
              <td>서비스 이용 중 자동으로</td>
              <td>접속 IP, 브라우저 종류, 접속 일시, 접속한 주소, 쿠키·로그인 세션</td>
              <td>로그인 유지, 보안·부정 이용 방지, 광고 제공(6항)</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        <strong>자가진단·계산기 입력값</strong>(업종·매출·신용점수·대출금 등)은 <strong>브라우저 안에서만 계산</strong>되며 서버로
        보내거나 저장하지 않습니다. 페이지를 닫으면 사라집니다.
      </p>
      <p>
        <strong>만 14세 미만은 가입할 수 없습니다.</strong> 법정대리인의 동의가 있어야 처리할 수 있는데(「개인정보 보호법」 제22조의2),
        이 서비스는 그 동의를 확인하는 절차를 두지 않습니다. 만 14세 미만 아동의 정보가 동의 없이 들어온 것을 알게 되면 지체 없이
        파기합니다.
      </p>

      <h2>2. 보관 기간</h2>
      <ul>
        <li>회원 정보(이메일·이름·비밀번호 해시): 회원 탈퇴 때까지. 탈퇴하면 바로 지웁니다.</li>
        <li>게시판 글·댓글: 회원 탈퇴 때 작성자 정보와 함께 지워집니다. 운영자가 숨김 처리한 글은 화면에서만 빠지고 남아 있을 수 있습니다.</li>
        <li>비밀번호 재설정 메일의 링크: 30분. 비밀번호를 바꾸면 이전 링크는 모두 무효가 됩니다.</li>
        <li>접속 기록: 「통신비밀보호법」에 따라 3개월.</li>
        <li>
          장애 복구용 백업: 운영자가 직접 받아 암호화해 둔 데이터베이스 백업을 <strong>최대 30일</strong> 보관한 뒤 파기합니다.
          탈퇴한 회원의 정보도 백업에 남아 있을 수 있지만, 30일이 지나면 지워지고 다른 목적으로 쓰지 않습니다. (호스팅·데이터베이스
          사업자가 자동 백업을 제공하는 경우에는 그 사업자의 정책을 따르며, 보관 기간은 이 조항을 넘지 않습니다.)
        </li>
      </ul>

      <h2>3. 다른 곳에 주는 경우</h2>
      <p>
        운영자는 이용자의 개인정보를 다른 회사나 기관에 <strong>판매하거나 제공하지 않습니다.</strong> 법령에 따라 수사기관 등이 정해진
        절차로 요구하는 경우만 예외입니다.
      </p>

      <h2 id="overseas">4. 처리를 맡기는 곳과 개인정보 국외 이전</h2>
      <p>
        서비스를 운영하려고 아래 회사에 일부 처리를 맡깁니다. 이 가운데 일부는 해외 서버에서 정보를 처리하므로, 「개인정보 보호법」
        제28조의8 에 따라 국외 이전에 대해 아래와 같이 알려 드립니다.
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>회사 (이전받는 자)</th>
              <th>맡기는 일</th>
              <th>넘어가는 정보</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Cloudflare, Inc. (미국 등)</td>
              <td>웹사이트 호스팅·보안·캐시</td>
              <td>접속 기록(IP·브라우저 종류·접속 일시)</td>
            </tr>
            <tr>
              <td>Supabase, Inc. (호주 · ap-southeast-2)</td>
              <td>데이터베이스 보관</td>
              <td>1항의 회원 정보·게시판 글</td>
            </tr>
            <tr>
              <td>Resend, Inc. (미국)</td>
              <td>비밀번호 재설정 메일 발송</td>
              <td>이메일 주소</td>
            </tr>
            <tr>
              <td>Google LLC (미국)</td>
              <td>광고 제공(애드센스){social.includes("google") ? ", 구글 로그인" : ""}</td>
              <td>쿠키·광고 식별자{social.includes("google") ? ", 구글 계정 식별값" : ""}</td>
            </tr>
            {kakaoNaver.length > 0 ? (
              <tr>
                <td>{kakaoNaver.join(", ")} (한국)</td>
                <td>소셜 로그인</td>
                <td>각 서비스 회원 식별값</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <h3>국외 이전 고지</h3>
      <ul>
        <li>
          <strong>이전되는 항목:</strong> 위 표의 &lsquo;넘어가는 정보&rsquo;. 회원이 아니어도 접속 기록·쿠키가 Cloudflare·Google 로
          넘어갑니다.
        </li>
        <li>
          <strong>이전되는 국가:</strong> 미국(Cloudflare·Resend·Google), 호주(Supabase). 카카오·네이버는 국내에서 처리합니다.
        </li>
        <li>
          <strong>이전 시기와 방법:</strong> 회원가입·로그인·글 작성·비밀번호 재설정처럼 해당 기능을 쓸 때마다 정보통신망(HTTPS)으로
          전송됩니다. 따로 모아 두었다가 보내지 않습니다.
        </li>
        <li>
          <strong>이전받는 자의 연락처:</strong> 위 표의 회사입니다. 각 회사의 개인정보 문의 창구는{" "}
          <a href="https://www.cloudflare.com/privacypolicy/" {...ext}>Cloudflare</a>·{" "}
          <a href="https://supabase.com/privacy" {...ext}>Supabase</a>·{" "}
          <a href="https://resend.com/legal/privacy-policy" {...ext}>Resend</a>·{" "}
          <a href="https://policies.google.com/privacy?hl=ko" {...ext}>Google</a> 개인정보처리방침에 안내돼 있습니다. 그 밖의 문의는
          아래 보호책임자에게 해 주세요.
        </li>
        <li>
          <strong>이용 목적과 보유 기간:</strong> 위 표의 &lsquo;맡기는 일&rsquo;을 하는 동안만 쓰고, 보관 기간은 2항과 같습니다.
        </li>
        <li>
          <strong>거부하는 방법과 거부했을 때 생기는 일:</strong> 국외 이전은 가입 화면에서 따로 동의를 받고, 동의하지 않으면 회원으로
          가입할 수 없습니다(회원 기능에 꼭 필요한 처리라 필수 동의입니다). 이미 가입했다면 <a href="/mypage">내 정보</a>의
          &lsquo;회원 탈퇴&rsquo;로 동의를 철회할 수 있고, 그러면 글쓰기 같은 회원 기능을 쓸 수 없습니다. 정책자금 비교·계산기·공고
          보기는 회원이 아니어도 그대로 쓸 수 있습니다. 광고 쿠키는 6항의 방법으로 따로 끌 수 있습니다.
        </li>
      </ul>

      <h2>5. 내 정보 보기·고치기·지우기</h2>
      <ul>
        <li>
          이름·이메일은 로그인 후 <a href="/mypage">내 정보</a>에서 확인할 수 있습니다.
        </li>
        <li>
          회원 탈퇴는 <a href="/mypage">내 정보</a> 화면 맨 아래 &lsquo;회원 탈퇴&rsquo;에서 바로 할 수 있습니다. 탈퇴하면 1항의 회원
          정보와 내가 쓴 글·댓글이 함께 지워집니다.
        </li>
        <li>내가 쓴 글은 게시판에서 직접 고치거나 지울 수 있습니다.</li>
        <li>
          그 밖의 개인정보 열람·정정·삭제·처리 정지는 아래 보호책임자에게 요청해 주세요. 본인 확인 후 10일 안에 처리합니다.
        </li>
      </ul>

      <h2>6. 쿠키와 광고</h2>
      <p>서비스는 로그인 상태를 유지하려고 쿠키를 씁니다. 또 운영비를 마련하려고 Google 애드센스 광고를 보여 줍니다.</p>
      <ul>
        <li>
          Google을 포함한 제3자 광고 업체는 쿠키를 써서 이용자가 이 사이트나 다른 사이트를 방문한 기록을 바탕으로 광고를 보여 줄 수
          있습니다.
        </li>
        <li>
          Google은 광고 쿠키를 써서, Google과 파트너가 이 사이트·다른 사이트 방문 기록에 맞는 광고를 보여 줄 수 있게 합니다. 자세한
          내용은 <a href="https://policies.google.com/technologies/ads?hl=ko" {...ext}>Google 광고 정책</a>에서 볼 수 있습니다.
        </li>
        <li>
          맞춤 광고를 원하지 않으면 <a href="https://adssettings.google.com" {...ext}>Google 광고 설정</a>에서 끌 수 있습니다. 다른
          제3자 업체의 맞춤 광고 쿠키는 <a href="https://www.aboutads.info/choices" {...ext}>aboutads.info</a>에서 끌 수 있습니다.
        </li>
        <li>브라우저 설정에서 쿠키를 모두 막을 수도 있습니다. 다만 그러면 로그인을 유지할 수 없습니다.</li>
      </ul>

      <h2>7. 파기 방법</h2>
      <p>보관 기간이 끝나거나 처리 목적을 이루면 데이터베이스에서 다시 살릴 수 없게 지웁니다. 종이로 출력한 개인정보는 없습니다.</p>

      <h2>8. 안전하게 지키는 방법</h2>
      <ul>
        <li>비밀번호는 복원할 수 없는 방식(bcrypt)으로 암호화해 저장합니다.</li>
        <li>모든 통신은 HTTPS로 암호화합니다.</li>
        <li>데이터베이스 접근 키는 서버 환경변수로만 두고, 화면·코드에 두지 않습니다.</li>
        <li>
          회원·게시판 테이블은 <strong>행 수준 보안(RLS)</strong> 을 켜서 서비스 서버가 쓰는 키로만 접근할 수 있습니다. 브라우저에서
          데이터베이스로 직접 접근하는 경로는 없습니다.
        </li>
      </ul>

      <h2>9. 개인정보가 유출됐을 때</h2>
      <p>
        개인정보가 유출된 것을 알게 되면 「개인정보 보호법」 제34조와 같은 법 시행령에 따라 <strong>지체 없이, 늦어도 72시간 안에</strong>{" "}
        이용자에게 알립니다. 알릴 때는 유출된 항목, 유출 시점과 경위, 피해를 줄이기 위해 할 수 있는 일, 운영자가 한 대응, 신고·상담할 수
        있는 곳을 함께 적습니다. 일정 규모 이상의 유출이면 개인정보보호위원회와 한국인터넷진흥원에도 신고합니다.
      </p>

      <h2>10. 개인정보 보호책임자와 문의</h2>
      <ul>
        <li>책임자: {OPERATOR.name || "운영자"}</li>
        <li>
          연락처: <a href={CONTACT_BOARD_HREF}>후기·건의 게시판의 &lsquo;건의·제보&rsquo;</a>
          {OPERATOR.email ? (
            <>
              {" · "}
              <a href={`mailto:${OPERATOR.email}`}>{OPERATOR.email}</a>
            </>
          ) : null}{" "}
          — 개인정보 열람·정정·삭제·처리정지 요구와 유출 신고도 이곳으로 받습니다. 글쓰기는 로그인한 회원만 할 수 있습니다.
        </li>
      </ul>
      <p>개인정보 침해로 상담이나 구제가 필요하면 아래 기관에도 문의할 수 있습니다.</p>
      <ul>
        <li>
          개인정보침해 신고센터: 국번 없이 118 (<a href="https://privacy.kisa.or.kr" {...ext}>privacy.kisa.or.kr</a>)
        </li>
        <li>
          개인정보 분쟁조정위원회: 1833-6972 (<a href="https://www.kopico.go.kr" {...ext}>kopico.go.kr</a>)
        </li>
        <li>대검찰청: 국번 없이 1301 · 경찰청: 국번 없이 182</li>
      </ul>

      <h2>11. 방침의 변경</h2>
      <p>이 방침을 바꾸면 시행 7일 전부터 이 페이지에 알립니다. 이용자 권리에 중요한 변경이면 30일 전에 알립니다.</p>
      <p>
        <strong>시행일: {POLICY_EFFECTIVE_DATE}</strong>
      </p>
    </LegalPage>
  );
}
