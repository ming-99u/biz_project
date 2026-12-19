# AI 2차 가공 — 피클·Claude(MCP) 공통

새 공고는 **AI 가 쓴 해설이 검사를 통과한 뒤에만 공개**된다(복지모아와 같은 방식).
AI 는 피클(대기열 JSON)이든 Claude(MCP)든 **같은 함수**를 탄다 — `pipeline/src/biz_data/ai_refine.py`.

| | 가공할 글 받기 | 원문 조각 받기 | 쓴 결과 저장 |
|---|---|---|---|
| 코어 | `ai_refine.queue(db)` | `ai_refine.source_part(db, id, n)` | `ai_refine.apply(db, payload)` |
| 피클 | `tools/queue/queue.sh pull` (Actions 의 `ai-export` 가 올린 파일) | 파일에 모든 조각이 들어 있다 | `tools/queue/queue.sh push` → `ai-apply.yml` 이 `ai-apply` 실행 |
| Claude | MCP `refine_next(limit, budget_chars)` | MCP `refine_source(id, part)` | MCP `refine_save(items, skipped)` |

**고칠 때는 `ai_refine.py` 만 고친다.** 고를 글·규칙·검사·공개 조건을 `cli.py`·`mcp_server.py`·워크플로에 따로 넣지 않는다
(`tests/test_ai_refine.py` 의 `PairTest` 가 지킨다). 그래야 어느 쪽으로 돌려도 결과가 같다.

## 흐름

```
collect.yml (07:15 KST)                                  피클 또는 Claude
  수집 → 규칙 가공(초안) → queue.json(수집분)
  programs.json(공개 스냅샷) = 어제 공개분 + ai-snapshot
apply-refined.yml (collect 뒤 · 08:10)
  DB 반영 — 새 글은 status='pending' (화면에 안 나옴)
  ai-export → pipeline/queue 브랜치                   ─▶ queue.sh pull / MCP refine_next
     pending_refine.json (글·규칙·초안)                     rules·spec 대로 해설 작성
ai-apply.yml (dispatch · 09:30 안전망)                ◀─ queue.sh push / MCP refine_save
  ai_refine.apply: 확인표 → 검사 → 반영 → status=공고 상태(공개)
  last_apply.json (결과)
  ai-export → 다음 묶음 (pending_refine.json)          ─▶ 다시 queue.sh pull
```

## 원문은 전문을, 조각으로, 끝까지 (2026-12-08)

AI 는 발췌가 아니라 **공고문 전문**(첨부에서 뽑은 글자 전부)을 읽고 쓴다. 화면(해설 칸·길이 한도·발췌)은 그대로다.

- **전문이 있는 곳**: `biz_program_sources`(DB 전용, `pipeline/sql/007_biz_program_sources.sql`). `biz_programs.attachment_text` 와
  스냅샷(`web/data/*.json`)은 지금처럼 발췌(1,500자)다 — 스냅샷은 git 에 커밋되기 때문이다.
  `collect --sources-out` 이 그날 읽은 전문을 커밋하지 않는 파일로 내보내고 `sources-apply` 가 표에 넣는다(collect.yml).
  수집은 읽을 수 있는 첨부를 전부 읽는다(공고당 12개까지, 같은 문서의 hwp·pdf 는 하나만). 글자는 자르지 않고 폭주 방지 상한
  (파일당 300,000자·공고당 600,000자)만 둔다 — 걸리면 그 파일 meta 에 `truncated: true`.
  규칙 초안(`refine.build_guide`)은 예전처럼 앞 8,000자(`models.RULE_CHARS`)만 본다.
- **조각**(`source.py`): 전문을 줄 경계에서 15,000자 이하로 끊는다. 대기열 항목에는 `attachment_text` 대신
  ```jsonc
  "source": {"chars": 118234, "parts": 8, "files": [{"name": "공고문.hwp", "chars": 90211, "ok": true}], "truncated": false},
  "source_parts": [{"n": 1, "receipt": "ab12…", "text": "…"}, {"n": 2, "receipt": "…", "text": "…"}, …]
  ```
  가 온다. 전문이 표에 없는 글(007 실행 전·아직 리필 전인 새 글)은 발췌가 조각 하나로 온다.
