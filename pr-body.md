## 무엇이 문제였나

수집은 기업마당 3쪽(300건)만 받고, 저장 전에 **조회수 내림차순**으로 정렬해 120건만 남겼습니다.
방금 올라온 공고는 조회수가 0에 가까워 늘 뒤로 밀리므로, **신규 공고가 하루 후보에 들지 못하는 일**이 생깁니다.
어제(12-04) 아침 반영에서 새로 들어온 공고가 반영 검증 단계에서 밀린 것과 같은 결의 문제입니다.

## 무엇을 바꾸나

1. **후보를 넓힌다** — 기업마당 조회 `--pages` 기본 3 → **10쪽(약 1,000건)**, 저장 상한 `--limit` 기본 120 → **300건**.
   (현재 접수 중 공고가 1,300건대라 10쪽이면 사실상 전부를 훑습니다.)
2. **정렬 순서를 바꾼다** — `조회수` 단독 → **(마감 지난 공고는 맨 뒤) → 신규·미공개 공고 먼저 → 마감임박 → 조회수**.
   "신규"는 지난번 공개 스냅샷(`programs.json`)에 없던 공고입니다. 대기열에만 있던 미공개 공고도 여기 들어갑니다.
3. **첨부 예산을 신규에 먼저 쓴다** — 첨부는 정렬된 목록의 앞에서부터 받고(`enrich`), 이미 본문이 있는 공고는
   `carry_over_attachments`로 되살아나 건너뜁니다. 순서를 바꾼 것만으로 신규·본문 없는 공고가 먼저 채워집니다.
   (예전 2026-12-01에 고친 "버려질 공고에 첨부를 쓰던" 문제와 같은 방향입니다.)
4. **하루 신규 공개 30건 상한은 그대로** — `apply-refined --max-new`(기본 30)는 손대지 않았습니다.

수집 로그에도 `수집 후보 N건 (신규·미공개 M건)`을 남겨, 다음부터는 신규가 몇 건 들어왔는지 바로 보입니다.

## 워크플로(`collect.yml`)는 아직 그대로입니다 — 붙여넣기 필요

`collect.yml`은 지금도 `--pages 3 --limit 120`을 **직접 넘기므로**, 이 PR만 머지하면
정렬(신규 우선)은 바로 적용되지만 10쪽·300건은 적용되지 않습니다.

GitHub App 에 `workflows` 권한이 없어 이 브랜치에 `collect.yml` 수정을 넣으려 하면 거부됩니다:

```
! [remote rejected] feat/collect-new-first -> feat/collect-new-first
  (refusing to allow a GitHub App to create or update workflow `.github/workflows/collect.yml` without `workflows` permission)
```

그래서 코드 기본값만 고쳐 두었습니다(`python -m biz_data collect` 만 실행해도 10쪽·300건).
워크플로까지 맞추려면 GitHub 웹에서 `.github/workflows/collect.yml` 을 열어 아래 두 군데만 바꾸면 됩니다.

**① `workflow_dispatch` 입력 기본값**

```yaml
      pages:
        description: "받을 페이지 수 (한 페이지 100건)"
        required: false
        default: "10"
      limit:
        description: "저장할 최대 건수 (신규 우선 → 마감임박 → 조회수)"
        required: false
        default: "300"
```

**② 수집 실행 줄**

```yaml
          # pages·limit 은 cli.py 기본값(10쪽·300건)과 맞춘다 — 갓 올라온 공고까지 후보에 넣기 위해(2026-12-04)
          python -m biz_data collect --source bizinfo \
            --pages "${{ github.event.inputs.pages || '10' }}" \
            --limit "${{ github.event.inputs.limit || '300' }}" \
            --attachments "${{ github.event.inputs.attachments || '120' }}" \
            --attachment-files 2 \
            --budget 900 \
            --store-chars 1500 \
            --cache-dir tmp/attachments \
            --out ../web/data/programs.json \
            --queue-out ../web/data/queue.json
```

## 확인

- `cd pipeline && python -m unittest discover -s tests` → **206 tests OK** (203 + 신규 3건)
  - `test_new_notice_beats_popular_old_one` — 마감이 늦어도 처음 본 공고를 먼저 남긴다
  - `test_expired_notice_goes_last` — 마감 지난 공고는 조회수가 많아도 뒤로
  - `test_defaults_cover_about_a_thousand_candidates` — 기본 10쪽·300건
- `ruff check` 결과는 이 파일들에서 base 와 동일(6건, 모두 기존 것)
- 실제 기업마당 호출은 키가 GitHub Secrets 에만 있어 이 PR에서는 돌리지 않았습니다. 머지 후 다음 수집(07:40)에서
  로그의 `수집 후보 … 건 (신규·미공개 … 건)` 줄로 확인할 수 있습니다.

## 배포 후

- 머지되면 `main` 푸시 → `cloudflare-deploy.yml` 이 자동 배포(웹 코드는 안 바뀌지만 파이프라인 스냅샷 갱신 반영).
- 다음 수집이 끝나면 `apply-refined`(08:10)가 30건 상한 안에서 신규를 공개합니다.
