# 잘린 값(금액·이메일·날짜) 복구 — 2026-12-18

화면 정리 함수 `web/lib/text.ts` 의 `collapseRepeats` 가 **한글인지 보지 않고** 되풀이된 덩어리를 접어,
값을 망가뜨리고 있었다. 이 문서는 그 원인·수정과, 이미 DB 에 잘려 들어간 값을 되살리는 절차를 적는다.

## 무엇이 잘렸나

| 입력(원문) | 나간 값 |
|---|---|
| `임의부담금 5,000,000원` | `임의부담금 5,000원` |
| `1명당 1,000,000원` | `1명당 1,000원` |
| `jwjwjw@kead.or.kr` | `jw@kead.or.kr` |
| `jw3636@jbio.or.kr` | `jw36@jbio.or.kr` |
| `02-000-0000` | `02-00` |
| `2026.11.11` | `2026.11` |

라이브 피해(2026-12-18 확인): `bizinfo:PBLN_000000000128033` 상세 한 화면에서 FAQ 답변은
`jwjwjw@kead.or.kr`(정상), 신청 안내 문장은 `jw@kead.or.kr`(**잘못된 주소**)로 같이 나왔다.
이용자가 그 주소로 메일을 보내면 반송된다.

## 고친 것 (이 PR)

1. **`web/lib/text.ts`** — `normalize.py` `collapse_repeats` 와 같은 한글 가드를 넣었다.
   한글이 든 덩어리만 접으므로 숫자·기호만 되풀이된 값(`1,000,000원`·`02-000-0000`·`2026.11.11`·이메일)은
   그대로 남는다. 수집(파이프라인)과 화면이 **같은 값을 낸다**.
2. **`web/tests/ux-2026-12-18.test.cjs`** — 위 값 6종 + 파이프라인과의 동일성 + 멱등 + 공개 스냅샷 전 칸
   (이메일·`n,000원` 금액이 사라지지 않는지, 4,382칸) 회귀 테스트.
3. **`pipeline/src/biz_data/repair.py` + `python -m biz_data repair-collapsed`** — 이미 잘려 들어간 값 복구.

## 남은 일 — DB 백필 (머지 후 1회)

화면 함수만 고치면 **앞으로 나가는 문장**은 지켜지지만, 2026-12-10 이전에 수집된 글은 이미 잘린 값이
DB(`biz_programs.summary`·`attachment_text`, `biz_program_sources.text`)에 들어가 있다. 원문에만 남아 있으므로
공고문 첨부를 다시 받아 되살린다.

### 실행

```bash
cd pipeline
export SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… BIZINFO_API_KEY=…   # Actions 에 있는 키

# 1) 무엇이 바뀔지 먼저 본다(쓰지 않음)
python -m biz_data repair-collapsed --before 2026-12-10 --limit 50 --api-pages 14

# 2) 확인되면 쓴다
python -m biz_data repair-collapsed --before 2026-12-10 --limit 50 --api-pages 14 --apply

# 특정 글만 (점검에서 확인한 대표 4건)
python -m biz_data repair-collapsed --ids PBLN_000000000128033,PBLN_000000000127946,PBLN_000000000127314,PBLN_000000000128076 --apply
```

* `--api-pages 14` 는 기업마당 목록(1페이지 100건)을 받아 **요약·지원대상**도 출처 값과 대조해 되살린다.
  빼면 첨부에서 뽑는 값(전문·발췌)만 복구한다.
* 한 번에 다 돌리지 않아도 된다 — `--limit` 만큼 보고 멈추며, 여러 번 나눠 돌려도 결과가 같다.

### 안전장치

* **증거가 있을 때만 덮어쓴다.** 지금 DB 값이 `legacy_collapse(원문)`(2026-12-10 이전 규칙으로 접은 값)과
  같을 때만 복구한다. 이미 맞는 값·다른 이유로 다른 값은 건드리지 않는다.
* **멱등.** 두 번째 실행은 바꿀 것이 없다(`unchanged`). 몇 번을 돌려도 같다.
* **원문 지문 확인 후 쓰기** — `content_hash` 가 그사이 바뀌었으면 쓰지 않는다.
* 첨부를 다시 읽지 못한 글(링크 만료·스캔본)은 `failed` 로 보고하고 **추측해서 채우지 않는다**.

### 복구 뒤에 일어나는 일

전문이 복구되면 `attachment_hash` 가 새 값으로 바뀌어, 다음 AI 2차 가공(`ai-apply`)이 그 글을 `changed` 로
집어 간다. 해설(한도·서류·함정·신청 방법)이 **고친 전문**을 읽고 다시 쓰이므로 화면의 숫자도 함께 바로잡힌다.
그 뒤 스냅샷(`web/data/programs.json`)· Cloudflare 배포는 평소 흐름대로 따라온다.

### 워크플로로 돌리려면

이 저장소의 GitHub App 에는 `workflows` 권한이 없어 **워크플로 파일은 앱이 푸시할 수 없다**
(`refusing to allow a GitHub App to create or update workflow .github/workflows/…`). 필요하면 웹에서 아래를
`.github/workflows/repair-collapsed.yml` 로 한 번 추가한 뒤 **Run workflow**(기본이 미리보기)로 돌린다.

```yaml
name: 잘린 값 복구 (2026-12-18)
on:
  workflow_dispatch:
    inputs:
      before:
        description: "이 날(YYYY-MM-DD) 전에 들어온 글"
        default: "2026-12-10"
      limit:
        description: "한 번에 볼 글 수"
        default: "50"
      api_pages:
        description: "기업마당 목록 페이지 수(0이면 요약·대상 생략)"
        default: "14"
      apply:
        description: "실제로 쓸지(true/false)"
        default: "false"
jobs:
  repair:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: pipeline
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: "3.12"
      - run: pip install "pypdf>=6.0" "olefile>=0.46"
      - env:
          SUPABASE_URL: ${{ secrets.SUPABASE_URL }}
          SUPABASE_SERVICE_ROLE_KEY: ${{ secrets.SUPABASE_SERVICE_ROLE_KEY }}
          BIZINFO_API_KEY: ${{ secrets.BIZINFO_API_KEY }}
          PYTHONPATH: src
        run: |
          FLAG=""
          if [ "${{ inputs.apply }}" = "true" ]; then FLAG="--apply"; fi
          python -m biz_data repair-collapsed --before "${{ inputs.before }}" \
            --limit "${{ inputs.limit }}" --api-pages "${{ inputs.api_pages }}" $FLAG
```

## 확인한 것 / 확인하지 못한 것 (2026-12-18)

* 확인: 두 규칙이 같은 값을 낸다(파이프라인 `pipeline/tests/test_normalize.py` 와 같은 입력 6종),
  공개 스냅샷 4,382칸에서 이메일·금액이 보존된다, 복구 도구가 멱등이며 증거 없는 값은 건드리지 않는다.
* 확인 못 함: 실제 Supabase 에 대한 `--apply` 실행(이 작업 환경에 service_role 키가 없다) — 머지 후 위 절차로 1회.
  점검에서 본 잘린 행 수(약 31행·42필드)는 스냅샷 대조 기준이고, 실제 복구 건수는 `--before` 실행의
  미리보기로 확정된다(첨부 링크가 만료된 글은 `failed` 로 남는다).
