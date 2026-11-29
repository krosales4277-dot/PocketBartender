// Proves supabase/migrations/0001_profiles.sql on a real, throwaway PostgreSQL server (D7, D8 #6):
// sign-up creates a 'user' profile (metadata can't make you super_admin); people read only their own row;
// nobody can insert, update (role) or delete through the API roles; anon reads nothing; the guard trigger
// blocks role changes even if someone later grants UPDATE; only the owner's SQL (taken from the runbook)
// grants super_admin; deleting the auth user removes the profile. Also 0002_lock_rls_auto_enable.sql: the API
// roles lose EXECUTE on public.rls_auto_enable() while the ensure_rls event trigger keeps turning RLS on.
//
// Needs PostgreSQL 14+ binaries (initdb, pg_ctl, psql) on PATH or in /usr/lib/postgresql/<v>/bin.
// No network: the server listens only on a Unix socket in a temp folder, which is deleted afterwards.
// Run:  node tests/sql/prove-rls.ts        (Node 22.18+ runs TypeScript directly)
// Without PostgreSQL it exits 2 with a clear message (it never "passes" without running).
// Ported from knowledge/supabase-auth-engineer/examples/03-profiles-rls/prove-rls.ts.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chownSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const MIGRATION = join(repo, "supabase/migrations/0001_profiles.sql");
const MIGRATION_0002 = join(repo, "supabase/migrations/0002_lock_rls_auto_enable.sql");
const STUBS = join(repo, "tests/sql/supabase-stubs.sql");
const RUNBOOK = join(repo, "docs/runbooks/supabase-setup.md");

function pgBin(name: string): string | null {
  const versions = existsSync("/usr/lib/postgresql") ? readdirSync("/usr/lib/postgresql").sort((a, b) => Number(b) - Number(a)) : [];
  const dirs = [...(process.env.PATH ?? "").split(":"), "/opt/homebrew/bin", "/usr/local/bin", ...versions.map((v) => `/usr/lib/postgresql/${v}/bin`)];
  return dirs.map((d) => join(d, name)).find((p) => existsSync(p)) ?? null;
}

/** The grant SQL is copied out of the runbook, so the exact text the lead pastes is the text we prove. */
function runbookSql(marker: string): string {
  const md = readFileSync(RUNBOOK, "utf8");
  // Blocks may be indented (inside a numbered list): strip the fence's indentation from every line.
  const blocks = [...md.matchAll(/^([ \t]*)```sql\n([\s\S]*?)^\1```/gm)].map((m) => {
    const indent = m[1] ?? "";
    return (m[2] ?? "").split("\n").map((l) => (l.startsWith(indent) ? l.slice(indent.length) : l)).join("\n");
  });
  const block = blocks.find((b) => b.startsWith(`-- ${marker}`));
  assert.ok(block, `runbook has a sql block starting with "-- ${marker}"`);
  return block;
}

const bins = { initdb: pgBin("initdb"), pg_ctl: pgBin("pg_ctl"), psql: pgBin("psql") };
if (!bins.initdb || !bins.pg_ctl || !bins.psql) {
  console.error("SKIPPED (not run): tests/sql/prove-rls.ts needs PostgreSQL 14+ binaries (initdb, pg_ctl, psql). " +
    "Install them (e.g. apt install postgresql) and run: node tests/sql/prove-rls.ts");
  process.exit(2);
}
const BIN = bins as { initdb: string; pg_ctl: string; psql: string };

// initdb refuses to run as root: drop to the `postgres` OS user when we are root.
const asRoot = process.getuid?.() === 0;
const run = (bin: string, args: string[]) => asRoot
  ? spawnSync("runuser", ["-u", "postgres", "--", bin, ...args], { encoding: "utf8" })
  : spawnSync(bin, args, { encoding: "utf8" });

