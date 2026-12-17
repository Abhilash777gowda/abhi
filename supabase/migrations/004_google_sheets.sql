-- Apply after 003. No connection is active until the owner creates a key.
begin;

-- Existing links retain their original behavior. A new protected connection
-- cannot take over an installed connection or reuse its credentials.
alter table kad.inventory_sync add column if not exists master_mode boolean not null default false;
alter table kad.items add column if not exists master jsonb;

create or replace function kad.connect_master_inventory() returns text
language plpgsql set search_path='' as $$
declare
  secret text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  insert into kad.inventory_sync(id,key_hash,master_mode)
    values(1,sha256(convert_to(secret,'UTF8')),true) on conflict(id) do nothing;
  if not found then
    raise exception 'An inventory connection already exists. No key was changed.';
  end if;
  return secret;
end $$;
revoke all on function kad.connect_master_inventory() from public,anon,authenticated;

-- Keep the spreadsheet identity and catalog intact when recording stock movements.
create or replace function kad.keep_master_identity() returns trigger
language plpgsql set search_path='' as $$
begin
  if old.master is not null and
    (new.sku,new.name,new.category,new.minimum,new.archived) is distinct from
    (old.sku,old.name,old.category,old.minimum,old.archived) then
    raise exception 'Only stock movements are allowed for Master Inventory items.';
  end if;
  return new;
end $$;
revoke all on function kad.keep_master_identity() from public,anon,authenticated;
create or replace trigger kad_keep_master_identity
  before update of sku,name,category,minimum,archived on kad.items
  for each row execute function kad.keep_master_identity();

-- Owner only. Rotate without losing a pending delivery.
create or replace function kad.new_sheet_key() returns text
language plpgsql set search_path='' as $$
declare
  secret text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  insert into kad.inventory_sync(id,key_hash)
  values(1,sha256(convert_to(secret,'UTF8')))
  on conflict(id) do update set key_hash=excluded.key_hash;
  return secret;
end $$;
revoke all on function kad.new_sheet_key() from public,anon,authenticated;

-- Called only on initial setup. The whole import rolls back on any conflict.
create or replace function kad.sheet_import(rows_in jsonb, has_sku boolean) returns jsonb
language plpgsql set search_path='' as $$
declare
  entry jsonb;
  code text;
  title text;
  qty integer;
  product kad.items;
  imported integer:=0;
  units bigint:=0;
  lows integer:=0;
  matched integer[]:='{}';
begin
  if jsonb_typeof(rows_in) is distinct from 'array' or jsonb_array_length(rows_in) not between 1 and 5000 then
    raise exception 'Expected 1 to 5000 inventory rows.';
  end if;
  for entry in select value from jsonb_array_elements(rows_in) loop
    code := upper(trim(entry->>'sku'));
    title := trim(entry->>'name');
    qty := (entry->>'quantity')::integer;
    if coalesce(code,'')='' or coalesce(title,'')='' or qty is null then
      raise exception 'Missing item name, SKU or quantity.';
    end if;
    if not has_sku then
      if (select count(*) from kad.items where lower(name)=lower(title) and not archived)>1 then
        raise exception 'Multiple website items share a name. Use a SKU column.';
      end if;
      select coalesce((select sku from kad.items where lower(name)=lower(title) and not archived),code) into code;
    end if;
    select * into product from kad.items where sku=code;
    if found then
      if product.id=any(matched) then raise exception 'Duplicate SKU %.',code; end if;
      if product.archived or product.quantity<>qty or product.name<>title then
        raise exception 'Check the existing website item for SKU %. Import cancelled.',code;
      end if;
    else
      insert into kad.items(sku,name,category,quantity,minimum)
        values(code,title,coalesce(nullif(trim(entry->>'category'),''),'General'),
          qty,coalesce((entry->>'minimum')::integer,0)) returning * into product;
      imported := imported+1;
      units := units+qty;
      lows := lows+(qty<=product.minimum)::integer;
    end if;
    matched := array_append(matched,product.id);
  end loop;
  if imported>0 then
    insert into kad.events(kind,description,detail,"stockDelta","lowDelta")
      values('Inventory',imported||' items imported from Google Sheets',units||' units',units,lows);
    update public.kad_changes set revision=revision+1 where id=1;
  end if;
  return (select jsonb_agg(to_jsonb(i)-'image'-'master' order by i.id)
          from kad.items i where i.id=any(matched));
