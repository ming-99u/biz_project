// AI 가 쓴 뒤에만 공개 — DB 를 읽는 모든 조회가 pending·skipped 공고를 빼는지(docs/ai-refine.md).
// 새 공고는 status='pending' 으로 들어온다. 조회 하나라도 이 조건을 빠뜨리면 AI 가 쓰기 전 글이 화면에 나온다.
const assert = require("node:assert/strict");

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.example.test";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";

const asked = [];
global.fetch = async (url) => {
  asked.push(decodeURIComponent(String(url)));
  return { ok: true, json: async () => [] };
};

const { load } = require("./_load.cjs");
const programs = load("programs");

(async () => {
  await programs.getPrograms(); // 목록(접수 중 + 마감) — DB 가 비면 스냅샷으로 떨어진다
  // 스냅샷에 없는 id — DB 조회 두 번(id · source_id) 뒤 undefined
  assert.equal(await programs.getProgram("bizinfo:PBLN_NOT_IN_SNAPSHOT"), undefined);

  assert.equal(asked.length, 4, `DB 조회는 목록 2번 + 상세 2번이어야 한다 (${asked.length}번)`);
  for (const url of asked) {
    assert.ok(url.includes("/rest/v1/biz_programs?"), url);
    assert.ok(url.includes("status=not.in.(pending,skipped)"), `pending·skipped 를 빼지 않는 조회: ${url}`);
  }
  console.log("ai-gate.test.cjs 통과");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
