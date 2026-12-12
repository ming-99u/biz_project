// Supabase 전송량(egress) 줄이기 — 목록 조회에서 해설 전문을 받지 않는다 (2026-12-12).
//
// 왜: Supabase Egress 가 6.8GB/5GB 를 넘겼고, biz_programs 는 행당 14KB 로 그 중심이 guide(해설 JSON)였다.
// 목록은 카드·사이트맵·추천이 보는 다섯 칸(headline·limit_text·documents·forms·generated_at)만 JSON 경로로
// 꺼내 받고, guide 전문이 필요한 상세는 getProgram() 이 따로 읽는다. 여기서 지키는 것:
//  1) 목록 select 에 `guide` 전문이 없고 `guide->>limit_text` 등 다섯 칸이 들어 있다.
//  2) 꺼낸 칸이 화면이 보는 모양(`guide.limit_text`·`guide.documents`·`guide.forms`·`guide.generated_at`)으로 돌아온다.
//  3) JSON 경로를 못 쓰는 DB(HTTP 오류)에서는 예전처럼 guide 전문 목록으로 물러선다.
//  4) 사이트맵·RSS·llms.txt 와 공개 검색 API 에 캐시가 붙어 있다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.example.test";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";

const asked = [];
let reply = () => [];
global.fetch = async (url) => {
  asked.push(decodeURIComponent(String(url)));
  return { ok: true, json: async () => reply(decodeURIComponent(String(url))) };
};

const { load } = require("./_load.cjs");
const programs = load("programs");

const ROW = {
  id: "p-1",
  source: "bizinfo",
  source_id: "127845",
  name: "2026년 혁신성장촉진자금",
  url: "https://www.bizinfo.go.kr/x",
  category: "금융",
  subcategory: "정책자금",
  region: "전국",
  provider: "중소벤처기업부",
  agency: "중소벤처기업진흥공단",
  contact: "",
  target: "소상공인",
  summary: "운전자금",
  apply_method: "온라인",
  apply_start: null,
  apply_end: null,
  status: "always",
  views: 12,
  hashtags: [],
  attachments: [],
  updated_at: "2026-12-11",
  attachment_summary: null,
  limit_text: "",
  rate_text: null,
  exclusions: [],
  documents: [],
  pitfalls: [],
  // JSON 경로로 꺼낸 해설 조각 (PostgREST select=alias:guide->>key)
  headline: "한도 5억",
  limit: "5억원 이내",
  doc_docs: ["사업자등록증"],
  doc_forms: [{ name: "신청서.hwp", url: "https://www.bizinfo.go.kr/f/1.hwp" }],
  doc_generated_at: "2026-12-10",
};

(async () => {
  // ── 1) 목록 select — guide 전문이 아니라 다섯 칸 ──
  reply = () => [ROW];
  const list = await programs.getPrograms();
  const listQ = asked.join("\n");
  assert.ok(!/(^|,|%2C)guide(s*=|,)/.test(listQ.replace(/ /g, "")), `목록 select 에 guide 전문이 남아 있다: ${listQ}`);
  assert.ok(!/select=[^&]*[,%2C]guide(&|,)/.test(listQ), `목록 select 에 guide 전문이 남아 있다: ${listQ}`);
  assert.ok(listQ.includes("guide->>limit_text"), "목록은 guide.limit_text 를 JSON 경로로 꺼내야 한다");
  assert.ok(listQ.includes("guide->documents"), "목록은 guide.documents 를 JSON 경로로 꺼내야 한다");
  assert.ok(listQ.includes("guide->forms"), "서식 안내를 미리 그리려면 guide.forms 가 필요하다");
  assert.ok(listQ.includes("guide->>generated_at"), "사이트맵 lastmod 는 guide.generated_at 을 쓴다");

  // ── 2) 꺼낸 조각이 화면이 보는 모양으로 돌아온다 ──
  const one = list.find((p) => p.id === "p-1");
  assert.ok(one, "목록에 공고가 없다");
  assert.equal(one.guide.limit_text, "5억원 이내", "카드 한도는 guide.limit_text 로 보인다");
  assert.equal(one.guide.documents.length, 1, "카드 `서류` 배지는 guide.documents 를 본다");
  assert.ok(/사업자등록증/.test(one.guide.documents[0]), "서류 이름이 그대로 전달된다");
  assert.equal(one.guide.forms[0].name, "신청서.hwp", "서식 목록은 guide.forms 로 이어진다");
  assert.equal(one.guide.headline, "한도 5억");
  assert.equal(programs.updatedOn(one, one.guide), "2026-12-11", "최종 수정일은 원문 수정일·해설 생성일 중 최근");
  // 화면 함수들도 같은 값을 본다
  assert.ok(programs.guideOf(one)?.limit_text, "guideOf 가 해설을 찾아야 카드·서식 화면이 그려진다");
  assert.equal(programs.guideOf(one).forms[0].name, "신청서.hwp");

  // ── 3) JSON 경로를 못 쓰는 DB 면 예전 select(guide 전문)로 물러선다 ──
  asked.length = 0;
  global.fetch = async (url) => {
    asked.push(decodeURIComponent(String(url)));
    if (decodeURIComponent(String(url)).includes("guide->")) return { ok: false, json: async () => ({}) };
    return { ok: true, json: async () => [{ ...ROW, guide: { limit_text: "전문", documents: ["사업자등록증"] } }] };
  };
  const fallback = await programs.getPrograms();
  assert.ok(asked.some((u) => /select=[^&]*[,%2C]guide(&|$)/.test(u)), "폴백은 guide 전문 select 로 다시 읽어야 한다");
  assert.equal(fallback.find((p) => p.id === "p-1").guide.limit_text, "전문", "폴백 목록도 해설을 그대로 보여 준다");

  // ── 4) 캐시 — 사이트맵·RSS·llms.txt 와 공개 검색 API ──
  const web = path.join(__dirname, "..");
  const cfg = require(path.join(web, "next.config.js"));
  const rules = await cfg.headers();
  const bySource = new Map(rules.map((r) => [r.source, r.headers]));
  for (const source of ["/sitemap.xml", "/rss.xml", "/llms.txt"]) {
    const headers = bySource.get(source);
    assert.ok(headers, `${source} 에 캐시 머리표가 없다`);
    const cache = headers.find((h) => h.key === "Cache-Control");
    assert.ok(cache, `${source} Cache-Control 이 없다`);
    assert.ok(/s-maxage=(\d+)/.test(cache.value) && Number(cache.value.match(/s-maxage=(\d+)/)[1]) >= 3600, `${source} 캐시가 짧다: ${cache.value}`);
  }
  const api = fs.readFileSync(path.join(web, "app/api/programs/route.ts"), "utf8");
  assert.ok(/s-maxage=3600/.test(api), "/api/programs 성공 응답에 s-maxage=3600 이 필요하다");
  assert.ok(/no-store/.test(api), "429·2글자 미만 응답은 저장하면 안 된다(no-store)");

  console.log("Egress cache checks passed (biz)");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
