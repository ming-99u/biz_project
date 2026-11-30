/**
 * 메일 발송 — 비밀번호 재설정 메일 한 가지에만 쓴다.
 *
 * Resend(https://resend.com) HTTP API 를 부른다. `RESEND_API_KEY`·`RESEND_FROM` 이 없으면
 * 아무것도 보내지 않고 false 를 돌려준다 — 호출부(api/auth/forgot)가 "보냈다"고 말하기 전에
 * isEmailConfigured() 를 먼저 본다.
 */
export function isEmailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY && !!process.env.RESEND_FROM;
}

/** 설정 누락 경고는 프로세스당 한 번만 */
let warnedNoEmailConfig = false;

export async function sendEmail(to: string, subject: string, html: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;
  if (!key || !from) {
    if (!warnedNoEmailConfig) {
      warnedNoEmailConfig = true;
      console.error(
        `[email] 발송하지 않음 — ${!key ? "RESEND_API_KEY" : "RESEND_FROM"} 가 없습니다. ` +
          "비밀번호 찾기 메일이 멈춘 상태입니다.",
      );
    }
    return false;
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to: [to], subject, html }),
    });
    if (!res.ok) {
      console.error("[email] 발송 실패:", res.status, await res.text());
      return false;
    }
    return true;
  } catch (err) {
    console.error("[email] 발송 오류:", err);
    return false;
  }
}
