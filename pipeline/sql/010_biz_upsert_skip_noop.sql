-- 010 — 바뀐 게 없으면 행을 다시 쓰지 않는다 (2026-12-21)
--
-- 왜: Supabase 가 2026-12-20 'gov-project 디스크 IO 예산 부족'을 알렸다(네 사이트가 같은 DB).
--     DB 는 83MB 라 읽기는 거의 메모리에서 끝나는데, biz_programs 는 372행에 갱신이 1만 4천 번 넘게 쌓였다.
--     수집이 하루 몇 번씩 모든 글을 biz_upsert_program 으로 보내고, 같은 지문(unchanged)이어도 함수가
--     **언제나** UPDATE 를 했기 때문이다. 그때 attachment_text·attachments·extra·attachment_meta 를 같은 값이라도
--     payload 의 새 값으로 다시 넣어, 긴 칸(TOAST)까지 통째로 새로 쓰였다(첨부 본문 평균 3KB, 큰 글은 수십 KB).
--
-- 바뀌는 것 (unchanged 분기만):
--     * 칸마다 **값이 실제로 다를 때만** 새 값을 넣고, 같으면 기존 값을 그대로 둔다 — 같은 값이면 긴 칸을 다시 쓰지 않는다.
--     * 바뀔 칸이 하나도 없으면 UPDATE 자체를 하지 않는다(조회수까지 같을 때).
--     * 무엇을 언제 바꾸는지(빈 값은 '안 바뀐 것', refined_at 을 비우는 조건, status 는 손대지 않음)는 008 과 같다.
--     * inserted·updated 분기와 돌려주는 값('inserted'·'unchanged'·'updated')도 그대로다.
--
-- 실행: Supabase SQL Editor 에서 이 파일 하나만 실행한다(함수 교체만 하므로 데이터는 그대로, 두 번 실행해도 같다).
--     실행하지 않아도 파이프라인은 그대로 돈다 — 다만 디스크 쓰기가 줄지 않는다.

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
  v_changed boolean := false;   -- unchanged 분기에서 바꿀 칸이 하나라도 있는가 (010)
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

    -- 010: 그 밖에 이 분기가 바꾸는 칸(조회수·첨부 본문·첨부 정보·첨부 지문)도 실제로 다른지 본다
    select v_reparsed
      or (payload->>'views' is not null and (payload->>'views')::int is distinct from views)
      or (coalesce(payload->>'attachment_text','') <> '' and payload->>'attachment_text' is distinct from attachment_text)
      or (payload ? 'attachment_meta' and payload->'attachment_meta' is not null
          and payload->'attachment_meta' is distinct from attachment_meta)
      or (coalesce(payload->>'attachment_hash','') <> '' and payload->>'attachment_hash' is distinct from attachment_hash)
    into v_changed
    from public.biz_programs where id = v_id;

    if not coalesce(v_changed, false) then
      return 'unchanged';  -- 바꿀 게 없다 — 행을 다시 쓰지 않는다
    end if;

    -- 칸마다 값이 다를 때만 새 값, 같으면 기존 값(긴 칸을 다시 쓰지 않는다)
    update public.biz_programs
       set views = case when payload->>'views' is not null
                             and (payload->>'views')::int is distinct from views
                        then (payload->>'views')::int else views end,
           category     = case when coalesce(payload->>'category','')     <> '' and payload->>'category'     is distinct from category     then payload->>'category'     else category     end,
           subcategory  = case when coalesce(payload->>'subcategory','')  <> '' and payload->>'subcategory'  is distinct from subcategory  then payload->>'subcategory'  else subcategory  end,
           region       = case when coalesce(payload->>'region','')       <> '' and payload->>'region'       is distinct from region       then payload->>'region'       else region       end,
           provider     = case when coalesce(payload->>'provider','')     <> '' and payload->>'provider'     is distinct from provider     then payload->>'provider'     else provider     end,
           agency       = case when coalesce(payload->>'agency','')       <> '' and payload->>'agency'       is distinct from agency       then payload->>'agency'       else agency       end,
           contact      = case when coalesce(payload->>'contact','')      <> '' and payload->>'contact'      is distinct from contact      then payload->>'contact'      else contact      end,
           apply_method = case when coalesce(payload->>'apply_method','') <> '' and payload->>'apply_method' is distinct from apply_method then payload->>'apply_method' else apply_method end,
           hashtags     = case when jsonb_array_length(coalesce(payload->'hashtags','[]'::jsonb)) > 0
                                    and coalesce(array(select jsonb_array_elements_text(payload->'hashtags')), '{}'::text[]) is distinct from hashtags
                               then array(select jsonb_array_elements_text(payload->'hashtags'))
                               else hashtags end,
           attachments  = case when jsonb_array_length(coalesce(payload->'attachments','[]'::jsonb)) > 0
                                    and payload->'attachments' is distinct from attachments
                               then payload->'attachments'
                               else attachments end,
           extra        = case when coalesce(payload->'extra','{}'::jsonb) <> '{}'::jsonb
                                    and (coalesce(extra,'{}'::jsonb) || payload->'extra') is distinct from extra
                               then coalesce(extra,'{}'::jsonb) || payload->'extra'
                               else extra end,
           refined_at = case
             when v_reparsed then null
             when coalesce(payload->>'attachment_hash','') <> ''
                  and coalesce(payload->>'attachment_hash','') <> coalesce(attachment_hash,'') then null
             else refined_at end,
           attachment_text = case when coalesce(payload->>'attachment_text','') <> ''
                                       and payload->>'attachment_text' is distinct from attachment_text
                                  then payload->>'attachment_text' else attachment_text end,
           attachment_meta = case when payload ? 'attachment_meta' and payload->'attachment_meta' is not null
                                       and payload->'attachment_meta' is distinct from attachment_meta
                                  then payload->'attachment_meta' else attachment_meta end,
           attachment_hash = case when coalesce(payload->>'attachment_hash','') <> ''
                                       and payload->>'attachment_hash' is distinct from attachment_hash
                                  then payload->>'attachment_hash' else attachment_hash end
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
