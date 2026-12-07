# 공개 흐름 — 수집 → 2차 가공 → 검증 → 공개

2026-12-01 사용자 결정: **비즈모아도 복지모아(gov_project)처럼 수집한 공고를 바로 사이트에 올리지 않는다.**
공고문을 읽어 정리하고(2차 가공) 검증을 통과한 공고만 공개한다.

> **2026-12-07 — 새 공고는 AI 가 쓴 뒤에만 공개한다.** 아래 규칙 가공·검증은 그대로 돌지만 그 결과는 **초안**이다.
> 검증을 통과한 새 글은 DB 에 비공개(`status='pending'`)로 들어가고 공개 스냅샷(`programs.json`)에는 들어가지 않는다.
> AI(피클·Claude)가 쓴 해설이 같은 검증을 통과하면 공개된다 — `docs/ai-refine.md`. 아래에서 "공개"라고 적힌 곳 중
> **새 글**에 해당하는 부분은 "DB 에 pending 으로 넣는다"로 읽는다(이미 공개된 글의 유지·마감 규칙은 그대로다).

## 지금 돌아가는 순서 (워크플로 기준)

```
07:40  collect.yml      기업마당 수집 → 첨부(HWPX/HWP/PDF) 텍스트 → 2차 가공(규칙) → 검증(quality.py)
                        ├─ 이미 마감된 공고는 수집 직후 제외 (첨부·limit 자리·대기열을 쓰지 않음)
                        ├─ web/data/programs.json  ← 검증 통과분만 (공개 스냅샷, 마감 지난 공고는 뺌)
                        └─ web/data/queue.json     ← 검증 전 수집분 + 어제 이월분(아래 3항)
08:10  apply-refined.yml 마감 지난 공고 내림(status=closed) → 대기열(programs.json + queue.json)에서 해설을 만들고 biz_programs 에 반영
       (collect 가 끝나면 workflow_run 으로 이어서 돈다)     ← 새 공고는 하루 30건까지(넘치면 다음 날)
       └─ 새·갱신 공고 URL 을 IndexNow(api.indexnow.org)로 전송 — Bing·ChatGPT Search 색인 촉진
이어서  cloudflare-deploy.yml  web/** 이 바뀌면 배포
```

## 새 공고는 IndexNow 로 바로 알린다 (2026-12-02)

- `apply-refined` 가 DB 에 쓰면서 **새로 들어갔거나 해설이 실제로 바뀐 공고 id** 를 모은다(`changed`).
- 명령 끝에서 `pipeline/src/biz_data/indexnow.py` 의 `submit()` 이 그 id 를 `{사이트}/programs/{id}` URL 로 바꿔
  `https://api.indexnow.org/indexnow` 에 보낸다(POST, 최대 200건/회).
- 사이트 주소는 환경변수 `NEXT_PUBLIC_SITE_URL`(워크플로 기본값 `https://biz.mmooaa.com`)에서만 읽는다. 값이 없으면
  전송만 건너뛰고 반영은 그대로 끝난다 — **IndexNow 실패가 수집·공개를 막지 않는다**.
- 키 확인 파일: `{사이트}/b4c9e5a17d3f2608b1c4e7a9d2f50618.txt` (웹 `app/<키>.txt/route.ts`).
  키 값은 `web/lib/indexnow.ts` 와 `pipeline/.../indexnow.py` 두 곳에 있고, `tests/test_indexnow.py` 가 같은지 본다.
- 끄려면 `apply-refined --no-indexnow`. 손으로 보낼 때는 `python -m biz_data apply-refined --in refined.json --dry-run`
  으로 반영 대상을 먼저 확인한다(드라이런은 전송하지 않는다).

## 하루 상한을 넘어 미룬 공고는 다음 날에도 남는다 (2026-12-05)

`apply-refined` 는 하루에 새 공고를 30건까지만 공개한다. 넘친 공고는 그날 DB 에 들어가지 않고
`web/data/queue.json` 에만 남는데, 다음 날 `collect` 가 그 파일을 **오늘 후보 120건으로 갈아 끼우면서**
이월분이 사라졌다(2026-12-05 실측: 어제 발행분 110건 중 71건이 404).

그래서 두 곳을 바꿨다.

1. `collect` 가 지난 공개 스냅샷에 있었는데 오늘 다시 수집되지 않은 공고 중
   **아직 마감 전이고 검증을 통과한 해설이 있는 것**을 대기열에 이어 다시 넣는다(`pipeline.carry_over_pending`).
   - 공개 스냅샷(`programs.json`)에는 넣지 않는다 — 아직 DB 에 들어가지 않은 글이다.
   - 게시 60일이 지난 '기간 없는 변경공고'는 이어 받지 않고, 새로 공개하지도 않는다(`is_stale_notice`).
2. `export-pending` 은 `--in` 으로 받은 파일 옆에 **`queue.json` 이 있으면 함께 읽는다**
   (`cli.cmd_export_pending`). 워크플로가 넘기는 `programs.json` 만 읽으면 이월분이 공개되지 않으므로,
   대기열 파일을 자동으로 합쳐 상한 안에 들어오는 만큼 차례로 공개한다.

## 첨부를 3번 실패한 공고는 다시 받지 않는다 (2026-12-05)

스캔 이미지 PDF 처럼 글자를 못 뽑는 첨부는 매일 같은 파일을 다시 받아 시간·트래픽만 썼다.
`enrich` 가 내려받은 파일에서 글자를 못 뽑은 횟수를 `extra.attach_fail` 에 세고,
3회(`SCAN_RETRY_LIMIT`)에 닿으면 `extra.attach_skip` 을 달아 다음 수집부터 건너뛴다.
링크 만료 같은 일시 실패는 세지 않는다(다시 시도할 값이 있다).

