-- Apply after 002_dual_roles.sql. No Google access is enabled by this migration.
begin;

-- One durable pending snapshot per workspace. No spreadsheet OAuth credentials.
create table if not exists kad.inventory_sync (
  id integer primary key check(id=1),
  key_hash bytea not null,
  version bigint not null default 1,
  completed bigint not null default 0,
  baseline jsonb,
  sending jsonb,
  sending_version bigint,
  last_sync timestamptz,
  failure text
);
alter table kad.inventory_sync enable row level security;
revoke all on kad.inventory_sync from public, anon, authenticated;

create or replace function public.kad_state(portal text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  account kad.accounts;
  manager boolean;
  result jsonb;
begin
  account := kad.portal_account(portal);
  manager := account.access='admin';
  select jsonb_build_object(
    'access',account.access,'name',account.display_name,'sample',0,
    'employeeInventory',true,
    'sheet',(select jsonb_build_object(
      'connected',s.baseline is not null, 'pending',s.version>s.completed,
      'lastSync',s.last_sync, 'error',s.failure
    ) from kad.inventory_sync s where manager and s.id=1),
    'revision',c.revision,'today',(now() at time zone 'Asia/Kolkata')::date,
    'people', coalesce((select jsonb_agg(to_jsonb(p) || case when manager then
        jsonb_build_object('email',u.email) else '{}'::jsonb end order by p.id)
        from kad.people p left join kad.accounts a on a.person=p.id left join auth.users u on a.uid=u.id
        where manager or p.id=account.person),'[]'),
    'attendance',coalesce((select jsonb_agg(t order by t.day desc,t.person) from kad.attendance t
        where manager or t.person=account.person),'[]'),
    'items',coalesce((select jsonb_agg(i order by i.id) from kad.items i where not i.archived),'[]'),
    'events',coalesce((select jsonb_agg(to_jsonb(e)-'actor' order by e.at desc,e.id desc)
        from kad.events e where manager),'[]')
  ) into result from public.kad_changes c where c.id=1;
  return result;
end $$;

create or replace function public.kad_apply(command text, payload jsonb, portal text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  account kad.accounts;
  current_revision bigint;
  local_time timestamp:=now() at time zone 'Asia/Kolkata';
begin
  select revision into current_revision from public.kad_changes where id=1 for update;
  account := kad.portal_account(portal);
  if account.access='employee' and command='punch' then
    perform kad.punch(account,payload->>'action',local_time);
  else
    if account.access='employee' and
       (command is distinct from 'inventory' or coalesce(payload->>'action','') not in ('receive','issue')) then
      raise exception 'Administrator access required.' using errcode='42501';
    end if;
    if (payload->>'revision')::bigint is distinct from current_revision then
      raise exception 'Records changed. Reload before saving again.';
    end if;
    case command
      when 'team' then perform kad.team_change(payload,local_time::date);
      when 'attendance' then perform kad.attendance_change(payload,local_time::date);
      when 'inventory' then
        perform kad.stock_change(payload);
        update kad.inventory_sync set version=version+1 where id=1;
      when 'profile' then update kad.accounts set display_name=trim(payload->>'name') where uid=account.uid and access='admin';
      else raise exception 'Unknown action.';
    end case;
  end if;
  update public.kad_changes set revision=revision+1 where id=1;
  return public.kad_state(account.access);
exception when check_violation or not_null_violation or data_exception then
  raise exception 'Check the supplied dates, times, names and quantities.';
end $$;

revoke all on function public.kad_state(text),public.kad_apply(text,jsonb,text) from public,anon;
grant execute on function public.kad_state(text),public.kad_apply(text,jsonb,text) to authenticated;
notify pgrst, 'reload schema';
commit;
