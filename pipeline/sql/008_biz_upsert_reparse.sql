-- 008 — 원문 지문이 같아도 파싱이 고친 값을 DB 에 반영한다 (2026-12-10)
--
-- 왜: `biz_upsert_program` 은 content_hash 가 같으면 views 만 갱신하고 끝냈다.
--     그런데 content_hash 는 제목·신청기간·요약·대상·주소만 본다(models.NormalizedProgram.content_hash).
--     그래서 **분류·지역·소관기관·연락처·신청방법·해시태그·첨부 목록**처럼 파싱 규칙을 고쳐서
--     달라지는 값은, 출처가 원문을 바꾸기 전까지 DB 에 낡은 채로 남았다.
--     (2026-12-10 네 사이트 점검: 교원·공공임대는 같은 구멍을 SQL 업서트에서, 복지모아는 수집 단계에서 고쳤다)
--
-- 바뀌는 것: 같은 지문(unchanged)일 때도 위 필드를 **실제로 달라졌을 때만** 새 값으로 맞춘다.
--     * 새 값이 비어 있으면 기존 값을 남긴다 — 빈 값으로 지우지 않는다(coalesce 정책 그대로).
--     * 값이 달라졌으면 refined_at 을 비워 해설을 다시 만들게 한다 — 화면과 해설이 같은 값을 보게.
--       (첨부 본문(attachment_hash)이 바뀌었을 때 refined_at 을 비우던 규칙에 이 경우를 더한다)
--     * status 는 건드리지 않는다 — 마감 처리는 expire_programs 가 날짜로 맡고, pending·skipped 는 AI 게이트다.
--     * apply_start·apply_end·name·summary·target·url 은 content_hash 안에 있어 여기 올 일이 없다(바뀌면 'updated' 분기).
--
-- 실행: Supabase SQL Editor 에서 이 파일 하나만 실행한다(함수 교체만 하므로 데이터는 그대로, 두 번 실행해도 같다).
--     실행하지 않아도 파이프라인은 그대로 돈다 — 다만 파싱이 고친 값이 원문 변경 전까지 화면에 닿지 않는다.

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
  v_reparsed boolean := false;  -- 파싱 규칙이 좋아져 값이 실제로 달라졌는가
begin
  select content_hash into v_existing_hash from public.biz_programs where id = v_id;

  if v_existing_hash is null then
    insert into public.biz_programs (
      id, source, source_id, name, url, category, subcategory, region, provider, agency,
      contact, target, summary, apply_method, apply_start, apply_end, status, views,
      hashtags, attachments, updated_at, extra, content_hash,
      attachment_text, attachment_meta, attachment_hash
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
      coalesce(payload->'extra', '{}'::jsonb), v_hash,
      coalesce(payload->>'attachment_text',''),
      coalesce(payload->'attachment_meta', '[]'::jsonb),
      coalesce(payload->>'attachment_hash','')
    );
    return 'inserted';
  end if;

  if v_existing_hash = v_hash then
    -- 원문은 그대로다. 파싱 규칙이 좋아져 달라졌을 수 있는 칸만 새 값과 견준다(빈 값은 '안 바뀐 것').
    select
         (coalesce(payload->>'category','')     <> '' and payload->>'category'     is distinct from category)
      or (coalesce(payload->>'subcategory','')  <> '' and payload->>'subcategory'  is distinct from subcategory)
      or (coalesce(payload->>'region','')       <> '' and payload->>'region'       is distinct from region)
      or (coalesce(payload->>'provider','')     <> '' and payload->>'provider'     is distinct from provider)
      or (coalesce(payload->>'agency','')       <> '' and payload->>'agency'       is distinct from agency)
      or (coalesce(payload->>'contact','')      <> '' and payload->>'contact'      is distinct from contact)
      or (coalesce(payload->>'apply_method','') <> '' and payload->>'apply_method' is distinct from apply_method)
      or (jsonb_array_length(coalesce(payload->'hashtags','[]'::jsonb)) > 0
          and coalesce(array(select jsonb_array_elements_text(payload->'hashtags')), '{}'::text[]) is distinct from hashtags)
      or (jsonb_array_length(coalesce(payload->'attachments','[]'::jsonb)) > 0
          and payload->'attachments' is distinct from attachments)
      or (coalesce(payload->'extra','{}'::jsonb) <> '{}'::jsonb
          and (coalesce(extra,'{}'::jsonb) || payload->'extra') is distinct from extra)
    into v_reparsed
    from public.biz_programs where id = v_id;

    update public.biz_programs
       set views = coalesce((payload->>'views')::int, views),
           category     = case when coalesce(payload->>'category','')     <> '' then payload->>'category'     else category     end,
           subcategory  = case when coalesce(payload->>'subcategory','')  <> '' then payload->>'subcategory'  else subcategory  end,
           region       = case when coalesce(payload->>'region','')       <> '' then payload->>'region'       else region       end,
           provider     = case when coalesce(payload->>'provider','')     <> '' then payload->>'provider'     else provider     end,
           agency       = case when coalesce(payload->>'agency','')       <> '' then payload->>'agency'       else agency       end,
           contact      = case when coalesce(payload->>'contact','')      <> '' then payload->>'contact'      else contact      end,
           apply_method = case when coalesce(payload->>'apply_method','') <> '' then payload->>'apply_method' else apply_method end,
           hashtags     = case when jsonb_array_length(coalesce(payload->'hashtags','[]'::jsonb)) > 0
                               then array(select jsonb_array_elements_text(payload->'hashtags'))
                               else hashtags end,
           attachments  = case when jsonb_array_length(coalesce(payload->'attachments','[]'::jsonb)) > 0
                               then payload->'attachments'
                               else attachments end,
           extra        = case when coalesce(payload->'extra','{}'::jsonb) <> '{}'::jsonb
                               then coalesce(extra,'{}'::jsonb) || payload->'extra'
                               else extra end,
           refined_at = case
             when v_reparsed then null
             when coalesce(payload->>'attachment_hash','') <> ''
                  and coalesce(payload->>'attachment_hash','') <> coalesce(attachment_hash,'') then null
             else refined_at end,
           attachment_text = case when coalesce(payload->>'attachment_text','') <> '' then payload->>'attachment_text' else attachment_text end,
           attachment_meta = case when payload ? 'attachment_meta' then coalesce(payload->'attachment_meta', attachment_meta) else attachment_meta end,
           attachment_hash = case when coalesce(payload->>'attachment_hash','') <> '' then payload->>'attachment_hash' else attachment_hash end
     where id = v_id;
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
    attachment_text = case when coalesce(payload->>'attachment_text','') <> '' then payload->>'attachment_text' else attachment_text end,
    attachment_meta = case when payload ? 'attachment_meta' then coalesce(payload->'attachment_meta', attachment_meta) else attachment_meta end,
    attachment_hash = case when coalesce(payload->>'attachment_hash','') <> '' then payload->>'attachment_hash' else attachment_hash end,
    -- 원문이 바뀌었으면 해설을 다시 만들도록 표시한다
    refined_at = null,
    deleted_at = null
  where id = v_id;
  return 'updated';
end;
$$;

revoke all on function public.biz_upsert_program(jsonb) from public, anon, authenticated;
grant execute on function public.biz_upsert_program(jsonb) to service_role;
