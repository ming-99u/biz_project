# AI 2차 가공 — 피클·Claude(MCP) 공통

새 공고는 **AI 가 쓴 해설이 검사를 통과한 뒤에만 공개**된다(복지모아와 같은 방식).
AI 는 피클(대기열 JSON)이든 Claude(MCP)든 **같은 함수 두 개**를 탄다 — `pipeline/src/biz_data/ai_refine.py`.

| | 가공할 글 받기 | 쓴 결과 저장 |
|---|---|---|
| 코어 | `ai_refine.queue(db)` | `ai_refine.apply(db, payload)` |
| 피클 | `tools/queue/queue.sh pull` (Actions 의 `ai-export` 가 올린 파일) | `tools/queue/queue.sh push` → `ai-apply.yml` 이 `ai-apply` 실행 |
| Claude | MCP `refine_next(limit)` | MCP `refine_save(items, skipped)` |

**고칠 때는 `ai_refine.py` 만 고친다.** 고를 글·규칙·검사·공개 조건을 `cli.py`·`mcp_server.py`·워크플로에 따로 넣지 않는다
(`tests/test_ai_refine.py` 의 `PairTest` 가 지킨다). 그래야 어느 쪽으로 돌려도 결과가 같다.

## 흐름

```
collect.yml (07:40 KST)                                  피클 또는 Claude
  수집 → 규칙 가공(초안) → queue.json(수집분)
  programs.json(공개 스냅샷) = 어제 공개분 + ai-snapshot
apply-refined.yml (collect 뒤 · 08:10)
  DB 반영 — 새 글은 status='pending' (화면에 안 나옴)
  ai-export → pipeline/queue 브랜치                   ─▶ queue.sh pull / MCP refine_next
     pending_refine.json (글·규칙·초안)                     rules·spec 대로 해설 작성
ai-apply.yml (dispatch · 09:30 안전망)                ◀─ queue.sh push / MCP refine_save
  ai_refine.apply: 검사 → 반영 → status=공고 상태(공개)
  last_apply.json (결과)
```

- **상태**: `biz_programs.status` 는 원래 공고 상태(`open`·`soon`·`always`·`unknown`·`closed`)다. 새 글은 `pending`(AI 대기)으로
  들어가고, AI 가 쓴 해설이 통과하면 그 공고의 상태(`pipeline.publish_status` — 상시면 `always`, 아니면 기간으로 계산)로 바뀐다.
  AI 가 올리지 않기로 한 글은 `skipped`(원문이 바뀌면 다시 `pending`). 마감 정리(`expire`)는 이 두 값을 건드리지 않는다.
- **화면이 읽는 두 곳 모두에 문이 있다.**
  - DB: `web/lib/programs.ts` 의 모든 조회가 `status=not.in.(pending,skipped)` 를 건다(`web/tests/ai-gate.test.cjs`).
    `pipeline/sql/006_biz_ai_gate.sql` 을 실행하면 공개 읽기 정책(RLS)에도 같은 조건이 걸린다(공개 키로 REST 를 직접 부르는 길).
  - 스냅샷(`web/data/programs.json` — DB 를 못 읽거나 DB 에 그 글이 없을 때 읽는다): `collect` 는 어제 공개돼 있던 글만 남기고
    새 글을 넣지 않는다. `ai-snapshot`(`ai_refine.snapshot`, collect.yml 의 커밋 직전 단계)이 **DB 에서 공개 중인 글을 모두** 가져와
    채우고(2026-12-09 — 2026-12-09 이전에는 지난 파일 + 대기열만 담아 공개 198건인데 파일은 32건이었다),
    수집분(`queue.json`)에서 AI 가 써서 공개된 글을 더하며, DB 가 숨긴 글은 뺀다. 스냅샷의 AI 해설은 다음 수집이 규칙 해설로 덮어쓰지 않는다.
    파일은 웹 번들에 들어가므로 `ai_refine.trim_snapshot` 이 1.2MB 상한을 넘으면 첨부 본문 → 해설 본문 → 해설 순으로 덜어 낸다(행은 지우지 않는다).
- **가공 순서**(`reason`): `new` 새 글 → `changed` AI 가 쓴 뒤 원문·첨부가 바뀐 글 → `upgrade` 규칙 해설만 있는 기존 공개 글.
  AI 도입 전에 공개된 글은 내리지 않고 `upgrade` 로 차례차례 다시 쓴다. 마감된 글은 대기열에 오르지 않는다.
- **규칙**: `rules` 는 운영자 규칙(`biz_refine_rules` 의 `active` 행) — 부를 때마다 새로 읽으므로 고치면 양쪽에 바로 반영된다.
  행이 없으면 비어 있고, 그때는 `spec`(출력 모양 + 기본 규칙, `ai_refine.SPEC`)만 따른다.
