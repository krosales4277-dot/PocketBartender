-- LOCAL STAND-INS for the parts of a Supabase database that profiles.sql relies on.
-- Not part of the migration. Real Supabase projects already have these; their exact definitions are
-- simplified; the API roles, auth.uid() and default grants match Supabase's docs (checked 2026-11-29); see
-- knowledge/supabase-auth-engineer/docs/rls-profiles-and-roles.md. Copied from examples/03-profiles-rls.
--   * roles `anon` and `authenticated` (the API switches to one of them per request)
--   * schema `auth` with table `auth.users`
--   * `auth.uid()` = the `sub` claim of the caller's JWT (here read from the `request.jwt.claims` setting)
--   * default privileges that give API roles access to new tables and functions in `public`
--     (so our REVOKEs must matter)
create role anon nologin;
create role authenticated nologin;

create schema auth;
create table auth.users (
  id uuid primary key,
  email text,
  email_confirmed_at timestamptz,   -- set by Supabase Auth when the email link is used (null until then)
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  raw_app_meta_data  jsonb not null default '{}'::jsonb
);

create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid
$$;

grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
