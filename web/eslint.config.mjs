import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// ESLint 9 flat config — Next.js 16 은 `next lint` 를 걷어냈으므로 `eslint .` 로 검사한다.
const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,

  {
    rules: {
      // react-hooks v7 의 새 규칙. 이 앱은 주소·props 를 화면 상태로 옮기는 패턴을 그대로 쓰므로 끈다.
      "react-hooks/set-state-in-effect": "off",
    },
  },

  // Tailwind 설정은 CommonJS 플러그인을 require 로 불러온다.
  {
    files: ["tailwind.config.ts"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },

  // tests/*.test.cjs 는 Node 로 바로 돌리는 CommonJS 스크립트 — require() 를 허용한다.
  {
    files: ["tests/**/*.cjs"],
    languageOptions: { sourceType: "commonjs" },
    rules: {
      "@typescript-eslint/no-require-imports": "off",
      "@typescript-eslint/no-unused-expressions": "off",
      // _load.cjs 는 module.exports 를 직접 다루는 작은 트랜스파일러 도우미다
      "@next/next/no-assign-module-variable": "off",
    },
  },

  globalIgnores([
    ".next/**",
    ".next-*/**",
    "node_modules/**",
    "out/**",
    ".open-next/**",
    ".wrangler/**",
    "build/**",
    "public/sw.js",
    "next-env.d.ts",
    // astryx theme editor 가 생성하는 파일 — 손으로 고치지 않는다
    "themes/**",
    "src/themes/**",
    "astryx-themes.ts",
  ]),
]);

export default eslintConfig;
