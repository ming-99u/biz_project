import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      // 사장님·금융 화면 — 본문 글자를 조금 크게 (40~60대 사업자 독자)
      fontSize: { xs: ["0.8125rem", { lineHeight: "1.2rem" }], sm: ["0.9375rem", { lineHeight: "1.4rem" }] },
    },
  },
};

export default config;
