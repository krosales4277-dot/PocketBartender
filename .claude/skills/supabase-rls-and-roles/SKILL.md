---
name: supabase-rls-and-roles
description: "Pocket Bartender's profiles table and roles in Supabase Postgres: profiles linked to auth.users, role user|super_admin with default user, row level security (read own row only), no API writes, sign-up trigger, role guard, and the owner-only super_admin grant. Use when writing or reviewing SQL, policies, grants or anything that decides a user's role."
metadata:
  roster-id: S35
  owner: supabase-auth-engineer
---

# Supabase RLS and roles

Decision D7. The SQL is `knowledge/supabase-auth-engineer/examples/03-profiles-rls/profiles.sql`, proven on PostgreSQL by `prove-rls.ts`. Copy it; don't rewrite it.

## Rules
- `public.profiles(id → auth.users.id on delete cascade, role text not null default 'user' check (role in ('user','super_admin')))`.
- RLS on. One policy: `for select to authenticated using ((select auth.uid()) = id)`.
- `revoke all … from anon, authenticated; grant select … to authenticated`. **No insert, update or delete policy or grant.** If a user-editable column is ever added, grant `update (that_column)` only, never `role`. The guard trigger `protect_profile_role` stays as a second lock.
- Profiles are created only by the `on_auth_user_created` trigger (`security definer`, `set search_path = ''`), inserting `id` only. Never copy anything from `raw_user_meta_data` / `user_metadata` into `role`.
- `super_admin` is granted only by the project owner with `grant-super-admin.sql` in the Supabase SQL editor. Never by an app endpoint, a Function or an agent. Log each grant or removal (date, reason, no email addresses) in the table in `docs/06-auth-and-roles.md` §6.
- Functions read the role with the caller's own token under RLS (`/rest/v1/profiles?select=role&id=eq.<sub>`). Never use a secret/service key to read roles.
- Every SQL change: run `node prove-rls.ts` (needs local PostgreSQL), get `security-expert` review, and the lead applies it in the dashboard. SQL migrations aren't in the Agent Console allow-list.
- Supabase-specific facts in the notes are PENDING VERIFICATION until supabase.com can be read.
