/**
 * 지원사업 검색 API — 게시판 글쓰기의 `지원사업` 고르기(후기 쓸 때 어느 공고인지).
 *
 * GET /api/programs?q=운전자금&pageSize=8 → { items: [{ id, name, category, region, provider }] }
 *
 * 공개 정보만 내려간다(공고 이름·분야·지역·기관). 2글자 미만은 빈 목록 —
 * 타이핑마다 전체를 훑지 않게 하고, 게시판 작성 화면도 2글자부터 부른다.
 */
import { NextRequest, NextResponse } from "next/server";
import { filterPrograms, getPrograms } from "@/lib/programs";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const q = (p.get("q") ?? "").trim().slice(0, 60);
  const pageSize = Math.min(Math.max(Number(p.get("pageSize") ?? 8) || 8, 1), 20);
  if (q.length < 2) return NextResponse.json({ items: [] });

  try {
    const all = await getPrograms();
    const items = filterPrograms(all, { q })
      .slice(0, pageSize)
      .map((program) => ({
        id: program.id,
        name: program.name,
        category: program.category,
        region: program.region,
        provider: program.provider,
      }));
    return NextResponse.json({ items });
  } catch (err) {
    console.error("[api/programs GET]", err);
    return NextResponse.json({ items: [] });
  }
}