- **확인표**(`receipt`): 조각 본문을 받아야만 알 수 있는 값이다. AI 는 읽은 조각의 확인표를 **1번부터 순서대로 전부**
  `receipts` 에 넣어 돌려준다. `apply` 가 지금 DB 전문으로 다시 계산해 맞춰 보고, 하나라도 빠지거나 순서가 다르면
  `원문을 끝까지 읽지 않음 (확인표 a/b)` 로 반려한다. 받은 뒤 전문이 바뀐 글도 같은 반려가 난다 — 다음 묶음에서 새 조각으로 다시 온다.
  조각이 없는 글(첨부 본문 없음)과 `skipped` 는 확인표가 필요 없다.
- **글자 수 예산**: 한 묶음은 우선순위대로 담다가 원문 글자 합이 `budget_chars`(기본 300,000)를 넘으면 멈춘다. 긴 공고는
  한 건만 나오고(최소 1건), 짧은 공고는 여러 건이 나온다. `--limit`(건수 상한 20)은 그대로다.
  줄이거나 늘릴 때: Actions 변수 `AI_BUDGET_CHARS`(apply-refined.yml·ai-apply.yml) · `ai-export --budget-chars` ·
  MCP `refine_next(budget_chars=…)`.
- **MCP 응답 크기**: `refine_next` 는 응답 전체에서 앞 20,000자(`INLINE_CHARS`)까지만 조각 본문을 싣고 나머지는 `{"n": k}` 만
  보낸다. `refine_source(id, k)` 로 하나씩 받아 끝까지 읽는다(확인표는 본문과 함께만 나간다). 파일 경로와 조각·확인표가 같다.
- **검사도 전문 기준**: 숫자 근거 검사는 전문에 있는 금액·비율을 근거로 인정하고, 발췌 검사·첨부 글자 수도 전문으로 본다.

### 나눠 도는 리필 — 예전 글을 전문으로 다시 쓰기

한 번에 다 돌리지 않는다. 두 단계 모두 **한 번에 정해진 만큼만** 쓰고 멈추고, 상태는 DB 에 남아 다음 실행이 이어서 한다.

1. **전문 다시 채우기** — `source-refill --limit 10 --budget 240`(collect.yml 이 매일 한 번, 입력 `refill` 로 건수 조절).
   대상은 마감 전인 대기·공개 글 가운데 전문이 안 채워진 글(전문 표에 행이 없고 첨부가 있는 글)이고, 대기(pending) 먼저 →
   조회수 순이다. 수집과 같은 함수(`enrich`)로 **저장된 첨부 주소만** 받는다 — 기업마당 API 는 부르지 않는다
   (링크가 만료됐으면 공고 상세 페이지를 한 번 읽어 새 링크를 찾는다). 못 읽은 파일은 **3번까지 다시 시도**한다
   (`ai_refine.REFILL_TRIES`) — 그 전에는 meta 에 `ok: false`·`warning`·`tries` 만 남겨 다음 실행이 다시 고르고(아직 시도하지 않은
   글 뒤로 간다), 3번째에 `full: true, ok: false` 로 굳혀 다시 고르지 않는다. 굳힌 글은 AI 가 발췌로 쓴다.
   결과로 `filled`·`failed`(이번에 못 읽은 글)·`remaining`(아직 안 채워진 글)을 찍는다. `--dry-run` 은 대상만 보여 준다.
2. **AI 다시 쓰기** — 대기열이 곧 리필 계획이다. 이미 공개된 글(`changed`·`upgrade`)은 **전문이 채워진 뒤에만** 대기열에 오른다
   (잘린 원문으로 AI 를 돌리지 않는다. 새 글 `new` 는 그대로). AI 가 쓴 글도 전문이 채워지면 `changed` 로 다시 온다 —
   AI 가 읽은 전문의 지문을 `guide.source_hash` 에 남기고 지금 전문과 비교한다. 반영된 글은 대기열에서 빠지고,
   `ai-apply.yml` 이 반영 직후 다음 묶음을 내보낸다. `counts.source_pending` 은 전문을 기다리는 공개 글 수다.

마감·삭제된 공고의 전문은 매일 마감 처리(`expire`) 때 같이 지운다(`biz_prune_program_sources`).

