# 화면 캐시 — 왜 시간 갱신(ISR)을 끄고 배포 때 HTML 을 만드는가

2026-12-03 복지모아(`gov_project`) 운영에서 `/` · `/latest` · `/category/*` · `/calculator/*` 가
**간헐 HTTP 500** 과 **503 (error code: 1102)** 으로 8번 중 3~5번 끊겼다. 원인은 ISR 이었고,
같은 구조(Next.js 16 + `@opennextjs/cloudflare`, Workers 무료 플랜 CPU 10ms)를 쓰는 비즈모아도
같은 사고가 날 수 있어 **같은 방식으로 맞췄다**. 아래는 그 결정과 되돌리는 법이다.

## 증상 (복지모아 실측)

| 경로 | 응답 | 비고 |
| --- | --- | --- |
| `/`, `/latest`, `/category/*`, `/calculator/*`, `/post/*`, `/community` | 200 과 500/503 이 섞임 (40~50%) | `export const revalidate` 가 있던 화면 |
| `/about`, `/privacy`, `/terms` | 항상 200 | `revalidate` 가 없던 정적 화면 |
| `/api/stats`, `/api/sitemap`, `/rss.xml` | 500 섞임 | `revalidate` 가 있던 라우트 |

500 응답은 본문 `Internal Server Error`(21바이트)에 CPU 5ms — **CPU 초과가 아니라 렌더 도중 던져진
예외**였고, 503 은 `1102` = 무료 플랜 CPU 10ms 초과였다.

> 비즈모아에는 `/latest` 화면이 없다(목록은 `/programs`). 복지모아·교원모아의 목록 주소를 그대로 쓴 링크가
> 404 를 받지 않도록 `web/next.config.js` 가 `/latest` · `/latest/*` 를 `/programs` 로 **301** 한다(2026-12-07).

## 원인 — 요청이 끝난 뒤에 끝나야 하는 재생성

```
Error: This promise was created by a request that has since ended, so it can never settle.
With the handle_cross_request_promise_resolution compatibility flag, a promise can only settle
in the request that created it, and settling it after that request ends is dropped.
    at async rF.get (worker.js)        ← Next 16 ResponseCache.get
```

1. ISR 화면의 캐시가 `revalidate`(5분·30분) 만큼 지나 STALE 이 된다.
2. `ResponseCache.get()` 이 **먼저 낡은 HTML 로 응답을 끝낸다**.
3. 이어지는 재생성(다시 그리기 → R2 쓰기)은 그 요청 컨텍스트에 매달려 있다.
4. 응답이 끝나 컨텍스트가 사라지면 후속 작업은 **버려진다**.
5. 재생성 프로미스는 끝나지 않은 채 `ResponseCache.getBatcher.pending` 에 남는다(isolate 공유).
6. 다음 요청이 같은 화면을 부르면 그 죽은 프로미스를 기다린다 → 500.
7. isolate 가 살아 있는 동안 그 화면은 계속 500 → 8번 중 3~5번 실패처럼 보인다.

`handle_cross_request_promise_resolution` 은 `compatibility_date` 2024-10-14 부터 기본으로 켜지는
플래그다(우리는 2026-11-01). 설정 문제가 아니라 **Next 16 과 Workers 요청 수명이 맞지 않는 문제**다.

## 고친 방법 — 캐시가 STALE 이 되는 순간 자체를 없앤다

**1) 화면·라우트의 시간 갱신 끄기** — `export const revalidate = 300 | 1800 | 3600 | 86400` → **`false`**.
바뀐 곳: `/`, `/funds`, `/me`, `/compare(/[slug])`, `/calculator/{repay,refinance}`,
`/programs/[id](/download)` · `/community(/[id])`, `/rss.xml`, `/llms.txt`.
(공고·서식은 저장소에 커밋된 스냅샷(`data/programs.json`)과 Supabase(`biz_programs`)에서 읽는다 —
양쪽 다 캐시를 배포 전까지로 맞췄다: `lib/programs.ts` 의 fetch TTL.)

