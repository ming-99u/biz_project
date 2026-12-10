-- 007 — 공고문 전문 저장: 첨부에서 뽑은 본문을 자르지 않고 둔다 (2026-12-08)
--
-- 왜: `biz_programs.attachment_text` 는 git 에 커밋되는 스냅샷(web/data/programs.json·queue.json)에서 올라오므로
--     발췌(1,500자)뿐이다. AI 가 상세 해설을 쓸 때는 원문을 끝까지 읽어야 한다 — 전문은 DB 에만 두는 새 표에 넣고,
--     AI 2차 가공(ai_refine)이 여기서 읽어 조각으로 끊어 보낸다(docs/ai-refine.md). 화면은 이 표를 읽지 않는다.
--
-- 바뀌는 것: 새 표 하나(biz_program_sources)와 정리 함수 하나(biz_prune_program_sources).
--     biz_programs 와 그 함수·뷰·정책은 그대로다. gov_project 표는 건드리지 않는다.
--     * FK 를 걸지 않는다 — 새 공고는 전문(collect.yml 의 sources-apply)이 먼저 들어오고,
--       biz_programs 행은 30분 뒤 apply-refined.yml 이 넣는다.
--     * RLS 를 켜고 공개 정책을 만들지 않는다 = service_role(수집·AI 가공)만 읽고 쓴다.
--
-- 실행: Supabase SQL Editor 에서 이 파일을 그대로 실행한다(멱등 — 다시 돌려도 같다).
--     실행 전에도 파이프라인은 돈다 — 표가 없으면 전문이 없는 것으로 보고 AI 는 발췌로 새 글만 쓴다
--     (이미 공개된 글의 다시 쓰기는 전문이 채워질 때까지 기다린다). 실행하면 그날 수집분부터 전문이 쌓이고,
--     예전 글은 `source-refill` 이 하루 10건씩 채운다.

create table if not exists public.biz_program_sources (
  program_id      text primary key,                      -- biz_programs.id ("출처:공고번호")
  text            text not null default '',              -- 읽은 첨부 본문 전부(파일마다 "[파일명]" 머리표). 못 읽었으면 ''
  meta            jsonb not null default '[]'::jsonb,    -- 파일별 추출 정보 — full(새 방식으로 처리 끝)·ok·chars·warning·truncated·tries(리필 실패 횟수)
  attachment_hash text not null default '',              -- text 의 지문 — AI 가 읽은 뒤 바뀌었는지 본다(guide.source_hash)
  updated_at      timestamptz not null default now()
);

alter table public.biz_program_sources enable row level security;
-- 공개 정책을 만들지 않는다 = service_role 외에는 읽을 수 없다(fail-closed).
revoke all on public.biz_program_sources from anon, authenticated;

-- ── 정리 — 다시 읽을 일이 없는 전문을 지운다 ───────────────────────
-- 마감(closed)·삭제·신청기간이 지난 공고의 전문, 그리고 2주 넘게 biz_programs 에 들어오지 않은 전문
-- (검증 미달로 DB 에 오르지 못한 공고). 매일 마감 처리(apply-refined 의 expire) 뒤에 파이프라인이 부른다.
-- 다시 열린 공고는 전문이 없는 글로 잡혀 source-refill 이 다시 채운다.
create or replace function public.biz_prune_program_sources()
returns integer
language sql
security definer
set search_path = public
as $$
  with gone as (
    delete from public.biz_program_sources s
     where exists (
             select 1 from public.biz_programs p
              where p.id = s.program_id
                and (p.status = 'closed' or p.deleted_at is not null or p.apply_end < current_date)
           )
        or (
             s.updated_at < now() - interval '14 days'
             and not exists (select 1 from public.biz_programs p where p.id = s.program_id)
           )
    returning 1
  )
  select count(*)::integer from gone;
$$;

revoke all on function public.biz_prune_program_sources() from public, anon, authenticated;
grant execute on function public.biz_prune_program_sources() to service_role;
