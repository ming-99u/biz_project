-- 006 — AI 가 쓴 뒤에만 공개: 공개 전 공고를 공개 읽기 정책(RLS)에서도 뺀다 (2026-12-07)
--
-- 왜: 새 공고는 `status='pending'` 으로 들어가고, AI 가 쓴 해설이 공개 검사를 통과해야
--     공고 상태(open·soon·always·unknown)가 된다. `skipped` 는 올리지 않기로 한 공고다(docs/ai-refine.md).
--     사이트는 조회마다 이 두 값을 빼고 읽지만(web/lib/programs.ts VISIBLE_STATUS_FILTER),
--     `biz_programs_public_read` 정책은 `deleted_at is null` 만 봐서, 공개(anon) 키로 REST 를 직접 부르면
--     공개 전 글(규칙 초안)이 읽힌다. 정책에도 같은 조건을 걸어 문을 두 겹으로 만든다.
--
-- 바뀌는 것: biz_programs 의 공개 읽기 정책 하나. 표·데이터·함수는 그대로다(gov_project 표는 건드리지 않는다).
--     이미 공개된 공고의 status 는 pending·skipped 가 아니므로 보이는 글은 달라지지 않는다.
--     service_role(수집·AI 가공·운영자 화면)은 RLS 를 타지 않으므로 그대로 읽고 쓴다.
--
-- 실행: Supabase SQL Editor 에서 이 파일을 그대로 실행한다(멱등 — 다시 돌려도 같다).
--     실행하지 않아도 사이트에는 공개 전 글이 나오지 않는다. 실행 시점은 병합 전·후 어느 쪽이든 된다.

drop policy if exists biz_programs_public_read on public.biz_programs;
create policy biz_programs_public_read on public.biz_programs
  for select using (deleted_at is null and status not in ('pending', 'skipped'));
