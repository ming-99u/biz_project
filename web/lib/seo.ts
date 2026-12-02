/**
 * 검색·AI 크롤러 정책 — `app/robots.ts` 와 `app/llms.txt/route.ts` 가 함께 쓴다.
 *
 * 2026-12-02: 에이전트(ChatGPT Search·Claude·Perplexity)가 답변에 우리 링크를 다는 것이
 * 주 유입 경로가 됐다. robots.txt 에 봇 이름을 하나씩 적어 두면
 *  - 크롤러가 "이 사이트는 우리를 허용했다"를 명시적으로 확인하고
 *  - 나중에 특정 봇만 막고 싶을 때 목록만 고치면 된다.
 *
 * 주의: Google-Extended 는 Gemini 학습용 표시이고 검색 노출과는 별개다. 학습까지 허용한다는
 * 뜻이므로 사용자가 바꾸길 원하면 이 목록에서 빼면 된다(검색 노출은 그대로).
 */
export const AI_CRAWLERS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "Claude-User",
  "PerplexityBot",
  "Perplexity-User",
  "Google-Extended",
  "Applebot-Extended",
] as const;

/** 색인하지 않을 경로 — 개인·운영 화면과 API. (서식 다운로드는 페이지 메타에서 noindex) */
export const DISALLOW_PATTERNS = ["/api/", "/mypage", "/admin", "/auth/"] as const;