const dir = mkdtempSync(join(tmpdir(), "pb-rls-"));
if (asRoot) {
  const uid = Number(execFileSync("id", ["-u", "postgres"]).toString().trim());
  const gid = Number(execFileSync("id", ["-g", "postgres"]).toString().trim());
  chownSync(dir, uid, gid);
}
const data = join(dir, "data");
const port = String(54000 + Math.floor(Math.random() * 900));

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const psql = (sql: string) => run(BIN.psql, ["-h", dir, "-p", port, "-d", "postgres", "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", sql]);
const ok = (sql: string) => { const r = psql(sql); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
/** Command tag of the last statement ("UPDATE 1"), i.e. what the dashboard SQL editor reports. */
const tag = (sql: string) => {
  const r = run(BIN.psql, ["-h", dir, "-p", port, "-d", "postgres", "-X", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", sql]);
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim().split("\n").pop() ?? "";
};
const fails = (sql: string, msg: RegExp) => { const r = psql(sql); assert.notEqual(r.status, 0, `should fail: ${sql}`); assert.match(r.stderr, msg); };
/** Run SQL the way Supabase's API does: switch to an API role with the caller's JWT claims. */
const as = (role: "authenticated" | "anon", sub: string | null, sql: string) =>
  `begin; set local role ${role}; set local request.jwt.claims = '${JSON.stringify(sub ? { sub, role } : { role })}'; ${sql}; commit;`;

let started = false;
let checks = 0;
const check = () => { checks++; };
try {
  let r = run(BIN.initdb, ["-D", data, "-A", "trust", "-U", "postgres", "--no-instructions"]);
  assert.equal(r.status, 0, r.stderr);
  r = run(BIN.pg_ctl, ["-D", data, "-l", join(dir, "log"), "-w", "-o", `-k ${dir} -p ${port} -c listen_addresses=''`, "start"]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  started = true;

  ok(readFileSync(STUBS, "utf8"));
  ok(readFileSync(MIGRATION, "utf8"));

  // Shape: RLS on, exactly one policy (select), API roles hold SELECT only (authenticated) or nothing (anon).
  assert.equal(ok(`select relrowsecurity from pg_class where oid = 'public.profiles'::regclass`), "t"); check();
  assert.equal(ok(`select string_agg(cmd || ':' || array_to_string(roles, ','), ';') from pg_policies where tablename = 'profiles'`), "SELECT:authenticated"); check();
  assert.equal(ok(`select coalesce(string_agg(grantee || ':' || privilege_type, ',' order by grantee, privilege_type), '') from information_schema.role_table_grants
                   where table_schema = 'public' and table_name = 'profiles' and grantee in ('anon', 'authenticated', 'PUBLIC')`), "authenticated:SELECT"); check();
  for (const fn of ["handle_new_user", "protect_profile_role"]) {
    for (const role of ["anon", "authenticated"]) {
      assert.equal(ok(`select has_function_privilege('${role}', 'public.${fn}()', 'execute')`), "f", `${role} can't execute ${fn}`); check();
    }
  }

  // Sign-up (Supabase Auth inserts into auth.users). B tries to self-promote through sign-up metadata.
  ok(`insert into auth.users (id, email) values ('${A}', 'a@example.com')`);
  ok(`insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values ('${B}', 'b@example.com', '{"role":"super_admin"}', '{"role":"super_admin"}')`);
  assert.equal(ok(`select string_agg(role, ',' order by id) from public.profiles`), "user,user", "trigger creates 'user' profiles; metadata ignored"); check();

  // The runbook's check query and backfill (for accounts created before the migration) work as documented.
  assert.equal(ok(runbookSql("check-profiles")), "t|1|authenticated:SELECT", "runbook check query"); check();
  ok("alter table auth.users disable trigger on_auth_user_created");
  ok(`insert into auth.users (id, email, raw_user_meta_data) values ('33333333-3333-4333-8333-333333333333', 'c@example.com', '{"role":"super_admin"}')`);
  ok("alter table auth.users enable trigger on_auth_user_created");
  ok(runbookSql("backfill-profiles"));
  ok(runbookSql("backfill-profiles")); // idempotent
  assert.equal(ok(`select string_agg(role, ',' order by id) from public.profiles`), "user,user,user", "backfill adds 'user' rows only"); check();
  ok(`delete from auth.users where id = '33333333-3333-4333-8333-333333333333'`);

  // Reads: own row only; anon nothing.
  assert.equal(ok(as("authenticated", A, "select id || ':' || role from public.profiles")), `${A}:user`); check();
  assert.equal(ok(as("authenticated", A, `select count(*) from public.profiles where id = '${B}'`)), "0", "can't read someone else's row"); check();
  assert.equal(ok(as("authenticated", null, "select count(*) from public.profiles")), "0", "a token without sub sees nothing"); check();
  fails(as("anon", null, "select * from public.profiles"), /permission denied/); check();

  // Writes: all refused for API roles.
  fails(as("authenticated", A, `update public.profiles set role = 'super_admin' where id = '${A}'`), /permission denied/); check();
  fails(as("authenticated", A, `insert into public.profiles (id, role) values ('${B}', 'super_admin')`), /permission denied/); check();
  fails(as("authenticated", A, `delete from public.profiles where id = '${A}'`), /permission denied/); check();
  fails(as("anon", null, `update public.profiles set role = 'super_admin'`), /permission denied/); check();
  fails(as("anon", null, `insert into public.profiles (id) values ('${A}')`), /permission denied/); check();

  // Defence in depth: a future "edit your own profile" grant + policy still can't touch role.
  fails(`begin; grant update on public.profiles to authenticated;
         create policy "tmp update own" on public.profiles for update to authenticated using ((select auth.uid()) = id);
         ${as("authenticated", A, `update public.profiles set role = 'super_admin' where id = '${A}'`).replace(/^begin; |commit;$/g, "")}; commit;`,
        /role can only be changed by the project owner/); check();
  assert.equal(ok(`select count(*) from pg_policies where tablename = 'profiles'`), "1", "the failed transaction left nothing behind"); check();

  // Only the owner (database owner, as in the dashboard SQL editor) grants super_admin, with the runbook's SQL.
  const grant = runbookSql("grant-super-admin");
  const revoke = runbookSql("remove-super-admin");
  assert.match(grant, /OWNER_EMAIL_PLACEHOLDER/, "runbook uses a placeholder, never a real address"); check();
  assert.match(grant, /email_confirmed_at is not null/, "grant requires a confirmed email (D8 follow-up)"); check();
  // Unconfirmed email: nothing changes, and the editor says UPDATE 0 (the runbook tells the lead to expect UPDATE 1).
  assert.equal(tag(grant.replaceAll("OWNER_EMAIL_PLACEHOLDER", "a@example.com")), "UPDATE 0", "unconfirmed email can't be granted"); check();
  assert.equal(ok(as("authenticated", A, "select role from public.profiles")), "user"); check();
  // Unknown email: UPDATE 0 too (no error, so the lead must read the count).
  assert.equal(tag(grant.replaceAll("OWNER_EMAIL_PLACEHOLDER", "nobody@example.com")), "UPDATE 0"); check();
  ok(`update auth.users set email_confirmed_at = now() where id = '${A}'`);
  assert.equal(tag(grant.replaceAll("OWNER_EMAIL_PLACEHOLDER", "a@example.com")), "UPDATE 1", "confirmed owner: exactly one row"); check();
  assert.equal(ok(as("authenticated", A, "select role from public.profiles")), "super_admin"); check();
  assert.equal(ok(as("authenticated", B, "select role from public.profiles")), "user", "only that account changed"); check();
  fails(`update public.profiles set role = 'admin' where id = '${A}'`, /profiles_role_check/); check();
  assert.equal(tag(revoke.replaceAll("OWNER_EMAIL_PLACEHOLDER", "a@example.com")), "UPDATE 1", "removal reports one row"); check();
  assert.equal(ok(as("authenticated", A, "select role from public.profiles")), "user", "removal works"); check();

  // Deleting the auth user removes the profile.
  ok(`delete from auth.users where id = '${B}'`);
  assert.equal(ok(`select count(*) from public.profiles where id = '${B}'`), "0"); check();

  // 0002: lock down the pre-existing public.rls_auto_enable() (Security Advisor 0028/0029). The function and its
  // ensure_rls event trigger are not ours (they exist in the live project), so a stand-in modelled on Supabase's
  // "auto enable RLS" event-trigger example is created here first, with default (PUBLIC) execute rights.
  fails(readFileSync(MIGRATION_0002, "utf8"), /function public\.rls_auto_enable\(\) does not exist/); check(); // runbook: skip if absent
  ok(`create function public.rls_auto_enable() returns event_trigger language plpgsql security definer set search_path = pg_catalog as $$
      declare cmd record;
      begin
        for cmd in select * from pg_event_trigger_ddl_commands()
                   where command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO') and object_type in ('table', 'partitioned table')
        loop
          if cmd.schema_name = 'public' then execute format('alter table if exists %s enable row level security', cmd.object_identity); end if;
        end loop;
      end $$;
      create event trigger ensure_rls on ddl_command_end when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
        execute function public.rls_auto_enable();`);
  assert.equal(ok(runbookSql("check-rls-auto-enable")), "t", "stand-in starts like the live project: anon can execute"); check();
  ok(readFileSync(MIGRATION_0002, "utf8"));
  ok(readFileSync(MIGRATION_0002, "utf8")); // re-running is harmless
  assert.equal(ok(runbookSql("check-rls-auto-enable")), "f", "runbook check query returns f after 0002"); check();
  for (const role of ["anon", "authenticated"]) {
    assert.equal(ok(`select has_function_privilege('${role}', 'public.rls_auto_enable()', 'execute')`), "f", `${role} can't execute rls_auto_enable`); check();
  }
  assert.equal(ok(`select count(*) from pg_proc p, aclexplode(p.proacl) a where p.oid = 'public.rls_auto_enable()'::regprocedure and a.grantee = 0`),
    "0", "PUBLIC holds no execute right"); check();
  assert.equal(ok(`select evtenabled from pg_event_trigger where evtname = 'ensure_rls'`), "O", "ensure_rls stays enabled"); check();
  // The trigger still fires for a non-superuser who can't execute the function (event triggers don't check EXECUTE).
  ok(`create role pb_migrator nologin; grant create, usage on schema public to pb_migrator`);
  ok(`begin; set local role pb_migrator; create table public.pb_new_table (id int); commit;`);
  assert.equal(ok(`select relrowsecurity from pg_class where oid = 'public.pb_new_table'::regclass`), "t", "new tables still get RLS after 0002"); check();
  ok(`drop table public.pb_new_table; revoke all on schema public from pb_migrator; drop role pb_migrator`);

  const version = ok("show server_version").split(" ")[0];
  console.log(`PASS tests/sql/prove-rls.ts: PostgreSQL ${version}, ${checks} checks; RLS own-row reads, select-only grants, ` +
    "trigger→'user' (metadata ignored), no API writes, role guard, owner-only super_admin via the runbook SQL " +
    "(confirmed email only, UPDATE 1), cascade delete; 0002 locks rls_auto_enable() and ensure_rls still works");
} finally {
  if (started) run(BIN.pg_ctl, ["-D", data, "-m", "immediate", "stop"]);
  rmSync(dir, { recursive: true, force: true });
}