- **상태**: `biz_programs.status` 는 원래 공고 상태(`open`·`upcoming`·`soon`·`always`·`unknown`·`closed`)다.
  `upcoming` 은 시작일이 아직 오지 않은 공고다(2026-12-17 — 그 전에는 `unknown` 이라 스냅샷을 줄일 때 해설이 먼저 지워졌다). 새 글은 `pending`(AI 대기)으로
  들어가고, AI 가 쓴 해설이 통과하면 그 공고의 상태(`pipeline.publish_status` — 상시면 `always`, 아니면 기간으로 계산)로 바뀐다.
  AI 가 올리지 않기로 한 글은 `skipped`(원문이 바뀌면 다시 `pending`). 마감 정리(`expire`)는 이 두 값을 건드리지 않는다.
- **화면이 읽는 두 곳 모두에 문이 있다.**
  - DB: `web/lib/programs.ts` 의 모든 조회가 `status=not.in.(pending,skipped)` 를 건다(`web/tests/ai-gate.test.cjs`).
    `pipeline/sql/006_biz_ai_gate.sql` 을 실행하면 공개 읽기 정책(RLS)에도 같은 조건이 걸린다(공개 키로 REST 를 직접 부르는 길).
  - 스냅샷(`web/data/programs.json` — DB 를 못 읽거나 DB 에 그 글이 없을 때 읽는다): `collect` 는 어제 공개돼 있던 글만 남기고
    새 글을 넣지 않는다. `ai-snapshot`(`ai_refine.snapshot`, collect.yml 의 커밋 직전 단계)이 **DB 에서 공개 중인 글을 모두** 가져와
    채우고(2026-12-09 — 2026-12-09 이전에는 지난 파일 + 대기열만 담아 공개 198건인데 파일은 32건이었다),
    수집분(`queue.json`)에서 AI 가 써서 공개된 글을 더하며, DB 가 숨긴 글은 뺀다. 스냅샷의 AI 해설은 다음 수집이 규칙 해설로 덮어쓰지 않는다.
    파일은 웹 번들에 들어가므로 `ai_refine.trim_snapshot` 이 2.25MB 상한(`SNAPSHOT_BUDGET_BYTES`, 2026-12-19 상향)을 넘으면 첨부 본문을 먼저 빼고, 그래도 넘치면 마감된 글의 해설 본문 → 마감 글 부가 칸 → guide 와 겹치는 중복 부가 칸 → 기간 미상 → 곧 마감·상시 → 접수 중 순으로 해설 본문·해설을 덜어 낸다(행은 지우지 않는다, 2026-12-13·12-19).
- **가공 순서**(`reason`): `new` 새 글 → `changed` AI 가 쓴 뒤 원문·첨부·전문이 바뀐 글 → `upgrade` 규칙 해설만 있는 기존 공개 글.
  AI 도입 전에 공개된 글은 내리지 않고 `upgrade` 로 차례차례 다시 쓴다. 마감된 글은 대기열에 오르지 않는다.
- **규칙**: `rules` 는 운영자 규칙(`biz_refine_rules` 의 `active` 행) — 부를 때마다 새로 읽으므로 고치면 양쪽에 바로 반영된다.
  행이 없으면 비어 있고, 그때는 `spec`(출력 모양 + 기본 규칙, `ai_refine.SPEC`)만 따른다.
- **AI 가 쓰는 칸**(`AI_KEYS`): `headline` · `attachment_summary` · `limit_text` · `rate_text` · `targets` · `exclusions` ·
  `documents` · `pitfalls` · `guide_text`. 신청기간(`apply_*`)·서식(`forms`)·후기(`reviews`)·근거(`evidence`)·빠진 항목(`missing`)·
  검증 기록(`quality`)은 기계가 채운다 — 보내면 반려된다.
