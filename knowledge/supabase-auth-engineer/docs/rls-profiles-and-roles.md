# profiles table, roles and row level security

Status: the **SQL behaviour is proven locally** on PostgreSQL 16.15 by `../examples/03-profiles-rls/` (2026-11-28). The Supabase-specific facts were **verified 2026-11-29** (see the last section). **Production:** `0001_profiles.sql` and `0002_lock_rls_auto_enable.sql` (locks down the `public.rls_auto_enable()` SECURITY DEFINER advisor finding; the `ensure_rls` event trigger stays on) are both **applied**; Security Advisor shows no warnings.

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
| Demotion takes effect | next request | after the access token expires/refreshes (default 1 hour) |
| Extra latency | one `rest/v1` call per request | none |
| Extra Supabase config | none beyond the table | a Postgres hook function + dashboard setting |
| Uses only the publishable key | yes | yes |
Inference: for an app with one super_admin and a code-committing console, instant revocation beats one round trip.

## Verified 2026-11-29 (Supabase specifics)
Sources: https://supabase.com/docs/guides/database/postgres/row-level-security ("Grants and policies"), https://supabase.com/docs/guides/auth/sessions; record in `docs/runbooks/supabase-setup.md`.
* New `public` tables can get every privilege for `anon`/`authenticated`: why `0001` revokes explicitly.
* `(select auth.uid())` in policies is Supabase's own recommended pattern.
* The dashboard SQL editor runs as `postgres` (table owner): inference, consistent with the owner-only `super_admin` grant working on the live project.
* `user_metadata` is user-editable via `updateUser({ data })`: never trust it for roles.