**2) 데이터 fetch TTL 도 배포 주기보다 길게** — `PUBLIC_REVALIDATE` 1800 → 365일(`lib/supabase.ts`).
OpenNext 는 **페이지 캐시 TTL 을 그 페이지가 부른 fetch TTL 중 가장 짧은 값**으로 잡는다(PR #74 실측).
화면 revalidate 만 false 로 두면 fetch 1800초가 상한이 되어 30분마다 다시 STALE 이 된다.

후기·게시판은 예외다. **API**(`/api/community/posts`)는 회원이 방금 쓴 글이 바로 보여야 하므로
5분(`REVIEW_REVALIDATE`)을 유지한다. 다만 **화면 서버 렌더**가 그 값을 쓰면 페이지 TTL 이 5분으로
깎이므로 `viewer.revalidate = PUBLIC_REVALIDATE` 를 넘긴다(`lib/community.ts` `Viewer`).
새 글은 화면이 브라우저에서 API 로 받아 덮으므로 첫 그림이 배포 시점이어도 된다.

**3) 카드의 후기 수는 이 사이트에 해당 없음** — 비즈모아 카드(components/ProgramCard.tsx)에는
후기 개수 배지가 없다(후기는 게시판에서만 보여 준다). 그래서 `/api/community/counts` 와 ReviewBadge 는
넣지 않았고, 화면 정적화만 적용했다. 나중에 카드에 후기 배지를 다는 사이트가 되면 교원모아·공공임대모아의
`components/ReviewBadge.tsx` 와 `/api/community/counts` 를 그대로 가져오면 된다.

내용 갱신은 이렇게 이뤄진다.

- **공고·해설·사이트맵**: 매일 수집·가공 뒤 재배포에서 새로 만든다. 5분·30분 지연을 잃는 것이 아니라
  배포 주기만큼만 늦어진다.
- **목록·후기·통계**: 화면이 브라우저에서 `/api/programs` · `/api/stats` · 게시판 API 로 받아 덮는다.
- **계산기 기준값(`biz_calc_rules`)·자료 데이터**: DB 수정은 **다음 배포부터** 반영된다
  (Data Cache 도 배포 전까지 유지된다).

## searchParams 로 요청마다 SSR 이던 화면 — 2026-12-03 정적화

`/programs`(`?q=&category=&region=&status=`) · `/programs/[id]/download`(`?i=`) ·
`/me`(`?type=…&flags=…`) · `/funds`(`?channel=…`) · `/calculator/{repay,refinance}` 는 서버가
`searchParams` 를 읽어 **`revalidate = false` 인데도 요청마다 다시 그리는 화면**이었다.
`/programs` 는 그때마다 공고 전체(수백 건, 실측 590KB)를 다시 그려 Workers 무료 CPU 10ms 를 가장 크게 넘겼다.

주소 조건을 브라우저가 읽게 바꿔 모두 배포 때 한 번 그리는 정적으로 만들었다.

- `/programs`: 서버는 조건 없는 목록 한 벌(카드에 쓰는 값만)을 그리고 `components/ProgramsBrowser` 가
  주소를 읽어 거른다. 거르기·D-day 규칙은 `lib/program-filter.ts` 한 곳에 있고 서버와 브라우저가 같이 쓴다
  (D-day 는 브라우저에서 오늘 날짜로 다시 센다). 필터 링크는 `rel="nofollow"` — 조건 조합 주소를
  크롤러가 따라다니지 않게 하고 정본은 `/programs` 하나로 둔다. 사이트맵에서 `/me` 도 뺐다(조건 조합 주소가
  색인·크롤링으로 들어오면 같은 비용이 다시 생긴다).
- `/programs/[id]/download`: 공고(id)로 정해지는 내용은 서버가, 서식 번호(`?i=`)로 정해지는 조각
  (형식 배지·제목·다운로드 카드·서식 정보 두 줄·다른 서식 목록·상세 주소)은 `components/FormDownloadParts`
  가 브라우저에서 고른다. 범위 밖 `?i=` 는 404 대신 첫 서식(화면은 noindex, 링크는 모두 우리가 만드는 번호).
  `generateStaticParams` 로 서식이 있는 공고의 화면을 배포 때 그려 둔다.
- `/me`·`/funds`·`/calculator/{repay,refinance}`: 입력칸 초기값만 주소에서 읽는다(`components/QueryPrefill`).
  화면 상태는 처음 값으로 한 번 정해지므로, 주소 조건이 바뀌면 `key` 로 다시 마운트해 채운다.
