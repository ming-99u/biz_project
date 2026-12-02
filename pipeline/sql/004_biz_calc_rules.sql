-- 004: biz_calc_rules — 계산기·금리표 기준값(분기·연 단위로 바뀌는 수치) 표
--
--   왜: 정책자금 기준금리·가산금리·한도·상환기간은 분기마다, 소상공인 기준·대환금리는 해마다 바뀐다.
--       그때마다 웹을 고쳐 배포하지 않도록 DB 에 두고, 웹은 이 표를 기본값(web/data/calc-rules.json) 위에 덮어쓴다.
--
--   누가 쓰나
--     · 웹(서버 컴포넌트) — lib/calc-config.ts 가 service_role 로 읽어 5분 캐시로 금리표·계산기에 넘긴다.
--     · 파이프라인 — `python -m biz_data rules` 가 web/data/calc-rules.json 을 이 표에 넣는다(멱등).
--       매일 07:40 수집의 DB 반영(apply-refined) 끝에도 자동으로 한 번 돌아 파일과 DB 를 맞춘다.
--     · 클로드 데스크톱 — 같은 명령을 돌리거나 SQL Editor 에서 payload 만 고친다.
--
--   payload 모양
--     slug='funds'      → {"baseRate":4.12,"maxPreferentialRate":0.8,"preferentials":[...],"products":[{id,rate,...}], ...}
--     slug='repay'      → {"standard":{"termYears":5,"graceYears":2,"splitRatio":0.7,"splitIntervalMonths":3}, ...}
--     slug='refinance'  → {"rate":4.5,"note":"...","year":2026}
--     slug='self-check' → {"revenueSmallWon":104000000,"creditWeakMax":839,"youthAgeMax":39,"employeeLimits":{...}}
--     **바뀐 칸만** 넣어도 된다 — 웹이 기본값 위에 보이는 칸만 덮어쓴다. 모양이 틀린 값은 무시한다.
--     products 같은 배열은 항목의 id 로 짝을 찾아 그 칸만 바꾼다(순서·일부만 보내도 된다).
--
--   RLS: 정책을 두지 않는다 → service_role 만 읽고 쓴다(서버 전용). 브라우저 anon 키로는 접근 불가.
--
--   실행: Supabase SQL Editor 에 이 파일을 붙여 실행한다(멱등 — 여러 번 실행해도 된다).

create table if not exists public.biz_calc_rules (
  slug           text primary key,
  payload        jsonb not null default '{}'::jsonb,
  effective_from date,
  verified_at    date,
  source_url     text,
  note           text,
  updated_at     timestamptz not null default now()
);

comment on table public.biz_calc_rules is
  '계산기·금리표 기준값(기준금리·상품별 금리·한도·상환구조·소상공인 기준) — 웹이 기본값 위에 덮어쓰고, biz_data rules 명령이 갱신한다';
comment on column public.biz_calc_rules.slug is
  '계산기 주소의 마지막 칸 — funds(/funds) · repay · refinance · self-check(/me)';
comment on column public.biz_calc_rules.payload is
  '기본값(web/data/calc-rules.json)과 같은 모양의 "덮어쓸 칸". 일부만 넣어도 된다';
comment on column public.biz_calc_rules.effective_from is
  '이 기준을 적용하기 시작한 날(예: 분기 금리표 적용일)';
comment on column public.biz_calc_rules.verified_at is
  '값을 확인한 날 — 분기마다 다시 대조할 때가 된 것이다';

alter table public.biz_calc_rules enable row level security;

grant select, insert, update, delete on public.biz_calc_rules to service_role;

create or replace function public.biz_calc_rules_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists biz_calc_rules_touch on public.biz_calc_rules;
create trigger biz_calc_rules_touch
  before update on public.biz_calc_rules
  for each row execute function public.biz_calc_rules_touch();
