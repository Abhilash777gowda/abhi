-- Apply after 001_operations.sql. Existing account IDs and attendance stay intact.
begin;

-- A Supabase Auth user can hold one membership in each portal. The existing
-- unique constraint on person still limits each employee record to one login.
do $$
begin
  if exists (select 1 from pg_catalog.pg_constraint
             where conrelid='kad.accounts'::regclass and contype='p'
               and conname='accounts_pkey' and cardinality(conkey)=1) then
    alter table kad.accounts drop constraint accounts_pkey,
      add constraint accounts_pkey primary key(uid,access);
  end if;
end $$;

-- The portal is a choice among existing memberships, never a grant.
create or replace function kad.portal_account(portal text) returns kad.accounts
language plpgsql stable set search_path='' as $$
declare
  membership kad.accounts;
begin
  select * into strict membership from kad.accounts
    where uid=auth.uid() and (portal is null or access=portal);
  return membership;
exception
  when no_data_found then
    if exists(select from kad.accounts where uid=auth.uid()) then
      raise exception 'Select the sign-in option assigned to your account.' using errcode='42501';
    end if;
    raise exception 'This login is not linked to an active team account.' using errcode='42501';
  when too_many_rows then
    raise exception 'Choose Administrator or Employee and sign in again.' using errcode='42501';
end $$;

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
    'revision',c.revision,'today',(now() at time zone 'Asia/Kolkata')::date,
    'people', coalesce((select jsonb_agg(to_jsonb(p) || case when manager then
        jsonb_build_object('email',u.email) else '{}'::jsonb end order by p.id)
        from kad.people p left join kad.accounts a on a.person=p.id left join auth.users u on a.uid=u.id
        where manager or p.id=account.person),'[]'),
    'attendance',coalesce((select jsonb_agg(t order by t.day desc,t.person) from kad.attendance t
        where manager or t.person=account.person),'[]'),
    'items',coalesce((select jsonb_agg(i order by i.id) from kad.items i where manager and not i.archived),'[]'),
    'events',coalesce((select jsonb_agg(to_jsonb(e)-'actor' order by e.at desc,e.id desc)
        from kad.events e where manager),'[]')
  ) into result from public.kad_changes c where c.id=1;
  return result;
end $$;

create or replace function kad.team_change(b jsonb, today date) returns void
language plpgsql set search_path='' as $$
declare
  action text:=b->>'action';
  emp kad.people;
  login uuid;
  linked_email text:=lower(trim(b->>'email'));
begin
  if action='add' then
    if (b->>'joined')::date not between date '1900-01-01' and today then raise exception 'Invalid joining date.'; end if;
    insert into kad.people(name,role,joined)
      values(trim(b->>'name'),trim(b->>'role'),(b->>'joined')::date) returning * into emp;
  elsif action='edit' then
    update kad.people set name=trim(b->>'name'),role=trim(b->>'role')
      where id=(b->>'id')::integer and archived is null returning * into emp;
  elsif action='archive' then
    update kad.people set archived=today where id=(b->>'id')::integer and archived is null returning * into emp;
  else raise exception 'Unknown team action.';
  end if;
  if emp.id is null then raise exception 'Employee not found.'; end if;
  if action='archive' or b ? 'email' then
    delete from kad.accounts where person=emp.id;
    if action<>'archive' and linked_email<>'' then
      select u.id into login from auth.users u where lower(u.email)=linked_email and u.email_confirmed_at is not null;
      if login is null then raise exception 'Create and confirm this email in Supabase Authentication first.'; end if;
      if exists(select from kad.accounts where uid=login and access='employee') then raise exception 'That login is already assigned.'; end if;
      insert into kad.accounts(uid,access,display_name,person) values(login,'employee',emp.name,emp.id);
    end if;
  else
    update kad.accounts set display_name=emp.name where person=emp.id;
  end if;
  insert into kad.events(kind,description,detail,"teamDelta") values
    ('Team',emp.name||case action when 'add' then ' joined the team' when 'archive' then ' archived' else ' updated' end,
     emp.role,case action when 'add' then 1 when 'archive' then -1 else 0 end);
end $$;

create or replace function public.kad_apply(command text, payload jsonb, portal text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  account kad.accounts;
  version bigint;
  local_time timestamp:=now() at time zone 'Asia/Kolkata';
begin
  select revision into version from public.kad_changes where id=1 for update;
  account := kad.portal_account(portal);
  if account.access='employee' then
    if command is distinct from 'punch' then raise exception 'Administrator access required.' using errcode='42501'; end if;
    perform kad.punch(account,payload->>'action',local_time);
  else
    if (payload->>'revision')::bigint is distinct from version then
      raise exception 'Records changed. Reload before saving again.';
    end if;
    case command
      when 'team' then perform kad.team_change(payload,local_time::date);
      when 'attendance' then perform kad.attendance_change(payload,local_time::date);
      when 'inventory' then perform kad.stock_change(payload);
      when 'profile' then update kad.accounts set display_name=trim(payload->>'name') where uid=account.uid and access='admin';
      else raise exception 'Unknown action.';
    end case;
  end if;
  update public.kad_changes set revision=revision+1 where id=1;
  return public.kad_state(account.access);
exception when check_violation or not_null_violation or data_exception then
  raise exception 'Check the supplied dates, times, names and quantities.';
end $$;

-- Keep the original calls for existing single-role sessions. With two roles,
-- an explicit selection is required for both reads and writes.
create or replace function public.kad_state() returns jsonb
language sql security definer set search_path='' as $$
  select public.kad_state(null::text)
$$;
create or replace function public.kad_apply(command text, payload jsonb) returns jsonb
language sql security definer set search_path='' as $$
  select public.kad_apply(command,payload,null::text)
$$;

revoke all on function kad.portal_account(text),kad.team_change(jsonb,date)
  from public,anon,authenticated;
revoke all on function public.kad_state(),public.kad_state(text),
  public.kad_apply(text,jsonb),public.kad_apply(text,jsonb,text) from public,anon;
grant execute on function public.kad_state(),public.kad_state(text),
  public.kad_apply(text,jsonb),public.kad_apply(text,jsonb,text) to authenticated;
notify pgrst, 'reload schema';
commit;
