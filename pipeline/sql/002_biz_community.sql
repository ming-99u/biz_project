-- ══════════════════════════════════════════════════════════════════
-- biz_project — 회원·후기 게시판 (002)
--
-- 복지알리미(gov_project)의 members · community_posts · community_comments 를
-- 비즈모아용으로 옮긴 것이다. 규칙대로 모든 이름에 `biz_` 를 붙이고, gov_project 의
-- 테이블·함수·트리거는 만들지도 고치지도 않는다 (같은 Supabase 프로젝트를 쓴다).
--
-- 이 파일이 없어도 사이트는 뜬다 — 게시판은 "준비 중" 빈 목록으로, 로그인은 실패로 끝난다.
-- 실행: Supabase SQL Editor 에서 이 파일 전체를 1회 실행 (멱등 — 다시 돌려도 같다).
--      sql/001_biz_schema.sql 을 먼저 실행해 두어야 한다(biz_programs).
--
-- 2026-11-30 추가. 웹 쪽 대응
--   lib/db-member.ts   — biz_members
--   lib/community.ts   — biz_community_posts·biz_community_comments·biz_programs
-- ══════════════════════════════════════════════════════════════════

-- ── 회원 ────────────────────────────────────────────────────────
create table if not exists public.biz_members (
  id                 uuid primary key default gen_random_uuid(),
  email              text,                       -- 카카오는 이메일 동의를 안 받으면 NULL
  name               text,
  password_hash      text,                       -- bcrypt (이메일 가입만)
  social_provider    text not null default 'email',  -- email | kakao | naver | google
  social_id          text,
  email_notify       boolean not null default false,
  active             boolean not null default true,
  is_admin           boolean not null default false,
  -- 동의 시각 (개인정보 보호법 — 수집·국외 이전·만 14세 확인을 따로 받는다)
  agreed_at          timestamptz,
  marketing_agreed_at timestamptz,
  overseas_agreed_at timestamptz,
  age_confirmed_at   timestamptz,
  last_login_at      timestamptz,
  created_at         timestamptz not null default now()
);

-- 같은 이메일로 두 번 가입하지 못하게 (NULL 은 여러 행 허용 — 소셜 계정)
create unique index if not exists biz_members_email_key
  on public.biz_members (lower(email)) where email is not null;
create index if not exists biz_members_social_idx
  on public.biz_members (social_provider, social_id);

-- ── 게시판 글 ───────────────────────────────────────────────────
-- program_id 는 biz_programs.id (text — "bizinfo:PBLN_…"). 공고가 지워져도 글은 남는다(set null).
create table if not exists public.biz_community_posts (
  id            uuid primary key default gen_random_uuid(),
  program_id    text references public.biz_programs(id) on delete set null,
  program_name  text,
  program_slug  text,                            -- 글을 쓸 때의 공고 주소 키(비즈모아는 id 와 같다)
  member_id     uuid not null references public.biz_members(id) on delete cascade,
  author_label  text,                            -- 김○○ — 화면에는 항상 '익명'으로 내보낸다
  category      text not null default 'review',  -- review | suggestion (옛 글은 question 가능)
  title         text not null,
  content       text not null,
  tip_outcome   text,
  tip_duration  text,
  tip_docs      text,
  comment_count integer not null default 0,
  is_hidden     boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz
);

create index if not exists biz_community_posts_created_idx
  on public.biz_community_posts (created_at desc) where is_hidden = false;
create index if not exists biz_community_posts_program_idx
  on public.biz_community_posts (program_id, created_at desc) where is_hidden = false;
create index if not exists biz_community_posts_member_idx
  on public.biz_community_posts (member_id);

-- ── 댓글·답글 ───────────────────────────────────────────────────
create table if not exists public.biz_community_comments (
  id           uuid primary key default gen_random_uuid(),
  post_id      uuid not null references public.biz_community_posts(id) on delete cascade,
  parent_id    uuid references public.biz_community_comments(id) on delete cascade,
  member_id    uuid not null references public.biz_members(id) on delete cascade,
  author_label text,
  content      text not null,
  is_hidden    boolean not null default false,
  created_at   timestamptz not null default now()
);

create index if not exists biz_community_comments_post_idx
  on public.biz_community_comments (post_id, created_at) where is_hidden = false;

-- ── 행 수준 보안 ─────────────────────────────────────────────────
-- 사이트 서버는 service_role 키로만 접근한다(브라우저에서 DB 로 직접 가는 경로 없음).
-- RLS 를 켜 두면 anon 키가 새더라도 테이블이 그대로 열리지 않는다 (fail closed).
alter table public.biz_members            enable row level security;
alter table public.biz_community_posts    enable row level security;
alter table public.biz_community_comments enable row level security;

-- 정책을 하나도 만들지 않는다 — service_role 은 RLS 를 우회하고, 그 밖의 역할은 전부 막힌다.
drop policy if exists biz_members_no_public on public.biz_members;
drop policy if exists biz_posts_no_public on public.biz_community_posts;
drop policy if exists biz_comments_no_public on public.biz_community_comments;

-- ── 운영자 지정 ──────────────────────────────────────────────────
-- 가입한 뒤 Supabase 에서 한 줄로 켠다 (이메일을 넣으면 그 회원이 운영자가 된다).
--   update public.biz_members set is_admin = true where lower(email) = '본인주소';
-- 환경변수 ADMIN_EMAILS 로도 운영자가 될 수 있지만, DB 플래그가 권장 경로다.

-- ── 댓글 수 캐시 자동 갱신 (선택) ────────────────────────────────
-- 웹(lib/community.ts recountComments)이 이미 세어 넣는다. 직접 SQL 로 지울 때도
-- 숫자가 맞도록 트리거를 둔다 — 실패해도 글·댓글 자체에는 영향이 없다.
create or replace function public.biz_community_recount() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  -- DELETE 에서는 NEW 가 없으므로 TG_OP 로 고른다 (new.post_id 를 그대로 읽으면 오류가 난다)
  target uuid := case when tg_op = 'DELETE' then old.post_id else new.post_id end;
begin
  update public.biz_community_posts p
     set comment_count = (
       select count(*) from public.biz_community_comments c
        where c.post_id = target and c.is_hidden = false
     )
   where p.id = target;
  return null;
end;
$$;

drop trigger if exists biz_community_comments_count on public.biz_community_comments;
create trigger biz_community_comments_count
  after insert or update or delete on public.biz_community_comments
  for each row execute function public.biz_community_recount();
