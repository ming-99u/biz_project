-- ══════════════════════════════════════════════════════════════════
-- biz_project — 웹 후기 글: 출처 구분 · 후기 1건 = 글 1건 · '웹 후기' 라벨 (003)
--
-- 복지알리미(gov_project)의 026_community_source_type.sql + 032_community_web_reviews.sql 을
-- 비즈모아 구조(biz_community_posts)에 맞춰 한 파일로 옮긴 것이다. 모든 이름에 `biz_` 가 붙어 있고
-- gov_project 의 테이블·제약은 건드리지 않는다(같은 Supabase 프로젝트를 쓴다).
--
-- 왜 필요한가
--   웹에 공개된 신청 후기를 우리 말로 정리해 해설(guide.reviews)에 싣고, 그 후기를 후기 게시판에도 올린다.
--   · 후기 **1건 = 글 1건**. 여러 사람의 후기를 한 글로 합치면 한 사람이 여러 경우를 겪은 것처럼 읽히고
--     말투도 글 안에서 바뀐다(2026-11-30 사용자 지적 — 복지모아에서 같은 문제를 고쳤다).
--   · 글은 **'웹 후기'** 로 표시한다. 회원이 쓴 글('익명')처럼 꾸미지 않는다.
--   · 원문 링크·사이트 이름·작성자 이름은 글에 싣지 않는다(해설의 site·url 칸에만).
--
-- 무엇을 바꾸나
--   1) member_id 를 NULL 허용 — 웹 후기 글에는 회원이 없다(시스템이 쓴 글).
--   2) source_type — 'member'(기본, 회원 작성) | 'web_summary'(웹 후기 글). 웹 코드가 이미 이 칸을 읽는다.
--   3) source_key — 글이 어느 후기에서 왔는지 맞추는 내부 키(원문 주소 sha1 앞 16자). 화면에 나가지 않는다.
--   4) 사업별 1건 제한 대신 **(사업, source_key) 유니크** — 같은 사업의 서로 다른 후기는 각각 글 1건,
--      같은 원문은 한 번만.
--   5) 웹 후기 글의 author_label 을 '웹 후기' 로 맞추고, 그 라벨이 아닌 웹 후기 글은 못 쓰게 제약을 건다.
--
-- 안전성
--   · 멱등: IF NOT EXISTS / DROP ... IF EXISTS — 다시 돌려도 무해.
--   · 기존 회원 글의 제목·본문은 건드리지 않는다. 회원 글은 source_type 기본값이 'member' 라 영향이 없다.
--   · 이 파일을 실행하지 않아도 사이트는 뜬다 — 웹은 source_type 칸이 없으면 그 칸만 빼고 읽고,
--     파이프라인은 게시판 글 적재만 건너뛴다(결과에 이 파일 이름 안내). 해설 저장·회원 글은 영향이 없다.
--
-- 실행: Supabase SQL Editor 에서 이 파일 전체를 1회 실행.
--      sql/001_biz_schema.sql · sql/002_biz_community.sql 을 먼저 실행해 두어야 한다.
-- 확인용 (따로 실행)
--   select coalesce(author_label,'-'), source_type, count(*), count(source_key)
--     from public.biz_community_posts group by 1,2;
-- ══════════════════════════════════════════════════════════════════

-- ── 1) 시스템(파이프라인) 글은 회원이 없다 ─────────────────────
alter table public.biz_community_posts alter column member_id drop not null;

comment on column public.biz_community_posts.member_id is
  '글쓴 회원. NULL 이면 시스템(파이프라인)이 올린 웹 후기 글';

-- ── 2) 출처 구분 ─────────────────────────────────────────────
alter table public.biz_community_posts
  add column if not exists source_type text not null default 'member';

comment on column public.biz_community_posts.source_type is
  'member = 회원이 직접 쓴 글(기본) / web_summary = 파이프라인이 올린 웹 후기 글(화면에 ''웹 후기'' 로 표시)';

alter table public.biz_community_posts drop constraint if exists biz_community_posts_source_type_check;
alter table public.biz_community_posts
  add constraint biz_community_posts_source_type_check
  check (source_type in ('member', 'web_summary')) not valid;

-- 회원 글은 반드시 회원이 있어야 한다(웹 후기 글만 NULL)
alter table public.biz_community_posts drop constraint if exists biz_community_posts_member_or_summary;
alter table public.biz_community_posts
  add constraint biz_community_posts_member_or_summary
  check (source_type <> 'member' or member_id is not null) not valid;

-- ── 3) 원문 키 ──────────────────────────────────────────────
alter table public.biz_community_posts
  add column if not exists source_key text;

comment on column public.biz_community_posts.source_key is
  '웹 후기 글이 어느 후기에서 왔는지 맞추는 내부 키(원문 주소 sha1 앞 16자). 화면에 나가지 않는다. 회원 글은 NULL';

-- ── 4) 후기 1건 = 글 1건 ─────────────────────────────────────
-- 예전 사업별 1건 제한(있다면)을 풀고, (사업, 원문 키) 로 중복을 막는다
drop index if exists public.uq_biz_community_posts_web_summary;
drop index if exists public.uq_biz_community_posts_web_review;

create unique index if not exists uq_biz_community_posts_web_review
  on public.biz_community_posts (program_id, source_key)
  where source_type = 'web_summary' and program_id is not null and source_key is not null;

-- 같은 원문이 다른 사업에 이미 실렸는지 찾는 조회용
create index if not exists biz_community_posts_source_key_idx
  on public.biz_community_posts (source_key)
  where source_type = 'web_summary' and source_key is not null;

-- 파이프라인이 "웹 후기 글이 있는 사업"을 빨리 찾도록
create index if not exists biz_community_posts_web_summary_idx
  on public.biz_community_posts (updated_at desc nulls last)
  where source_type = 'web_summary';

-- ── 5) 표시 라벨 ────────────────────────────────────────────
update public.biz_community_posts
   set author_label = '웹 후기'
 where source_type = 'web_summary'
   and author_label is distinct from '웹 후기';

alter table public.biz_community_posts drop constraint if exists biz_community_posts_web_review_label;
alter table public.biz_community_posts
  add constraint biz_community_posts_web_review_label
  check (source_type <> 'web_summary' or author_label = '웹 후기');
