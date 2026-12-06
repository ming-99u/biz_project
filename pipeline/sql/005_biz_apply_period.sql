-- 005 — 2차 가공이 공고문에서 읽은 신청기간을 DB 에도 반영한다 (2026-12-06)
--
-- 왜: 기업마당 API `reqstBeginEndDe` 가 변경·수시·융자계획 공고에서 비어 오면
--     `apply_start`·`apply_end` 가 NULL 로 들어와 `/open` 이 그 공고를 "기간 확인"으로 보여 준다.
--     공고문에는 `○ 신청기간 : 2026. 10. 21. ~ 자금 소진 시까지` 처럼 적혀 있는데도
--     `biz_apply_refined` 가 해설(guide)만 쓰고 날짜 칸은 건드리지 않아 화면에 반영되지 않았다.
--     (2026-12-06 라이브: /open 187건 중 75건이 '기간 확인')
--
-- 바뀌는 것: payload 에 apply_start / apply_end / status 가 있으면 그 값으로 갱신한다.
--     빈 문자열이면 기존 값을 그대로 둔다(coalesce + nullif) — API 값을 지우지 않는다.
--     status 는 파이프라인이 "자금 소진 시까지"를 읽었을 때 'always'(상시 접수)로 들어온다.
--
-- 실행: Supabase SQL Editor 에서 이 파일을 그대로 실행한다(함수 교체만 하므로 기존 데이터는 그대로).
--     실행하지 않아도 파이프라인은 오류 없이 돌지만, 해설(guide)의 apply_* 값이
--     DB 날짜 칸에 반영되지 않아 /open 의 "기간 확인"이 줄지 않는다.

create or replace function public.biz_apply_refined(payload jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id text := payload->>'id';
  v_hash text := coalesce(payload->>'content_hash', '');
  v_att text := coalesce(payload->>'attachment_hash', '');
  v_row public.biz_programs%rowtype;
begin
  select * into v_row from public.biz_programs where id = v_id;
  if not found then
    return 'missing';
  end if;
  if v_hash <> '' and v_row.content_hash <> v_hash then
    return 'stale';
  end if;
  if v_att <> '' and coalesce(v_row.attachment_hash, '') <> v_att then
    return 'stale';
  end if;

  update public.biz_programs set
    attachment_summary = coalesce(payload->>'attachment_summary', ''),
    limit_text = coalesce(payload->>'limit_text', ''),
    rate_text = coalesce(payload->>'rate_text', ''),
    exclusions = coalesce(payload->'exclusions', '[]'::jsonb),
    documents = coalesce(payload->'documents', '[]'::jsonb),
    pitfalls = coalesce(payload->'pitfalls', '[]'::jsonb),
    -- 공고문에서 읽은 신청기간(005). 값이 없으면 지금 것을 그대로 둔다.
    apply_start = coalesce(nullif(payload->>'apply_start', '')::date, apply_start),
    apply_end = coalesce(nullif(payload->>'apply_end', '')::date, apply_end),
    status = coalesce(nullif(payload->>'status', ''), status),
    guide = coalesce(payload->'guide', '{}'::jsonb) || jsonb_build_object('attachment_hash', v_att),
    refined_at = now()
  where id = v_id;
  return 'applied';
end;
$$;

revoke all on function public.biz_apply_refined(jsonb) from public, anon, authenticated;
grant execute on function public.biz_apply_refined(jsonb) to service_role;