- 주소를 읽는 방식은 홈과 같다 — `next/navigation` 의 `useSearchParams` 가 아니라 `app/useUrlParams.ts`
  (정적 HTML 에서 목록·계산기를 떼어 내지 않으려고 브라우저에서 주소를 직접 읽는다).

## 공개 직후 상세가 404 로 굳는 문제 — 2026-12-09

새 공고는 `pending` 으로 들어오고 AI 해설이 검사를 통과해야 공개된다. 그런데 **공개 전에 한 번 열렸던**
상세 주소(`/programs/{id}`)는 `notFound()` 결과가 그대로 캐시된다 — `dynamicParams = true` + `revalidate = false`
라서 요청 때 그린 결과도 "다음 배포까지" 남기 때문이다. 라이브: 128298 은 아침에 404, 같은 날 재배포 뒤 200.

**`revalidate = 300` 으로 풀지 않는다.** 위 §원인 그대로, 시간 갱신을 켜면 Workers 무료 플랜에서
캐시 STALE 뒤 재생성이 버려져 그 화면이 500 이 된다(복지모아 실측 40~50%). 상세는 이 사이트에서 가장
많이 열리는 화면이라 그 위험을 다시 들일 수 없다.

대신 **반영 뒤 바로 배포한다** — `ai-apply.yml` 마지막에 `last_apply.json` 의 `applied` 건수(신규 공개 + 기존 글 내용 갱신)를 보고 0건이 아니면
`cloudflare-deploy.yml` 을 부르는 단계를 둔다(`docs/workflows/ai-apply.yml`). 배포 판(build id)이 바뀌면
R2 캐시 키·엣지 캐시 키가 함께 바뀌므로 옛 404 항목은 그 순간 쓰이지 않는다.

- 반영(공개·갱신)이 없던 날은 배포하지 않는다(수집·DB 반영만 도는 회차는 그대로).
- 배포에 3~5분 걸리므로 "공개 직후"의 404 창은 하루가 아니라 몇 분으로 줄어든다.
- 2026-12-13: 세는 기준을 새 공개(`published`)에서 반영 전체(`applied`)로 넓혔다 — 내용 갱신만 된 날도 화면에는 배포 전 글이 남아 같은 이유로 배포가 필요하다.
- **이 환경의 GitHub 앱 토큰은 워크플로 파일을 쓸 수 없다**(`workflows` 권한 없음). `.github/workflows/ai-apply.yml`
  에는 사본(`docs/workflows/ai-apply.yml`)의 같은 단계를 GitHub 웹에서 운용자가 직접 넣어야 한다.

## 배포 직후에 남는 것 — 옛 캐시 항목

OpenNext 의 R2 ISR 캐시 키에는 buildId 가 들어가지만, 복지모아에서는 배포를 넘겨 옛 항목이 남는 것을
확인했다. 대부분 경로는 배포 때 다시 채워져 `s-maxage=31536000`(시간 갱신 없음)이 되지만, 옛 300초
항목이 남은 경로는 한 번 더 STALE 이 될 수 있다. 그때 500 이 보이면 R2 버킷의 `incremental-cache/`
옛 앞머리를 비우면 다음 요청부터 새로 그린다.

## 게시판 글 상세(/community/[id]) — 구운 글과 배포 뒤 새 글

2026-12-04. 이 화면은 `revalidate = false` 지만 `generateStaticParams` 가 없어서, **배포 뒤 처음 열리는
주소는 늘 그 자리에서 서버 렌더**를 했다. 공고와 달리 글은 사용자가 배포 뒤에도 새로 올리므로, 새 글의
첫 방문이 Workers 무료 CPU 10ms 를 넘기면 503(1102) 이 날 수 있었다.

- **구운 글** — `scripts/community-ids.mjs` 가 `npm run build` 앞(prebuild)에서 공개 글 id 목록을
  `web/lib/community-static-ids.json` 에 적고, `generateStaticParams` 가 그 목록으로 HTML 을 미리 그린다.
  이 글은 정적 HTML 그대로 나가서 서버가 아무것도 그리지 않는다.
