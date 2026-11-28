-- Pocket Bartender: profiles table, role column and row level security (decision D7).
-- Run once in the Supabase dashboard's SQL editor (by the project owner), or as a migration.
-- Proven against PostgreSQL 16 by ./prove-rls.ts (with local stand-ins for Supabase's auth schema).

-- 1. One profile per auth user. Role defaults to 'user' and can only be one of two values.
create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  role       text not null default 'user' check (role in ('user', 'super_admin')),
  created_at timestamptz not null default now()
);

-- 2. Row level security: people read only their own row.
alter table public.profiles enable row level security;

-- Table privileges: API roles get SELECT only. No INSERT, UPDATE or DELETE for anon or authenticated,
-- so nobody can create, change (including role) or delete a profile through the API.
revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;

create policy "Users read their own profile"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);
-- Deliberately no insert, update or delete policy.

-- 3. Every new auth user gets a profile with role 'user'. The role is never taken from sign-up metadata.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 4. Defence in depth: even if a future change grants UPDATE (for example to add a display name),
--    API roles still can't change the role column.
create function public.protect_profile_role()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.role is distinct from old.role and current_user in ('anon', 'authenticated') then
    raise exception 'role can only be changed by the project owner' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger protect_profile_role
  before update on public.profiles
  for each row execute function public.protect_profile_role();
