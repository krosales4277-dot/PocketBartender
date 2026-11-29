-- Pocket Bartender 0002: lock down public.rls_auto_enable() (Supabase Security Advisor lints 0028/0029).
--
-- The function pre-dates this repo. It backs the event trigger `ensure_rls`, which turns on row level
-- security for new tables; the lead wants it kept enabled. As a SECURITY DEFINER function in the exposed
-- `public` schema it was callable by anon and authenticated through /rest/v1/rpc. Event triggers do not
-- check EXECUTE when they fire, so revoking it keeps the trigger working and closes the RPC path.
--
-- Applied to the production project (iwsdtnzikaozbfbadquh) on 2026-11-29 by the main session with the
-- lead's approval, via the Supabase connector. Apply to the preview project too.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
