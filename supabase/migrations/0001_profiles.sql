-- Pocket Bartender 0001: profiles table, role column and row level security (decisions D7, D8 #6).
--
-- Applied by the LEAD in the Supabase dashboard SQL editor (production project, then the preview project).
-- Agents never apply it. Steps: docs/runbooks/supabase-setup.md.
-- Proven on a throwaway local PostgreSQL by tests/sql/prove-rls.ts (run: node tests/sql/prove-rls.ts).
-- Copied from knowledge/supabase-auth-engineer/examples/03-profiles-rls/profiles.sql; any change here
-- needs that proof re-run and a security-expert review.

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

-- 3. Every new auth user gets a profile with role 'user'. Only the id is copied: the role is never
--    taken from sign-up metadata (raw_user_meta_data / raw_app_meta_data).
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
revoke all on function public.protect_profile_role() from public, anon, authenticated;

create trigger protect_profile_role
  before update on public.profiles
  for each row execute function public.protect_profile_role();