- **검사**: 규칙 가공과 같은 `quality.check`(첨부 200자 이상·headline 8~140자·한도·금리·대상·서류·함정·제외 중 2가지 이상·길이·HTML 금지).
  여기에 **숫자 근거 검사**가 붙는다 — AI 가 쓴 글의 금액(…원)·비율(%)은 AI 가 받은 글(공고 요약·원문 조각)이나 초안에 있는
  값이어야 한다(`5,000만원` = `5천만원` 처럼 표기만 다른 것은 같은 값). 표(`|`) 행의 셀 숫자도 근거다 —
  머리줄이 밝힌 단위(`지원금액(1인당/원)`·`(단위: 만원)`)를 붙여 읽는다(2026-12-12). 단, **총사업비·전체 사업 규모**로
  보이는 금액은 `limit_text` 에 쓰면 반려된다 — 받는 돈(업체당·개소당·1인당)인 금액만 한도다.
  확인하지 못한 한도·금리는 비워 두면 화면이 "공고 확인"으로 보여 준다(CLAUDE.md 4항). 못 미치면 `rejected` 에 이유가 남고 글은 비공개로 남는다.
- **충돌 방지**: 건마다 반영 직전에 DB 를 다시 읽어 `content_hash` 가 그대로일 때만 쓴다. 원문이 그대로면 나중에 쓴 쪽이 덮어쓴다(같은 묶음을 피클과 Claude 가 함께 맡지 않는다),
  그사이 원문이 바뀐 글은 `stale` 로 건너뛴다.
- **규칙 가공(refine.py)의 자리**: AI 가 읽는 초안(`items[].draft`)이다. 규칙 경로(`collect`·`apply-refined`)는 글을 공개로 올리지 못하고,
  AI 가 쓴 해설(`guide.refined_by == "ai"`)을 덮어쓰지 않으며, 공개 전 글 주소를 IndexNow 로 알리지 않는다(공개될 때 `ai_refine.apply` 가 알린다).
- **대기열 파일 두 가지**: `web/data/queue.json` 은 수집분(규칙 경로가 DB 에 넣을 재료, main 에 커밋)이고,
  `pipeline/queue` 브랜치의 `pending_refine.json` 은 DB 상태를 보고 뽑은 AI 가공 대기열이다(main·배포를 건드리지 않는다).

## 피클 쪽 절차

```bash
tools/queue/queue.sh pull      # .queue/pending_refine.json — 건수·원문 글자 수·조각 수를 보여 준다
# 공고를 한 건씩: source_parts 를 1번부터 끝까지 전부 읽는다 → 조각마다 자격·제외·금액·일정·서류·절차·주의를 메모 →
#   다 읽은 뒤 합쳐서 rules·spec 대로 쓴다(뒤 조각의 별표·붙임·정정이 앞과 다르면 뒤를 따른다)
# .queue/refined_ready.json 작성 — id·content_hash 는 받은 값 그대로, receipts 에는 읽은 조각의 receipt 를 순서대로 전부
tools/queue/queue.sh push      # 올리고 ai-apply.yml 을 깨운다 (receipts 검사는 반영할 때 ai-apply 가 한다 — 결과는 queue.sh result)
tools/queue/queue.sh result    # 반영·반려·건너뜀
tools/queue/queue.sh pull      # ai-apply 가 반영 뒤 내보낸 다음 묶음 — 대기열이 빌 때까지 되풀이
```

`refined_ready.json`:

```jsonc
{ "items":   [{ "id": "bizinfo:PBLN_000000000128155", "content_hash": "…", "receipts": ["ab12…", "cd34…"],
                "guide": { "headline": "…", "limit_text": "…" } }],
  "skipped": [{ "id": "…", "content_hash": "…", "reason": "소상공인이 받을 수 없는 공고" }] }
```

원문을 통째로 옮기지 않는다 — 표는 신청자에게 필요한 수치만 쓰고, 해설 칸과 길이 한도는 그대로다.
`source.files` 에 못 읽은 파일(`ok: false`)이 있으면 그 내용은 지어내지 않는다.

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
PYTHONPATH=src python -m biz_data ai-export --limit 5 --budget-chars 100000 --out /tmp/q.json   # 키 필요
PYTHONPATH=src python -m biz_data source-refill --dry-run                   # 전문을 다시 받을 글·남은 건수
PYTHONPATH=src python -m biz_data ai-apply --in refined_ready.json --dry-run
PYTHONPATH=src python -m biz_data ai-snapshot --dry-run                     # 스냅샷에 넣고 뺄 건수만
PYTHONPATH=src python -m unittest tests.test_ai_refine
```
