// 소셜 로그인 provider 판정(lib/oauth-providers.ts) — 특히 Google 환경변수 별칭.
// GOOGLE_OAUTH_CLIENT_ID/SECRET(네 모아 사이트 공통 이름) 우선,
// GOOGLE_CLIENT_ID/SECRET(기존 이름) 폴백. 화면 버튼·약관 문구·NextAuth 설정이
// 모두 이 판정을 공유하므로, 여기서 어긋나면 버튼만 뜨고 로그인은 안 되는 일이 생긴다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("./_load.cjs");

const oauth = load("oauth-providers");

const KEYS = [
  "KAKAO_CLIENT_ID", "KAKAO_CLIENT_SECRET",
  "NAVER_CLIENT_ID", "NAVER_CLIENT_SECRET",
  "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET",
  "GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET",
];
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
function setEnv(vars) {
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, vars);
}

try {
  // ── 아무 키도 없음: 전부 꺼짐 (Google 은 화면에서 '준비 중'으로만 보인다) ──
  setEnv({});
  assert.deepEqual(oauth.enabledProviders(), []);
  assert.equal(oauth.enabledProviderNames(), "");
  assert.equal(oauth.providerCredentials("google"), null);

  // ── 기존 이름만: 종전대로 켜진다 ──
  setEnv({ GOOGLE_CLIENT_ID: "legacy-id", GOOGLE_CLIENT_SECRET: "legacy-secret" });
  assert.deepEqual(oauth.enabledProviders(), ["google"]);
  assert.deepEqual(oauth.providerCredentials("google"), {
    clientId: "legacy-id",
    clientSecret: "legacy-secret",
  });
  assert.equal(oauth.enabledProviderNames(), "구글");

  // ── 공통 이름(별칭)만: 켜진다 ──
  setEnv({ GOOGLE_OAUTH_CLIENT_ID: "alias-id", GOOGLE_OAUTH_CLIENT_SECRET: "alias-secret" });
  assert.deepEqual(oauth.enabledProviders(), ["google"]);
  assert.deepEqual(oauth.providerCredentials("google"), {
    clientId: "alias-id",
    clientSecret: "alias-secret",
  });

  // ── 둘 다 있으면 공통 이름이 이긴다 ──
  setEnv({
    GOOGLE_OAUTH_CLIENT_ID: "alias-id",
    GOOGLE_OAUTH_CLIENT_SECRET: "alias-secret",
    GOOGLE_CLIENT_ID: "legacy-id",
    GOOGLE_CLIENT_SECRET: "legacy-secret",
  });
  assert.deepEqual(oauth.providerCredentials("google"), {
    clientId: "alias-id",
    clientSecret: "alias-secret",
  });

  // ── 이름이 섞여 있어도 각각 폴백한다 ──
  setEnv({ GOOGLE_OAUTH_CLIENT_ID: "alias-id", GOOGLE_CLIENT_SECRET: "legacy-secret" });
  assert.deepEqual(oauth.enabledProviders(), ["google"]);
  assert.deepEqual(oauth.providerCredentials("google"), {
    clientId: "alias-id",
    clientSecret: "legacy-secret",
  });
  setEnv({ GOOGLE_CLIENT_ID: "legacy-id", GOOGLE_OAUTH_CLIENT_SECRET: "alias-secret" });
  assert.deepEqual(oauth.providerCredentials("google"), {
    clientId: "legacy-id",
    clientSecret: "alias-secret",
  });

  // ── 한쪽만 있으면 꺼짐 (눌러봐야 에러 나는 버튼을 켜지 않는다) ──
  for (const vars of [
    { GOOGLE_OAUTH_CLIENT_ID: "alias-id" },
    { GOOGLE_OAUTH_CLIENT_SECRET: "alias-secret" },
    { GOOGLE_CLIENT_ID: "legacy-id" },
    { GOOGLE_CLIENT_SECRET: "legacy-secret" },
    { GOOGLE_OAUTH_CLIENT_ID: "alias-id", GOOGLE_CLIENT_ID: "legacy-id" },
  ]) {
    setEnv(vars);
    assert.deepEqual(oauth.enabledProviders(), [], JSON.stringify(vars));
    assert.equal(oauth.providerCredentials("google"), null);
  }

  // ── 공백만 있는 값은 없는 것으로 본다 ──
  setEnv({ GOOGLE_OAUTH_CLIENT_ID: "  ", GOOGLE_OAUTH_CLIENT_SECRET: "alias-secret" });
  assert.deepEqual(oauth.enabledProviders(), []);
  // 공백인 공통 이름은 기존 이름으로 폴백한다
  setEnv({
    GOOGLE_OAUTH_CLIENT_ID: "  ",
    GOOGLE_OAUTH_CLIENT_SECRET: "alias-secret",
    GOOGLE_CLIENT_ID: "legacy-id",
  });
  assert.deepEqual(oauth.providerCredentials("google"), {
    clientId: "legacy-id",
    clientSecret: "alias-secret",
  });

  // ── 카카오·네이버는 종전 이름 그대로, 순서도 그대로 ──
  setEnv({
    KAKAO_CLIENT_ID: "k-id", KAKAO_CLIENT_SECRET: "k-secret",
    NAVER_CLIENT_ID: "n-id", NAVER_CLIENT_SECRET: "n-secret",
    GOOGLE_OAUTH_CLIENT_ID: "alias-id", GOOGLE_OAUTH_CLIENT_SECRET: "alias-secret",
  });
  assert.deepEqual(oauth.enabledProviders(), ["kakao", "naver", "google"]);
  assert.equal(oauth.enabledProviderNames(), "카카오·네이버·구글");
  assert.deepEqual(oauth.providerCredentials("kakao"), { clientId: "k-id", clientSecret: "k-secret" });
} finally {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
}

// ── 배선 확인: NextAuth 와 화면이 같은 판정을 쓰는지 ──────────────────────
// auth.ts 가 process.env.GOOGLE_* 를 직접 읽으면 별칭으로 켠 버튼이
// 실제 provider 없이 떠서 로그인만 실패한다.
const authSrc = fs.readFileSync(path.join(__dirname, "..", "lib", "auth.ts"), "utf8");
assert.ok(authSrc.includes('providerCredentials("google")'), "auth.ts 는 providerCredentials 로 Google 키를 읽어야 한다");
assert.ok(!/process\.env\.GOOGLE_/.test(authSrc), "auth.ts 가 GOOGLE_* 를 직접 읽으면 별칭이 빠진다");
assert.ok(authSrc.includes("Google(googleCredentials)"), "NextAuth Google provider 에 판정된 키를 넘겨야 한다");

// Google 미설정 시 로그인·가입 화면(SocialButtons)에 비활성 '준비 중' 표시
const buttonsSrc = fs.readFileSync(
  path.join(__dirname, "..", "components", "SocialButtons.tsx"),
  "utf8",
);
assert.ok(buttonsSrc.includes("Google 로그인 준비 중"), "Google 미설정 시 '준비 중' 표시가 있어야 한다");
assert.ok(buttonsSrc.includes("disabled"), "'준비 중' 버튼은 비활성이어야 한다");
assert.ok(
  buttonsSrc.includes('!enabled.includes("google")'),
  "'준비 중'은 Google 이 꺼져 있을 때만 보여야 한다",
);

console.log("oauth-providers.test.cjs ok");
