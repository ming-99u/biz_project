# 방문 측정 (GA4) — 비즈모아

운영자 화면 `/admin/analytics` 의 **위쪽 칸**은 GA4 데이터 API 로 읽은 방문 통계다.
아래쪽 애드센스 칸은 `ADSENSE_*` 값이 따로 있어야 채워진다(README 의 `lib/adsense-report.ts` 주석 참고).

```
브라우저 방문 ──(NEXT_PUBLIC_GA_ID, 운영 빌드에만)──▶ GA4 속성
                                                     │  Data API (서비스 계정)
                                                     ▼
                                    /admin/analytics (lib/ga-report.ts)
```

## 1. 태그 — 방문을 세는 쪽

| 값 | 어디에 | 무엇 |
|---|---|---|
| `NEXT_PUBLIC_GA_ID` | GitHub → Settings → Variables (`G-…`) | GA4 웹 데이터 스트림의 측정 ID |

- `web/app/layout.tsx` 가 **운영 배포에서만** 태그를 켠다(`NODE_ENV=production`, 로컬 확인은 `web/.env.local` 에 `GA_DEBUG=1`).
- `cloudflare-deploy.yml` 은 `main` 빌드에만 이 값을 넣는다 — 미리보기 Worker(`biz-project-preview`) 방문이 통계에 섞이지 않게.
- 화면 이동은 `web/components/Analytics.tsx` 가 직접 `page_view` 로 보낸다(SPA 이동도 한 번씩). 같은 경로는 두 번 세지 않는다.
- 모든 `page_view` 에 `page_type` 을 붙인다(`web/lib/page-type.ts`).

### page_type 값

| 값 | 화면 |
|---|---|
| `home` | `/` |
| `programs` | `/programs` (지원사업 목록) |
| `detail` | `/programs/:id`, `/programs/:id/download` |
| `funds` | `/funds` (정책자금 금리표) |
| `calculator` | `/calculator`, `/calculator/repay`, `/calculator/refinance` |
| `selfcheck` | `/me` (3분 자가진단) |
| `compare` | `/compare`, `/compare/:slug` |
| `community` | `/community`, `/community/:id` |
| `trust` | `/about`, `/contact`, `/terms`, `/privacy` |
| `account` | `/mypage`, `/auth/*`, `/admin/*` |
| `other` | 그 밖(사이트맵·robots·RSS 등) |

**GA4 관리 › 맞춤 정의** 에서 `page_type` 을 **이벤트 범위** 맞춤 측정기준으로 한 번 등록해야
`/admin/analytics` 의 「페이지 유형별 페이지뷰」가 채워진다. 등록 전에는 그 칸이 "맞춤 측정기준 미등록" 안내로 남는다
(다른 숫자는 그대로 나온다).

## 2. 조회 — 운영자 화면이 숫자를 읽는 쪽

| 값 | 어디에 | 무엇 |
|---|---|---|
| `GA_PROPERTY_ID` | GitHub **Secrets** | GA4 속성 ID (관리 › 속성 설정의 숫자) |
| `GA_SERVICE_ACCOUNT_JSON` | GitHub **Secrets** | 서비스 계정 키 JSON (파일 내용 그대로 또는 base64) |

두 값은 배포 워크플로가 **운영 Worker 의 비밀값**으로 넣는다(빌드 때가 아니라 요청 때 읽으므로 시크릿이어야 한다).
화면에는 값이 아니라 안내만 남는다 — 저장소·로그에 값이 찍히지 않는다.

1. Google Cloud 콘솔에서 프로젝트를 만들고 **Analytics Data API** 를 켠다.
2. 서비스 계정을 만들고 키(JSON)를 내려받는다.
3. GA4 관리 › **속성 액세스 관리** 에서 서비스 계정 이메일(`…@….iam.gserviceaccount.com`)에 **뷰어** 권한을 준다.
4. GitHub Secrets 에 `GA_PROPERTY_ID`·`GA_SERVICE_ACCOUNT_JSON` 을 넣고 Actions → Run workflow(또는 main push).

값이 없거나 권한이 없으면 `/admin/analytics` 는 그 칸만 안내로 두고 나머지 운영 화면은 그대로 동작한다.
`?fresh=1` 은 10분 캐시를 건너뛰고 다시 읽는다(GA API 할당량 보호를 위해 기본은 10분 캐시).