## 공개 조건 (`pipeline/src/biz_data/quality.py`)

`guide.quality = {ok, problems, filled, attachment_chars, checked_at}` 로 남고, 아래를 모두 만족해야 `ok` 다.

1. **공고문 첨부를 실제로 읽었다** — `attachment_chars >= 200`
   요약문(사업개요·지원대상)만으로 만든 해설은 공개하지 않는다.
2. 제목(`headline`)이 8~140자로 있다.
3. 한도·금리·대상·서류·함정·제외 중 **2가지 이상** 채워졌다.
4. 규격 위반이 없다 — 길이 초과, HTML·마크다운 기호, `https` 아닌 서식 주소, 규격 밖 웹 후기(3인칭·전언).
5. **화면에 나갈 발췌가 공고문 표·목차 덤프가 아니다** (2026-12-05) — 첫 12줄에 한 줄 800자 이상,
   목차 점선(`····`), 페이지 표식(`- 1 -`), 파일명이 남아 있으면 공개하지 않는다(`quality.excerpt_problems`).

공개하지 않은 공고는 `quality.problems` 로 이유가 남고, `collect` 로그에
`· 보류 <공고명> — 첨부 본문을 읽지 못함(0자) …` 처럼 찍힌다.

## 이미 공개된 공고는 사라지지 않는다

`collect` 는 지난 `web/data/programs.json`(공개 스냅샷)에 있던 공고 id 를 기억하고, 이번에도 수집됐으면
검증과 무관하게 **그대로 공개 상태로 둔다**. 첨부가 나중에 읽히면 다음 수집에서 새 해설로 바뀐다.
(그래서 게이트를 켠 첫날 사이트가 비지 않는다.)

단, **마감일이 지난 공고는 예외**다 — 어제 공개였어도 오늘 목록·스냅샷에 다시 싣지 않고 DB 에서도 내린다
(자세한 규칙은 `docs/refine-rules.md` 9항).

## 이미 마감된 공고는 수집 단계에서 뺀다 (2026-12-04)

기업마당 응답에 이미 신청이 끝난 공고가 섞여 들어온다. 그런 공고는 어차피 공개되지 않고 DB 에도 새로
들어가지 않으므로, `collect` 가 **수집 직후·첨부 다운로드 전에** 뺀다 — 마감된 공고가 하루 첨부 한도
(`--attachments`)와 목록 자리(`--limit`), 대기열을 쓰지 않는다.

- 기준: `apply_end < KST 오늘`(`is_expired`). 마감일 **당일**은 아직 접수 중, 기간 없는 공고(상시·미상)는 통과.
- 이미 DB 에 있던 공고의 마감 처리는 그대로 `expire`(status=closed) 가 맡는다.
- 예전처럼 마감분까지 받아야 할 때(점검·백필)는 `collect --include-closed`.
- 날짜를 고정해 확인할 때는 `collect --today YYYY-MM-DD`.

## 하루 새 공고는 30건까지

`apply-refined` 는 하루(KST) 새로 넣는 공고를 30건으로 제한한다(`--max-new`, 0=없음).
기존 글의 갱신은 상한과 무관하고, 넘친 새 공고는 다음 날로 미룬다(`deferred`) — 대기열에 그대로 남는다.

## 첨부는 하루에 몰아서가 아니라 조금씩 쌓인다

- `collect` 는 지난 스냅샷·대기열에 이미 추출해 둔 첨부 본문을 같은 공고(첨부 목록이 그대로일 때)에 다시 붙인다.
- 그래서 첨부 내려받기 한도(`--attachments`, 기본 120 · 15분 예산)가 매일 같은 앞쪽 공고에만 쓰이지 않고,
  아직 못 읽은 공고로 넘어간다. 같은 파일은 디스크 캐시(`tmp/attachments`, Actions cache)에서 다시 쓴다.
- 예전에는 정렬·절단 전에 앞쪽 30건에 첨부를 받아, 실제로 저장되는 공고 120건 중 5건만 본문을 가졌다(2026-12-01 실측).

## 손으로 볼 때

```bash
cd pipeline
# 오늘 공개할 것 / 보류할 것 미리보기
PYTHONPATH=src python -m biz_data collect --source bizinfo --pages 1 --limit 20 --attachments 3 \
  --out /tmp/preview.json --queue-out /tmp/queue.json
# 검증 결과만 보기
PYTHONPATH=src python -m biz_data export-pending --in /tmp/queue.json --limit 5 --out /tmp/pending.json
PYTHONPATH=src python -m biz_data apply-refined --in /tmp/pending.json --dry-run

# 마감 지난 것 몇 건 내릴지(DB 필요) · 하루 상한 확인
PYTHONPATH=src python -m biz_data expire --dry-run
PYTHONPATH=src python -m biz_data apply-refined --in /tmp/pending.json --dry-run --max-new 30
```

## 아직 남은 일 (사람이 하는 것)

- `.github/workflows/collect.yml` 을 이 폴더의 사본으로 바꿔 올리기(에이전트 GitHub App 에 Workflows 쓰기 권한이 없다).
  `web/data/queue.json` 이 저장소에 함께 커밋되므로 `.gitignore` 는 건드리지 않는다(무시되지 않는 경로).
- 2차 가공을 **AI 가 쓰는 단계**는 2026-12-07 에 붙였다(`docs/ai-refine.md`). 피클은 `tools/queue/queue.sh`,
  Claude 는 MCP(`python -m biz_data mcp`)로 같은 함수를 탄다. `.github/workflows/` 에 `ai-apply.yml` 을 올리고
  `collect.yml`·`apply-refined.yml` 을 사본으로 바꿔야 돈다.
