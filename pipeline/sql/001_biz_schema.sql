-- ══════════════════════════════════════════════════════════════════
-- biz_project — 사장님 정책자금 알리미  (Supabase, gov_project 와 같은 프로젝트 공유)
--
-- 규칙: 이 사이트의 모든 테이블은 `biz_` 로 시작한다.
--       gov_project 의 기존 테이블(programs, community_posts, refine_rules …)은
--       이 파일에서 절대 만들지도, 고치지도, 지우지도 않는다.
--       함수·트리거 이름도 biz_ 접두사를 쓴다.
-- 실행: Supabase SQL Editor 에서 이 파일 전체를 1회 실행(멱등 — 다시 돌려도 같다).
-- ══════════════════════════════════════════════════════════════════

-- ── 공고 ────────────────────────────────────────────────────────
create table if not exists public.biz_programs (
  id              text primary key,            -- "bizinfo:PBLN_000000000128155"
  source          text not null,               -- bizinfo | kstartup
  source_id       text not null,
  name            text not null,
  url             text not null default '',
  category        text not null default '',    -- 금융·경영·창업 …
  subcategory     text not null default '',
  region          text not null default '전국',
  provider        text not null default '',    -- 소관기관
  agency          text not null default '',    -- 수행기관
  contact         text not null default '',
  target          text not null default '',
  summary         text not null default '',
  apply_method    text not null default '',
  apply_start     date,
  apply_end       date,
  status          text not null default 'unknown',  -- open | soon | closed | unknown
  views           integer not null default 0,
  hashtags        text[] not null default '{}',
  attachments     jsonb not null default '[]'::jsonb,
  updated_at      timestamptz,
  extra           jsonb not null default '{}'::jsonb,
  content_hash    text not null default '',
  -- 2차 가공(해설) 필드 — 파이프라인이 채운다
  guide           jsonb,
  refined_at      timestamptz,
  deleted_at      timestamptz,
  created_at      timestamptz not null default now(),
  constraint biz_programs_source_id_key unique (source, source_id)
);

create index if not exists biz_programs_status_idx on public.biz_programs (status, apply_end);
create index if not exists biz_programs_category_idx on public.biz_programs (category);
create index if not exists biz_programs_views_idx on public.biz_programs (views desc);
create extension if not exists pg_trgm;
create index if not exists biz_programs_name_trgm_idx on public.biz_programs using gin (name gin_trgm_ops);

-- ── 정책자금 상품 (분기 금리표) ─────────────────────────────────
-- 화면의 기본 데이터는 web/lib/funds.ts 이고, 분기 갱신 이력·알림을 위해 DB 에도 둔다.
create table if not exists public.biz_funds (
  id                text primary key,          -- general-stability …
  quarter           text not null,             -- "2026Q4"
  name              text not null,
  channel           text not null,             -- 직접대출 | 대리대출
  fund_group        text not null,             -- 성장기반자금 | 일반경영안정자금 | 특별경영안정자금
  base_rate         numeric(5,2),
  spread_rate       numeric(5,2),
  rate              numeric(5,2) not null,
  rate_type         text not null,             -- 변동 | 고정
  limit_annual_manwon integer,
  limit_text        text not null default '',
  term_text         text not null default '',
  repay_text        text not null default '',
  target            text not null default '',
  prefers_applicable boolean not null default true,
  note              text,
  source_url        text not null default '',
  effective_from    date,
  updated_at        timestamptz not null default now()
);

-- ── 수집 실행 기록 ──────────────────────────────────────────────
create table if not exists public.biz_collect_runs (
  id            bigserial primary key,
  source        text not null,
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  fetched       integer not null default 0,
  inserted      integer not null default 0,
  updated       integer not null default 0,
  skipped       integer not null default 0,
  ok            boolean not null default false,
  message       text not null default ''
);

-- ── 2차 가공 규칙 (해설 문구·제외 기준) ─────────────────────────
create table if not exists public.biz_refine_rules (
  id          text primary key,
  version     integer not null default 1,
  body        jsonb not null,
  active      boolean not null default false,
  note        text not null default '',
  created_at  timestamptz not null default now()
);

