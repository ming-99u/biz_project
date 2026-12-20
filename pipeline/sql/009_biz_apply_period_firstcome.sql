-- 009 — 2차 가공이 종료일을 비운 경우(소진 시까지 보정) DB 에서도 apply_end 를 지운다 (2026-12-20)
--
-- 왜: `128390`(2027년 식품진흥원 기업지원시설·장비 활용)은 기업마당 API 가 `2027-01-04 ~ 2027-01-04` 로 와
--     시작일과 마감일이 같은 날이 됐지만, 공고문·해설은 "지원금 소진 시까지"다. 파이프라인이
--     종료일을 비우고 status='firstcome' 으로 보정하지만, 기존 `biz_apply_refined` 는 빈 값을
--     `coalesce(..., apply_end)` 로 읽어 **기존 날짜를 그대로 둔다** — 그래서 DB 에는 1월 4일 마감이 남는다.
--
-- 바뀌는 것: payload 에 `clear_apply_end: true` 가 있으면 apply_end 를 null 로 만든다.
--     기존 동작(빈 문자열이면 기존 값 유지)은 그대로다 — 이 플래그가 있을 때만 지운다.
--     같은 날 이미 공개된 `128390` 행은 `pipeline/tools/fix_1220_biz_128390.sql` 로 따로 바로잡는다.
--
-- 실행: Supabase SQL Editor 에서 이 파일 하나만 실행한다(함수 교체만 하므로 데이터는 그대로, 두 번 실행해도 같다).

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
    apply_end = case
      when coalesce((payload->>'clear_apply_end')::boolean, false) then null
      else coalesce(nullif(payload->>'apply_end', '')::date, apply_end)
    end,
    status = coalesce(nullif(payload->>'status', ''), status),
    guide = coalesce(payload->'guide', '{}'::jsonb) || jsonb_build_object('attachment_hash', v_att),
    refined_at = now()
  where id = v_id;
  return 'applied';
end;
$$;

revoke all on function public.biz_apply_refined(jsonb) from public, anon, authenticated;
grant execute on function public.biz_apply_refined(jsonb) to service_role;
