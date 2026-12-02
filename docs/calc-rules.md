# 계산기·금리표 기준값 (biz_calc_rules)

비즈모아의 계산기·금리표가 쓰는 **분기·연 단위로 바뀌는 숫자**를 코드에서 떼어 DB 로 옮겼다.
웹은 배포 없이, 파이프라인은 명령 한 번으로 갱신한다. 원본은 파일 하나다.

## 한눈에

| 화면 | slug | 무엇이 바뀌나 |
|---|---|---|
| `/funds` 금리 비교, `/` 홈 숫자 | `funds` | 기준금리, 상품 18개의 적용·가산금리·한도·기간·상환방식, 우대금리 5유형과 상한, 기업당 한도 문구, 분기·적용일·확인일 |
| `/calculator/repay` 상환 계산기 | `repay` | 표준 상환구조(대출기간·거치·분할 비율·분할 주기), 일반경영안정자금 한도, 금리 프리셋에 쓸 상품 |
| `/calculator/refinance` 대환 절감 | `refinance` | 대환대출 금리와 안내 문구 |
| `/me` 3분 자가진단 | `self-check` | 일시적경영애로 매출 상한, 중·저신용 NCB 기준, 청년 나이, 청년고용 업력, 소공인 근로자 기준, 업종별 상시근로자 기준 |

- 원본 파일: `web/data/calc-rules.json`
- DB 표: `biz_calc_rules` (`pipeline/sql/004_biz_calc_rules.sql`)
- 웹 기본값: `web/lib/calc-rules.ts` — 위 JSON 을 그대로 읽는다(별도 사본 없음)
- 웹이 DB 를 읽는 곳: `web/lib/calc-config.ts` (서버 컴포넌트만, service_role)

## 동작 방식

1. 화면(`revalidate = 300`)이 서버에서 `loadCalcRules()` 를 부른다.
2. `biz_calc_rules` 에 그 slug 가 있으면 **payload 의 칸만** 기본값 위에 덮어쓴다.
3. 표가 없거나(004 전)·DB 가 끊기거나·값 모양이 틀리면 **기본값 그대로** 계산한다.
4. 금리표·계산기는 `fundsWithRules(rules.funds)` 로 상품표에 금리·한도·기간만 id 로 갈아 끼운다.
   상품 이름·지원 대상·주의 문구는 코드(`lib/funds.ts`)에 있고 분기마다 바뀌지 않는다.

병합 규칙(`web/lib/calc-rules.ts` 의 `mergeShape`)

- 숫자·문자·불리언: 같은 타입일 때만 바꾼다(문자열 `"4.2"` 같은 값은 버린다).
- 객체: 기본값에 있는 키만 바꾼다(모르는 키는 무시).
- 배열: 항목에 `id` 가 있으면 **id 로 짝을 찾아** 그 칸만, 없으면 같은 자리끼리.
- 배열 길이는 기본값을 넘지 않는다 — **새 상품·새 업종은 코드 추가가 필요**하다(의도한 제약).

## 갱신하기

### 1) 파일을 고친다

`web/data/calc-rules.json` 의 숫자를 고치고 `checkedAt`(확인일)을 오늘로 바꾼다.
새 분기 금리표면 `quarter`·`quarterLabel`·`effectiveFrom`·`baseRate`·`products[].rate` 를 함께 고친다.

### 2) DB 에 넣는다 (둘 중 아무거나 — 결과는 같다)

```bash
cd pipeline
PYTHONPATH=src python -m biz_data rules --dry-run              # 무엇이 들어갈지만 본다
PYTHONPATH=src python -m biz_data rules                        # 반영(멱등)
PYTHONPATH=src python -m biz_data rules --slug funds           # 한 규칙만
PYTHONPATH=src python -m biz_data rules --merge --slug funds   # DB 에 있는 값 위에 칸 단위로
```

- `SUPABASE_URL` · `SUPABASE_SERVICE_ROLE_KEY` 가 필요하다(없으면 `--dry-run` 만).
- **매일 자동** — 07:40 수집의 DB 반영(`apply-refined`)이 끝날 때 `rules` 를 같은 실행에서 한 번 더 돌려
  저장소 파일과 DB 를 맞춘다. 파일만 PR 로 고쳐 머지하면 다음 수집 때 DB 에 들어간다.
  (표가 없거나 파일이 깨졌으면 `계산기 기준값은 건너뜀` 한 줄만 남기고 수집은 그대로 끝난다.
   `apply-refined ... --no-rules` 로 끌 수 있다. 워크플로 파일은 건드리지 않는다.)

### 3) SQL 로 직접 넣고 싶다면

```sql
insert into public.biz_calc_rules (slug, payload, effective_from, verified_at, source_url, note)
values (
  'funds',
  '{"baseRate": 4.12, "products": [{"id": "general-stability", "rate": 4.72}]}'::jsonb,
  '2026-10-06', '2026-11-27', 'https://semas.or.kr/web/SUP01/SUP0103/SUP010301.kmdc', '2026년 4분기'
)
on conflict (slug) do update set payload = excluded.payload, verified_at = excluded.verified_at;
```

**바뀐 칸만** 넣어도 된다. 위 예시는 기준금리와 한 상품 금리만 바꾸고 나머지는 기본값을 쓴다.
단, 파일과 DB 가 어긋나면 다음 날 `rules` 단계가 파일 값으로 되돌린다 — 오래 남길 값은 파일에 넣는다.

## 처음 한 번 (표 만들기)

Supabase SQL Editor 에서 `pipeline/sql/004_biz_calc_rules.sql` 을 실행한다(멱등). 그 뒤 `python -m biz_data rules` 로 값을 넣는다.
표가 없어도 사이트는 기본값으로 정상 동작한다.

## 언제 손대나

- 분기 첫날(1·4·7·10월): 소진공 금리표가 바뀐다 → `funds` 전체(기준금리·상품별 금리·우대금리)와 `repay` 프리셋.
- 대환대출 금리가 바뀌면 → `refinance.rate`·`refinance.note`.
- 소상공인 기준(상시근로자·매출)·중·저신용 NCB 기준이 바뀌면 → `self-check`.
- 1년 넘게 확인하지 않은 값은 `verified_at` 이 낡는다 — 대조한 날 갱신한다.

## 검증

- `pipeline/tests/test_calc_rules.py` — 파일 검증·병합·DB 반영·CLI 드라이런·apply-refined 자동 반영
- `web/tests/calc-rules.test.cjs` — 기본값(파일↔코드 상품표 일치)·id 병합·모양이 틀린 값 무시·상품표 반영·자가진단 기준 변경
- `web/tests/funds.test.cjs` · `self-check.test.cjs` — 기존 상품 데이터·판정 회귀
