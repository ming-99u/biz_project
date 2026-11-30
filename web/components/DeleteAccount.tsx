"use client";

/**
 * 회원 탈퇴 — 내 정보(/mypage) 화면 맨 아래.
 * 펼치면 지워지는 것을 보여 주고, '탈퇴'를 직접 입력해야 버튼이 켜진다.
 */
import { useState } from "react";
import { signOut } from "next-auth/react";

const CONFIRM_WORD = "탈퇴"; // app/api/account/route.ts 와 같은 값

export default function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: typed.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "탈퇴하지 못했어요");
      await signOut({ callbackUrl: "/" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "탈퇴하지 못했어요");
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div className="pt-2">
        <button type="button" className="text-[12.5px] text-[var(--text-subtle)] underline underline-offset-2" onClick={() => setOpen(true)}>
          회원 탈퇴
        </button>
      </div>
    );
  }

  return (
    <section className="mt-2 rounded-[12px] border border-[var(--danger-border)] bg-[var(--danger-soft)] p-4">
      <h2 className="text-[14px] font-extrabold text-[var(--danger)]">회원 탈퇴</h2>
      <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-muted)]">
        탈퇴하면 계정(이메일·이름·비밀번호)과 내가 쓴 후기·건의 글과 댓글이 함께 지워집니다. 되돌릴 수 없어요.
      </p>
      <label className="mt-3 block text-[12.5px] font-bold text-[var(--text-muted)]">
        계속하려면 아래에 &lsquo;{CONFIRM_WORD}&rsquo;를 입력하세요
      </label>
      <input
        className="input mt-1 h-10"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        placeholder={CONFIRM_WORD}
        aria-label="탈퇴 확인 단어"
      />
      {error ? <p className="mt-2 text-[12.5px] text-[var(--danger)]">{error}</p> : null}
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          className="btn h-9 px-3.5 text-[13px] text-white disabled:opacity-50"
          style={{ background: "var(--danger)" }}
          disabled={busy || typed.trim() !== CONFIRM_WORD}
          onClick={submit}
        >
          {busy ? "처리 중…" : "탈퇴하기"}
        </button>
        <button type="button" className="btn btn-ghost h-9 px-3.5 text-[13px]" onClick={() => setOpen(false)} disabled={busy}>
          취소
        </button>
      </div>
    </section>
  );
}