end $$;
revoke all on function kad.sheet_import(jsonb,boolean) from public,anon,authenticated;

-- The Google job can seed new stock once, fetch inventory and acknowledge delivery.
-- No access to sign-in, staff, attendance, events or subsequent stock adjustments.
create or replace function public.kad_sheet_sync(sync_key text, operation text, payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  link kad.inventory_sync;
  digest bytea := sha256(convert_to(sync_key,'UTF8'));
begin
  if not exists(select from kad.inventory_sync where id=1 and key_hash=digest) then
    raise exception 'Invalid inventory connection key.' using errcode='42501';
  end if;
  -- Match the lock order in kad_apply. Only the initial import modifies portal data.
  if operation='start' then perform 1 from public.kad_changes where id=1 for update; end if;
  select * into link from kad.inventory_sync where id=1 and key_hash=digest for update;
  if not found then raise exception 'Connection key changed.' using errcode='42501'; end if;

  if link.master_mode <> (coalesce(payload->>'layout','')='master-v1') then
    raise exception 'Wrong connector for this inventory. Check setup.';
  end if;
  if operation='error' then
    update kad.inventory_sync set failure='Sync paused. Check Google Apps Script executions.' where id=1;
    return '{"reported":true}';
  elsif operation='start' then
    if link.baseline is null then
      link.baseline := kad.sheet_import(payload->'rows',coalesce((payload->>'hasSku')::boolean,true));
      if link.master_mode then
        -- No prices, personal notes, email addresses or alert settings are imported.
        if exists (
          select 1 from jsonb_array_elements(payload->'rows') as r
          join kad.items i on i.sku=upper(trim(r->>'sku'))
          where i.sku='TOTAL' or i.minimum is distinct from (r->>'minimum')::integer
             or i.category is distinct from trim(r->>'category')
        ) then raise exception 'Master inventory conflict. Check IDs, categories and minimums.'; end if;
        update kad.items i set master=jsonb_build_object(
          'room',left(r->>'room',100),'unit',left(r->>'unit',40),'model',left(r->>'model',100))
        from jsonb_array_elements(payload->'rows') as r
        where i.sku=upper(trim(r->>'sku'));
      end if;
      update kad.inventory_sync set baseline=link.baseline, failure=null where id=1;
    end if;
    return '{"ready":true}';
  elsif link.baseline is null then
    raise exception 'Run the initial import first.';
  elsif operation='ack' then
    if link.sending_version is null or link.sending_version is distinct from (payload->>'version')::bigint then
      raise exception 'Unexpected inventory version.';
    end if;
    update kad.inventory_sync set completed=sending_version, baseline=sending,
      sending_version=null,sending=null,last_sync=now(),failure=null where id=1;
    return '{"saved":true}';
  elsif operation='pull' then
    if link.completed=link.version then return '{"idle":true}'; end if;
    -- Freeze the exact delivery until acknowledged. Newer edits stay queued.
    if link.sending is null then
      select coalesce(jsonb_agg(to_jsonb(i)-'image'-'master' order by i.id),'[]'::jsonb)
        into link.sending from kad.items i where not i.archived
          and (not link.master_mode or i.master is not null);
      link.sending_version := link.version;
      update kad.inventory_sync set sending=link.sending,sending_version=link.sending_version where id=1;
    end if;
    return jsonb_build_object('version',link.sending_version,'previous',link.baseline,'items',link.sending);
  end if;
  raise exception 'Unsupported sheet operation.';
end $$;
revoke all on function public.kad_sheet_sync(text,text,jsonb) from public,authenticated;
grant execute on function public.kad_sheet_sync(text,text,jsonb) to anon;
notify pgrst, 'reload schema';
commit;
