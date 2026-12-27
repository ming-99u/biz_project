/**
 * 소셜 로그인 provider 정의
 *
 * 서버(auth.ts)와 클라이언트(로그인·가입 화면)가 같은 목록을 봐야 하므로
 * "무엇이 켜져 있는지"를 여기 한곳에서 정한다.
 *
 * 키가 설정되지 않은 provider 는 눌러봐야 에러만 나므로 활성 버튼을 보여주지 않는다.
 * 다만 Google 은 네 모아 사이트 공통 로그인이라, 키가 없을 때도
 * 로그인 화면에 비활성 "준비 중" 버튼으로 자리만 알려 준다(SocialButtons).
 */
export type ProviderId = "kakao" | "naver" | "google";

export interface ProviderMeta {
  id: ProviderId;
  label: string;
  /** 산문에 쓰는 짧은 이름 — 약관·개인정보처리방침이 쓴다 */
  short: string;
  /** 브랜드 가이드상 지정된 배경·글자색 */
  bg: string;
  fg: string;
  border?: string;
}

export const PROVIDER_META: Record<ProviderId, ProviderMeta> = {
  // 국내 사용자 기준 전환율이 가장 높아 맨 위에 둔다
  kakao: { id: "kakao", label: "카카오로 3초 만에 시작", short: "카카오", bg: "#FEE500", fg: "#191600" },
  naver: { id: "naver", label: "네이버로 시작하기", short: "네이버", bg: "#03C75A", fg: "#FFFFFF" },
  google: {
    id: "google",
    label: "Google로 시작하기",
    short: "구글",
    bg: "#FFFFFF",
    fg: "#1F1F1F",
    border: "var(--border-strong)",
  },
};

/** 화면에 노출할 순서 */
export const PROVIDER_ORDER: ProviderId[] = ["kakao", "naver", "google"];

export interface ProviderCredentials {
  clientId: string;
  clientSecret: string;
}

/** 공백만 있는 값은 설정되지 않은 것으로 본다 */
function envValue(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

/**
 * provider 의 클라이언트 키 쌍. 둘 중 하나라도 없으면 null(꺼짐).
 *
 * Google 은 네 모아 사이트 공통 이름인 GOOGLE_OAUTH_CLIENT_ID/SECRET 을 먼저 보고,
 * 기존 GOOGLE_CLIENT_ID/SECRET 을 폴백으로 받는다 — 어느 이름으로 시크릿을 넣어도
 * 켜지고, 둘 다 있으면 공통 이름이 이긴다. id·secret 은 이름이 섞여 있어도
 * (예: GOOGLE_OAUTH_CLIENT_ID + GOOGLE_CLIENT_SECRET) 각각 폴백한다.
 *
 * 서버 전용: 반환값에 secret 이 들어 있으므로 클라이언트 컴포넌트에서 부르지 않는다.
 */
export function providerCredentials(id: ProviderId): ProviderCredentials | null {
  const key = id.toUpperCase();
  const clientId =
    (id === "google" ? envValue("GOOGLE_OAUTH_CLIENT_ID") : undefined) ??
    envValue(`${key}_CLIENT_ID`);
  const clientSecret =
    (id === "google" ? envValue("GOOGLE_OAUTH_CLIENT_SECRET") : undefined) ??
    envValue(`${key}_CLIENT_SECRET`);
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

/** 키가 둘 다 있어야 그 provider 를 켠다 */
function configured(id: ProviderId): boolean {
  return providerCredentials(id) !== null;
}

/**
 * 지금 실제로 쓸 수 있는 소셜 로그인.
 *
 * 로그인·가입 화면의 버튼만이 아니라 **약관·개인정보처리방침의 문구도 이 결과를 따른다** —
 * 키 없이 "카카오·네이버·구글로 가입" 이라고 적어 두면 공개된 법적 문서가 사실과 달라진다.
 * 서버 전용(process.env 의 비공개 키를 본다): 서버 컴포넌트·라우트에서만 부른다.
 */
export function enabledProviders(): ProviderId[] {
  return PROVIDER_ORDER.filter(configured);
}

/** "카카오·네이버·구글" — 켜진 것만. 없으면 빈 문자열 */
export function enabledProviderNames(): string {
  return enabledProviders().map((id) => PROVIDER_META[id].short).join("·");
}