- **배포 뒤 새 글(목록에 없는 id)** — 서버는 DB 를 읽지 않고 `components/CommunityPostShell` 만 보낸다.
  껍데기는 브라우저에서 `/api/community/posts/[id]` 를 불러 글·댓글을 그린다. 404(없는 글)·403(건의·제보)도
  API 응답에 맞춰 안내한다. `dynamicParams` 는 기본값(true)이라 새 글이 404 가 되지 않는다.
- 껍데기 화면은 검색에 남길 내용이 없으므로 `noindex` 다. 다음 배포에서 그 글도 목록에 들어가 구워지면
  그때부터 진짜 제목·본문·JSON-LD 가 HTML 에 들어간다.
- 목록은 **한 파일**을 구울 때와 화면이 같이 본다 — 두 곳이 어긋나면 조용히 한쪽만 동작한다
  (`tests/community-static-ids.test.cjs` 가 규칙을 고정한다).
- 환경값이 없거나 DB 가 잠깐 막히면 스크립트는 지난 목록을 그대로 두고 빌드는 계속된다. 목록이 비면
  미리 굽는 글은 없고 모든 글이 껍데기로 열린다(기능은 그대로, 첫 그림만 브라우저가 채운다).
- 되돌리려면 `prebuild` 를 빼고 `generateStaticParams`·껍데기 분기를 지우면 예전처럼 첫 요청이 그린다.

## 되돌리는 법