-- ── RLS ────────────────────────────────────────────────────────
-- 공고·상품은 공개 읽기만. 쓰기는 service_role(수집 파이프라인)만 한다.
alter table public.biz_programs      enable row level security;
alter table public.biz_funds         enable row level security;
alter table public.biz_collect_runs  enable row level security;
alter table public.biz_refine_rules  enable row level security;

drop policy if exists biz_programs_public_read on public.biz_programs;
create policy biz_programs_public_read on public.biz_programs
  for select using (deleted_at is null);

drop policy if exists biz_funds_public_read on public.biz_funds;
create policy biz_funds_public_read on public.biz_funds
  for select using (true);

-- 실행 기록·가공 규칙은 공개 정책을 만들지 않는다 = service_role 외에는 읽을 수 없다(fail-closed).

-- ── 멱등 적재 함수 — 같은 공고를 다시 넣어도 결과가 같다 ─────────
create or replace function public.biz_upsert_program(payload jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id text := payload->>'id';
  v_hash text := coalesce(payload->>'content_hash', '');
  v_existing_hash text;
begin
  select content_hash into v_existing_hash from public.biz_programs where id = v_id;

  if v_existing_hash is null then
    insert into public.biz_programs (
      id, source, source_id, name, url, category, subcategory, region, provider, agency,
      contact, target, summary, apply_method, apply_start, apply_end, status, views,
      hashtags, attachments, updated_at, extra, content_hash
    ) values (
      v_id, payload->>'source', payload->>'source_id', payload->>'name', coalesce(payload->>'url',''),
      coalesce(payload->>'category',''), coalesce(payload->>'subcategory',''), coalesce(payload->>'region','전국'),
      coalesce(payload->>'provider',''), coalesce(payload->>'agency',''), coalesce(payload->>'contact',''),
      coalesce(payload->>'target',''), coalesce(payload->>'summary',''), coalesce(payload->>'apply_method',''),
      nullif(payload->>'apply_start','')::date, nullif(payload->>'apply_end','')::date,
      coalesce(payload->>'status','unknown'), coalesce((payload->>'views')::int, 0),
      coalesce(array(select jsonb_array_elements_text(payload->'hashtags')), '{}'),
      coalesce(payload->'attachments', '[]'::jsonb),
      nullif(payload->>'updated_at','')::timestamptz,
      coalesce(payload->'extra', '{}'::jsonb), v_hash
    );
    return 'inserted';
  end if;

  if v_existing_hash = v_hash then
    -- 내용이 같다: 조회수만 갱신한다(해설은 건드리지 않는다)
    update public.biz_programs set views = coalesce((payload->>'views')::int, views) where id = v_id;
    return 'unchanged';
  end if;

  update public.biz_programs set
    name = payload->>'name',
    url = coalesce(payload->>'url', url),
    category = coalesce(payload->>'category', category),
    subcategory = coalesce(payload->>'subcategory', subcategory),
    region = coalesce(payload->>'region', region),
    provider = coalesce(payload->>'provider', provider),
    agency = coalesce(payload->>'agency', agency),
    contact = coalesce(payload->>'contact', contact),
    target = coalesce(payload->>'target', target),
    summary = coalesce(payload->>'summary', summary),
    apply_method = coalesce(payload->>'apply_method', apply_method),
    apply_start = nullif(payload->>'apply_start','')::date,
    apply_end = nullif(payload->>'apply_end','')::date,
    status = coalesce(payload->>'status', status),
    views = coalesce((payload->>'views')::int, views),
    hashtags = coalesce(array(select jsonb_array_elements_text(payload->'hashtags')), hashtags),
    attachments = coalesce(payload->'attachments', attachments),
    updated_at = nullif(payload->>'updated_at','')::timestamptz,
    extra = coalesce(payload->'extra', extra),
    content_hash = v_hash,
    -- 원문이 바뀌었으면 해설을 다시 만들도록 표시한다
    refined_at = null,
    deleted_at = null
  where id = v_id;
  return 'updated';
end;
$$;

revoke all on function public.biz_upsert_program(jsonb) from public, anon, authenticated;
grant execute on function public.biz_upsert_program(jsonb) to service_role;
