/**
 * 회원 — `biz_members` 테이블 읽기·쓰기.
 *
 * 복지모아(lib/db-member.ts)에서 게시판에 필요한 부분만 옮겼다. 비즈모아는 맞춤 조건(프로필)을
 * 서버에 저장하지 않으므로(자가진단은 브라우저 안에서만 계산) 회원 행은 로그인·작성자 표시에만 쓴다.
 *
 * 비밀번호는 bcrypt 해시로만 저장하고, 이메일·이름은 화면에 그대로 내보내지 않는다
 * (게시판 작성자 이름은 lib/community-rules.ts maskAuthor 로 `김○○`).
 */
import { randomUUID } from "node:crypto";
import { db } from "./supabase";

export interface MemberRow {
  id: string;
  name: string | null;
  email: string | null;
  password_hash: string | null;
  active: boolean | null;
  social_provider: string | null;
  social_id: string | null;
  email_notify: boolean | null;
  last_login_at: string | null;
  /** 운영자 플래그 — SQL 마이그레이션에 있다. 예전 DB 에는 없을 수 있다 */
  is_admin?: boolean | null;
}

const MEMBER_COLUMNS =
  "id,name,email,password_hash,active,social_provider,social_id,email_notify,last_login_at,is_admin";

/** "그 칸이 없다" 로 읽히는 PostgREST 오류인지 — 마이그레이션 전 DB 에서도 가입이 죽지 않게 */
function isMissingColumn(error: { code?: string; message?: string }): boolean {
  const code = error.code ?? "";
  const msg = error.message ?? "";
  return code === "42703" || code === "PGRST204" || /column .* does not exist/i.test(msg);
}

export async function findMemberByEmail(email: string): Promise<MemberRow | null> {
  const { data, error } = await db()
    .from("biz_members")
    .select(MEMBER_COLUMNS)
    .eq("email", email.trim().toLowerCase())
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`회원 조회 실패: ${error.message}`);
  return (data as MemberRow | null) ?? null;
}

export async function findMemberBySocial(provider: string, socialId: string): Promise<MemberRow | null> {
  const { data, error } = await db()
    .from("biz_members")
    .select(MEMBER_COLUMNS)
    .eq("social_provider", provider)
    .eq("social_id", socialId)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`회원 소셜 조회 실패: ${error.message}`);
  return (data as MemberRow | null) ?? null;
}

export async function findMemberById(memberId: string): Promise<MemberRow | null> {
  const { data, error } = await db()
    .from("biz_members")
    .select(MEMBER_COLUMNS)
    .eq("id", memberId)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`회원 id 조회 실패: ${error.message}`);
  return (data as MemberRow | null) ?? null;
}

export async function createMember(input: {
  /** 카카오는 이메일 동의를 안 받으면 주지 않으므로 null 을 허용한다 */
  email: string | null;
  name: string;
  passwordHash?: string | null;
  socialProvider?: string;
  socialId?: string | null;
  /** 이용약관·개인정보 수집 동의 시각 (가입 화면에서 체크한 때, 소셜은 버튼을 누른 때) */
  agreedAt?: string | null;
  /** 이메일 알림 — 선택 동의. 없으면 알림을 켜지 않는다 */
  marketingAgreedAt?: string | null;
  /** 개인정보 국외 이전 동의 시각 — 가입 화면에서 따로 받는다 */
  overseasAgreedAt?: string | null;
  /** 만 14세 이상 확인 시각 */
  ageConfirmedAt?: string | null;
}): Promise<MemberRow> {
  const id = randomUUID();
  const email = input.email ? input.email.trim().toLowerCase() : null;
  const notify = !!input.marketingAgreedAt;
  const row = {
    id,
    email,
    name: input.name,
    password_hash: input.passwordHash ?? null,
    social_provider: input.socialProvider ?? "email",
    social_id: input.socialId ?? null,
    email_notify: notify,
    active: true,
    agreed_at: input.agreedAt ?? null,
    marketing_agreed_at: input.marketingAgreedAt ?? null,
    overseas_agreed_at: input.overseasAgreedAt ?? null,
    age_confirmed_at: input.ageConfirmedAt ?? null,
  };

  let { data, error } = await db().from("biz_members").insert(row).select(MEMBER_COLUMNS).single();
  if (error && isMissingColumn(error)) {
    // 마이그레이션 전 DB — 동의 시각·운영자 칸 없이도 가입은 되게
    const fallback: Record<string, unknown> = { ...row };
    delete fallback.overseas_agreed_at;
    delete fallback.age_confirmed_at;
    ({ data, error } = await db().from("biz_members").insert(fallback).select(MEMBER_COLUMNS).single());
  }
  if (error) throw new Error(`회원 생성 실패: ${error.message}`);
  return data as MemberRow;
}

/** 비밀번호 재설정 — 새 bcrypt 해시로 바꾼다. 해시가 바뀌면 지난 재설정 링크는 모두 무효가 된다 */
export async function setMemberPassword(memberId: string, passwordHash: string): Promise<void> {
  const { error } = await db().from("biz_members").update({ password_hash: passwordHash }).eq("id", memberId);
  if (error) throw new Error(`비밀번호 변경 실패: ${error.message}`);
}

export async function touchMemberLogin(memberId: string): Promise<void> {
  const { error } = await db()
    .from("biz_members")
    .update({ last_login_at: new Date().toISOString() })
    .eq("id", memberId);
  // 로그인 기록은 실패해도 로그인 자체를 막지 않는다
  if (error) console.warn("[members] 마지막 로그인 기록 실패:", error.message);
}

/**
 * 회원 탈퇴 — 회원 행과 딸린 글·댓글을 지운다.
 * 글은 ON DELETE CASCADE 로 함께 지워진다(SQL 마이그레이션). 남의 글은 건드리지 않는다.
 */
export async function deleteMember(memberId: string): Promise<void> {
  const { error } = await db().from("biz_members").delete().eq("id", memberId);
  if (error) throw new Error(`회원 삭제 실패: ${error.message}`);
}
