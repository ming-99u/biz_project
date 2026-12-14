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

/**
 * 봇이 읽어도 되는 **읽기 전용 GET API** (2026-12-14).
 *
 * `Disallow: /api/` 로 전부 막아 두었는데 llms.txt 는 API 로 목록을 받아 가라고 안내했다 —
 * robots 를 지키는 크롤러(대부분)는 그 길을 아예 못 봐 "에이전트 유입" 설계가 스스로 막혔다.
 * robots 는 **더 구체적인(긴) 규칙이 이긴다** — `/api/programs` 를 허용하면 `/api/auth/`·`/api/account`·
 * 게시판 쓰기(`POST /api/community/posts`)는 `Disallow: /api/` 가 그대로 막는다.
 * (robots 는 메서드를 구분하지 않으므로, 쓰기 API 는 경로를 따로 두어 막는 것이 맞다.)
 */
export const ALLOW_API_PATHS = ["/api/programs"] as const;
