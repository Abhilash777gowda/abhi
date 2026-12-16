-- Optional owner-run repair for a legacy Auth trigger. Skip on new installations.
-- Prefer restoring the original profiles table. This creates an empty, restricted
-- table and cannot restore profile data, constraints or policies from another app.
do $repair$
declare
  cols text;
begin
  if to_regclass('public.profiles') is not null then
    raise exception 'public.profiles already exists. Nothing was changed.';
  end if;

  select regexp_replace(substring(lower(p.prosrc) from
    'insert\s+into\s+public\.profiles\s*\(([a-z0-9_,"\s]+)\)'),
    '[\s"]+', '', 'g') into cols
  from pg_trigger t join pg_proc p on p.oid=t.tgfoid
  where t.tgrelid='auth.users'::regclass and t.tgname='on_auth_user_created'
    and t.tgtype=5 and t.tgenabled in ('O','A') and not t.tgisinternal
    and t.tgfoid=to_regprocedure('public.handle_new_auth_user()')
    and p.prosecdef and p.proowner=current_user::regrole;

  if cols is distinct from 'id,email,full_name,role' then
    raise exception 'Profile trigger, owner or columns differ. Nothing was changed.';
  end if;

  create table public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    email text,
    full_name text,
    role text
  );
  alter table public.profiles enable row level security;
  revoke all on public.profiles from public, anon, authenticated, service_role;
  comment on column public.profiles.role is 'Untrusted profile metadata. Use kad.accounts for portal access.';
end $repair$;

select case when to_regclass('public.profiles') is null
  then 'Run the entire repair' else 'Profiles ready' end as result; -- END REPAIR
