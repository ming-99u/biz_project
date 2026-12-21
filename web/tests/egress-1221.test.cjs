// 공유 Supabase 전송량 줄이기 (2026-12-21) — 상세 조회를 한 렌더에 한 번만.
//
// 상세 화면은 generateMetadata 와 본문이 같은 글을 따로 불러, 배포 때 글마다 전 칸 조회(첨부 본문·guide,
// 행당 약 12KB)가 두 번씩 나갔다(Supabase 로그: 빌드 한 번에 372건 × 2). React cache 로 합친다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const web = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(web, "lib/programs.ts"), "utf8");

assert.match(src, /import \{ cache \} from "react";/, "lib/programs.ts 가 React cache 를 가져와야 한다");
assert.match(
  src,
  /export const getProgram = cache\(async \(id: string\)/,
  "getProgram 은 cache 로 감싸야 한다 — 안 그러면 상세 한 쪽에 전 칸 조회가 두 번 나간다",
);
console.log("egress-1221: ok");
