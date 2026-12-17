/**
 * 상세 화면만 쓰는 값 — **카드 목록을 만들지 않는다**(2026-12-17).
 *
 * 왜 나누나
 *  `lib/program-list.ts` 는 목록에 쓰는 카드 302장과 API 줄을 시작할 때 만든다(로컬 실측: JSON 읽기 30ms +
 *  카드 다듬기 34ms + 정렬 7ms). 상세 화면은 그중 **유사 공고 후보**(원본 행)와 **아는 id 목록**만 필요한다.
 *  같은 모듈에서 함께 내보내면 상세 라우트의 Worker 시동도 카드 302장을 만드는 비용을 같이 낸다.
 *  그래서 두 값을 여기로 옮겨 상세는 스냅샷만 읽고 끝나게 한다(`app/programs/[id]/page.tsx`).
 *
 * 두 값은 목록과 같은 규칙을 쓴다 — 소상공인 무관 공고는 후보에서도 빼고(2026-12-04),
 * 아는 id 는 스냅샷 전체(마감·무관 공고 포함)다(404 판정은 화면에 나가는 글 전체를 알아야 한다).
 */
import seed from "@/data/programs.json";
import { isOffTopic } from "./program-filter";
import type { Program } from "./programs";

/**
 * 유사 공고 후보(lib/related.ts `pickRelated`) — 소상공인 무관 공고만 빼고 원본 행을 그대로 둔다.
 * 점수제가 다시 정렬하므로 정렬은 필요 없고, 상세·서식 화면이 그릴 때마다 DB 337행을 읽지 않게 한다.
 */
export const RELATED_POOL: Program[] = (seed as Program[]).filter((program) => !isOffTopic(program));

/**
 * 스냅샷에 들어 있는 모든 공고 id(원문 id 포함) — 상세 화면이 **없는 주소를 빨리 404** 로 돌려보내는 데 쓴다.
 *
 * 예전에는 봇이 임의의 주소(`/programs/bizinfo:PBLN_…9999`)를 훑으면 매번 DB 를 두 번 조회하고 화면을 끝까지
 * 그리려 했다(실측 0.29~2.16s wall, Workers CPU 위험). 배포는 스냅샷을 DB 공개분과 맞춘 뒤(`ai-snapshot`) 일어나므로
 * 스냅샷에 없는 id 는 화면에 나가는 글도 아니다 — DB 만 확인하지 않고 여기서 끝낸다.
 */
export const KNOWN_IDS: ReadonlySet<string> = new Set(
  (seed as Program[]).flatMap((program) => [String(program.id ?? ""), String(program.source_id ?? "")]).filter(Boolean),
);
