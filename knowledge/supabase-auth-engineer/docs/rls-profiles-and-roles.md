# profiles table, roles and row level security

Status: the **SQL behaviour is proven locally** on PostgreSQL 16.15 by `../examples/03-profiles-rls/` (2026-11-28). The **Supabase-specific facts are PENDING VERIFICATION**: supabase.com and postgresql.org were blocked (see `00-sources-and-verification-status.md`).

## The design (proven locally)
* `public.profiles(id uuid primary key references auth.users(id) on delete cascade, role text not null default 'user' check (role in ('user','super_admin')), created_at)`.
* `enable row level security`; **one** policy: `for select to authenticated using ((select auth.uid()) = id)`.
* `revoke all … from anon, authenticated; grant select … to authenticated`: no insert/update/delete through the API at all. Proven: update/insert/delete by `authenticated` and `anon` → `permission denied`; anon select → `permission denied`; reading another row → 0 rows.
* Trigger `on_auth_user_created` (`after insert on auth.users`) calls `security definer` function `public.handle_new_user()` with `set search_path = ''`, inserting `(id)` only, so `role` = column default `'user'`. Proven: `raw_user_meta_data`/`raw_app_meta_data` containing `"role":"super_admin"` still gives `'user'`.
* Guard trigger `protect_profile_role` (before update): raises if `role` changes while `current_user` is `anon` or `authenticated`. Proven: even after a hypothetical `grant update` + update policy, the role change fails.
* `super_admin` only via `examples/03-profiles-rls/grant-super-admin.sql`, run by the project owner in the dashboard SQL editor. Proven: works as database owner; `'admin'` rejected by the check constraint.
* Deleting the auth user deletes the profile (cascade). Proven.

## Why the role lives in a table, read per request (not a custom JWT claim)
| | Profile row read with caller's token (chosen) | Custom access token hook adds a claim |
|---|---|---|
| Demotion takes effect | next request | after the access token expires/refreshes (PENDING: lifetime) |
| Extra latency | one `rest/v1` call per request | none |
| Extra Supabase config | none beyond the table | a Postgres hook function + dashboard setting (PENDING: plan availability) |
| Uses only the publishable key | yes | yes |
Inference: for an app with one super_admin and a code-committing console, instant revocation beats one round trip.

## PENDING VERIFICATION (Supabase specifics)
* `auth.uid()` returns the JWT `sub`; Supabase's API sets roles `anon`/`authenticated` per request (the local stand-in reads `request.jwt.claims`).
* New tables in `public` get default grants to `anon`/`authenticated` (why we `revoke all` explicitly).
* Wrapping `auth.uid()` in `(select …)` is Supabase's recommended RLS performance pattern.
* Supabase's own example for a profiles trigger and its search_path guidance.
* Whether the dashboard SQL editor runs as `postgres` (owner, bypasses our grants), as the example assumes.
* `user_metadata` is user-editable via `updateUser({ data })`: one more reason never to trust it for roles.