- **AI 가 쓰는 칸**(`AI_KEYS`): `headline` · `attachment_summary` · `limit_text` · `rate_text` · `targets` · `exclusions` ·
  `documents` · `pitfalls` · `guide_text`. 신청기간(`apply_*`)·서식(`forms`)·후기(`reviews`)·근거(`evidence`)·빠진 항목(`missing`)·
  검증 기록(`quality`)은 기계가 채운다 — 보내면 반려된다.
- **검사**: 규칙 가공과 같은 `quality.check`(첨부 200자 이상·headline 8~140자·한도·금리·대상·서류·함정·제외 중 2가지 이상·길이·HTML 금지).
  여기에 **숫자 근거 검사**가 붙는다 — AI 가 쓴 글의 금액(…원)·비율(%)은 AI 가 받은 글(공고 요약·첨부 발췌)이나 초안에 있는
  값이어야 한다(`5,000만원` = `5천만원` 처럼 표기만 다른 것은 같은 값). 확인하지 못한 한도·금리는 비워 두면 화면이 "공고 확인"으로
  보여 준다(CLAUDE.md 4항). 못 미치면 `rejected` 에 이유가 남고 글은 비공개로 남는다.
- **충돌 방지**: 건마다 반영 직전에 DB 를 다시 읽어 `content_hash` 가 그대로일 때만 쓴다. 피클과 Claude 가 같은 글을 써도 먼저 쓴 쪽이 남고,
  그사이 원문이 바뀐 글은 `stale` 로 건너뛴다.
- **규칙 가공(refine.py)의 자리**: AI 가 읽는 초안(`items[].draft`)이다. 규칙 경로(`collect`·`apply-refined`)는 글을 공개로 올리지 못하고,
  AI 가 쓴 해설(`guide.refined_by == "ai"`)을 덮어쓰지 않으며, 공개 전 글 주소를 IndexNow 로 알리지 않는다(공개될 때 `ai_refine.apply` 가 알린다).
- **대기열 파일 두 가지**: `web/data/queue.json` 은 수집분(규칙 경로가 DB 에 넣을 재료, main 에 커밋)이고,
  `pipeline/queue` 브랜치의 `pending_refine.json` 은 DB 상태를 보고 뽑은 AI 가공 대기열이다(main·배포를 건드리지 않는다).

## 피클 쪽 절차

```bash
tools/queue/queue.sh pull      # .queue/pending_refine.json
# rules·spec 을 따라 .queue/refined_ready.json 작성 — id·content_hash 는 받은 값 그대로
tools/queue/queue.sh push      # 올리고 ai-apply.yml 을 깨운다
tools/queue/queue.sh result    # 반영·반려·건너뜀
```

`refined_ready.json`:

```jsonc
{ "items":   [{ "id": "bizinfo:PBLN_000000000128155", "content_hash": "…", "guide": { "headline": "…", "limit_text": "…" } }],
  "skipped": [{ "id": "…", "content_hash": "…", "reason": "소상공인이 받을 수 없는 공고" }] }
```

## Claude(MCP) 쪽 설정

키가 있는 PC 에서 돈다(Claude Desktop `claude_desktop_config.json`).

```json
{ "mcpServers": { "biz-data": {
    "command": "python3", "args": ["-m", "biz_data", "mcp"],
    "env": { "PYTHONPATH": "<저장소>/pipeline/src", "SUPABASE_URL": "…", "SUPABASE_SERVICE_ROLE_KEY": "…",
             "NEXT_PUBLIC_SITE_URL": "https://…" } } } }
```

`pip install -e "pipeline[mcp]"` 로 `mcp` 패키지를 먼저 깐다(수집·CI 에는 필요 없다).
`NEXT_PUBLIC_SITE_URL` 은 새로 공개한 주소를 IndexNow 로 알릴 때만 쓴다(없으면 알림만 건너뛴다).

## 화면에 나오는 때

공개(`status` 가 공고 상태로 바뀜)되면 상세 주소는 요청 때 그려지고(`dynamicParams`), 목록·사이트맵은 다음 배포 때 다시 그려진다
(docs/isr-cache.md — 화면 캐시는 배포 전까지 유지된다).
공개 스냅샷(`programs.json`)에는 다음 수집(collect) 때 들어간다.

## 손으로 확인

```bash
cd pipeline
PYTHONPATH=src python -m biz_data ai-export --limit 5 --out /tmp/q.json     # 키 필요
PYTHONPATH=src python -m biz_data ai-apply --in refined_ready.json --dry-run
PYTHONPATH=src python -m biz_data ai-snapshot --dry-run                     # 스냅샷에 넣고 뺄 건수만
PYTHONPATH=src python -m unittest tests.test_ai_refine
```
