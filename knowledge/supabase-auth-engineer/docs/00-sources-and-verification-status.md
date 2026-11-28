# Sources and verification status (read this first)

Written 2026-11-28 in a cloud session whose network allows only `www.thecocktaildb.com` and package registries.

## What was actually read

| Source | How | Used in |
|---|---|---|
| `@supabase/supabase-js` **2.119.2** and `@supabase/auth-js` **2.119.2** as published on the npm registry (`npm pack`): `README.md`, `src/SupabaseClient.ts`, `src/lib/fetch.ts`, `src/GoTrueClient.ts`, `src/lib/types.ts`, `src/lib/constants.ts`, `src/lib/helpers.ts` | Read the library's own source and JSDoc (the JSDoc is what the supabase-js reference pages are generated from (inference)) | `supabase-js-auth-client.md`, `jwt-verification-in-functions.md` |
| PostgreSQL 16.15 (installed locally) | Ran `examples/03-profiles-rls/` against a real server | `rls-profiles-and-roles.md` (behaviour of RLS, grants, triggers, check constraints) |

## What could NOT be read (blocked by the environment's proxy: `CONNECT tunnel failed, response 403`)

| Host | Pages the lead should allow so `meta-agent` can verify the notes |
|---|---|
| `supabase.com` | https://supabase.com/docs/guides/auth · https://supabase.com/docs/guides/auth/passwords · https://supabase.com/docs/guides/auth/social-login/auth-google · https://supabase.com/docs/guides/auth/redirect-urls · https://supabase.com/docs/guides/auth/sessions · https://supabase.com/docs/guides/auth/jwts · https://supabase.com/docs/guides/auth/signing-keys · https://supabase.com/docs/guides/auth/managing-user-data · https://supabase.com/docs/guides/database/postgres/row-level-security · https://supabase.com/docs/guides/api/api-keys · https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook · https://supabase.com/docs/guides/auth/rate-limits · https://supabase.com/docs/guides/auth/auth-mfa · https://supabase.com/docs/reference/javascript/auth-signinwithoauth |
| `developers.google.com` | https://developers.google.com/identity/protocols/oauth2/web-server · https://developers.google.com/identity/protocols/oauth2/openid-connect · https://developers.google.com/identity/gsi/web/guides/overview |
| `www.postgresql.org` | https://www.postgresql.org/docs/current/ddl-rowsecurity.html · https://www.postgresql.org/docs/current/sql-createpolicy.html · https://www.postgresql.org/docs/current/sql-grant.html |
| `github.com` | (403 too; not needed) |

`raw.githubusercontent.com` was reachable, but fetching Supabase's docs from there would be a workaround for the `supabase.com` block, so it was **not** used.

## Rules for using these notes

* Statements marked **PENDING VERIFICATION** come from the team's design reasoning, not from a page we read. Treat them as hypotheses: check them against the URLs above (or a real Supabase project) before building on them, then remove the marker and add the source and date.
* Statements marked **(source: package)** quote the supabase-js / auth-js source of version 2.119.2.
* Statements marked **(proven locally)** were proven by an example in `../examples/`.