- 화면 파일의 `export const revalidate = false;` 를 원래 초로 바꾸면 ISR 이 돌아온다.
- 다만 아래 둘 중 하나가 먼저 준비돼야 한다. 안 그러면 500 이 다시 시작된다.
  1. Workers 유료 플랜(월 $5, CPU 30초)으로 올려 재생성이 끝까지 돌게 한다.
  2. `@opennextjs/cloudflare` 가 재생성을 요청 컨텍스트 밖(`ctx.waitUntil`/DO 큐)에서 끝내도록 고쳐진 뒤
     되돌린다(2026-12-03 현재 1.20.19 에 이 수정이 없다 — opennextjs-cloudflare#1464).
- `PUBLIC_REVALIDATE` 를 짧게 되돌릴 때는 화면 revalidate 를 먼저 숫자로 되돌린 뒤에 줄인다.

## 엣지 캐시 — 2026-12-04 (홈 첫 응답 느림)

`x-nextjs-cache: HIT` 는 **OpenNext 의 R2 캐시**이고, Cloudflare CDN 이 HTML 을 캐시한 것은 아니다
(`cf-cache-status` 헤더가 없었다). 그래서 방문마다 Worker 가 R2 에서 HTML 을 읽고 라우팅을 거쳤고,
한국에서 처음 여는 화면은 TTFB 가 1초를 넘겼다(사용자 제보 1.3~2.0초).

두 겹으로 고쳤다.

1. `next.config.js` — 공개 화면에 `Cache-Control: public, max-age=0, s-maxage=86400, stale-while-revalidate=86400`.
   개인·운영 경로(`/me`·`/calculator/*`·`/admin`·`/api/*`·`/auth/*`·`/mypage`)는 `private, no-store` 그대로다.
2. `web/worker.ts` — OpenNext Worker 앞에 **Cache API(`caches.default`)** 한 겹.
   - `GET` + 화이트리스트(홈·목록·상세·자금·비교·커뮤니티·정책 화면·sitemap/rss/llms)만 캐시한다.
   - `Set-Cookie` 응답은 저장하지 않고, 개인 경로는 목록에 없어 통과만 한다.
   - 캐시 키에 **배포 판(`x-build-id`, `GITHUB_SHA`)** 을 넣는다 — 재배포하면 새 HTML 을 쓰고,
     그 전까지는 POP 캐시가 유지된다(하루 상한).
   - `wrangler.jsonc` 의 `main` 이 `worker.ts` 다 — 그 안에서 `.open-next/worker.js` 를 그대로 부른다.

되돌리려면 `wrangler.jsonc` 의 `main` 을 `.open-next/worker.js` 로 되돌리고 `worker.ts` 를 지운다
(헤더만 남겨도 Cloudflare Cache Rule 을 켜면 콘텐츠는 캐시된다).

## 2026-12-16 — 캐시가 빈 요청이 CPU 를 넘기지 않게 (목록 500 → 정상)

12-16 아침 점검이 잡은 것: 배포 직후 `/programs` 가 **500**, `/api/programs`·`/llms.txt` 가 **503/500**,
상세는 간헐 **503**. 배포 로그에는 `incremental-cache … put: …(10001)`(R2 쓰기 내부 오류, 재시도)과
`A DurableObjectNamespace … no such Durable Object class is exported` 경고가 남아 있었다.
그래서 R2 캐시가 빈 요청은 Worker 가 그 자리에서 다시 그리는데, **그 한 번이 10ms 를 크게 넘겼다.**

무엇이 그렇게 무거웠나 (실측, node 22 · 같은 스냅샷 337행)

| 하는 일 | 전 | 지금 |
| --- | --- | --- |
| `getPrograms()` — Supabase 조회 + 337행 다듬기(글꼴 깨짐·반복 문구) | **63ms** | 시작할 때 1회(약 40ms) |
| 브라우저로 넘기는 카드 | 202장 · **306KB**(HTML 569KB) | 첫 20장 · **33KB**(HTML 97KB) |
| 요청 때 하는 일 | 위 전부 | 자르기 + 날짜로 마감 세기 **0.2ms** |

바꾼 것

1. `web/lib/program-list.ts` — 목록·API·llms.txt 가 쓰는 카드 목록(`CARD_ITEMS`)을 **모듈이 처음 로드될 때
   한 번** 만든다(스냅샷 `data/programs.json` 기준). 요청 때는 `firstPage()` 로 자르고 `listCounts()` 로
   마감만 센다. 상세의 유사 공고도 같은 목록(`RELATED_POOL`)에서 고른다 — 상세가 그릴 때마다 63ms 를
   쓰던 자리다.
2. `/programs` — 서버는 **마감되지 않은 첫 20장**만 그리고(색인 링크 유지), 나머지는 화면이 붙은 뒤
   `/api/programs` 에서 100건씩 받아 이어 붙인다(`ProgramsBrowser`). 첫 20장은 화면이 거르는 것과
   같은 규칙으로 고른다 — 마감임박순 앞쪽은 이미 마감된 글이라, 그냥 앞에서 자르면 첫 화면이 빈다.
3. `/api/programs` — `getPrograms()` 대신 미리 만든 목록에서 잘라 낸다(`apiItems`). `offset` 은 **응답에
   들어가는 목록**(기본=신청 가능한 공고)의 순번이다. 응답에 화면이 카드로 그릴 값(`summary`·`blurb`·
   `views`·`hashtags`·`hasDocuments`·`limitRaw`)을 더했다(기존 필드는 그대로).
4. `/llms.txt` — 공고마다 붙이던 원문 요약 160자를 뺐다(124KB → **52KB**). 상위 30건에 이름·마감·한도·
   지역·분야를, 나머지는 이름·기간만 적는다. 주소·구역 구조는 그대로다.
5. `worker.ts` — **RSC·prefetch 요청은 캐시하지 않는다**(전에는 `?_rsc=` 프리페치가 캐시된 HTML 을 받아
   콘솔 오류가 났다). 캐시 키는 `CF_VERSION_METADATA.id`(배포 판)로 잡고, `DOQueueHandler` 를
   엔트리포인트에서 **직접** 내보낸다(복지모아 `edge-cache.mjs` 와 같은 모양).

데이터 최신성: 목록 화면·API 는 이제 **저장소 스냅샷**을 읽는다. 스냅샷은 수집(`collect.yml`)과 AI 반영
(`ai-apply.yml`) 뒤 `ai-snapshot` 이 DB 기준으로 맞추고, 반영이 있으면 곧바로 재배포하므로 배포 시점에는
DB 와 같다. DB 만 손으로 고친 값은 다음 수집·반영 전까지 화면에 나가지 않는다(상세는 지금도 DB 를 읽는다).

되돌리려면 `app/programs/page.tsx` 가 `getPrograms()` 를 다시 부르고 `ProgramsBrowser` 가 카드 전체를
받게 하면 된다 — 다만 캐시가 빈 요청에서 63ms 를 다시 쓰므로 같은 500/503 이 돌아온다.
