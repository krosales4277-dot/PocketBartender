// Example 3: prove profiles.sql on a real, throwaway PostgreSQL server:
// sign-up creates a 'user' profile (metadata can't make you super_admin); people read only their own row;
// nobody can insert, update (role) or delete through the API roles; anon reads nothing; the guard trigger
// blocks role changes even if someone later grants UPDATE; only the owner's SQL grants super_admin.
// Needs PostgreSQL 14+ binaries (initdb, pg_ctl, psql) on PATH or in /usr/lib/postgresql/<v>/bin.
// No network: the server listens only on a Unix socket in a temp folder and is deleted afterwards.
// Run: node prove-rls.ts
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, chownSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname;
function pgBin(name: string): string {
  const dirs = [...(process.env.PATH ?? "").split(":"), "/opt/homebrew/bin", "/usr/local/bin",
    ...(existsSync("/usr/lib/postgresql") ? readdirSync("/usr/lib/postgresql").sort().reverse().map(v => `/usr/lib/postgresql/${v}/bin`) : [])];
  const hit = dirs.map(d => join(d, name)).find(existsSync);
  if (!hit) throw new Error(`03-profiles-rls needs PostgreSQL 14+ (${name} not found on PATH or in /usr/lib/postgresql/*/bin)`);
  return hit;
}

// initdb refuses to run as root: drop to the `postgres` OS user when we are root.
const asRoot = process.getuid?.() === 0;
const pgUid = asRoot ? Number(execFileSync("id", ["-u", "postgres"]).toString().trim()) : -1;
const pgGid = asRoot ? Number(execFileSync("id", ["-g", "postgres"]).toString().trim()) : -1;
const run = (bin: string, args: string[]) => asRoot ? spawnSync("runuser", ["-u", "postgres", "--", bin, ...args], { encoding: "utf8" })
                                                    : spawnSync(bin, args, { encoding: "utf8" });

const dir = mkdtempSync(join(tmpdir(), "pb-rls-"));
if (asRoot) chownSync(dir, pgUid, pgGid);
const data = join(dir, "data"), port = String(54000 + Math.floor(Math.random() * 900));

const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222";
const psql = (sql: string) => run(pgBin("psql"), ["-h", dir, "-p", port, "-d", "postgres", "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", sql]);
const ok = (sql: string) => { const r = psql(sql); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
const fails = (sql: string, msg: RegExp) => { const r = psql(sql); assert.notEqual(r.status, 0, `should fail: ${sql}`); assert.match(r.stderr, msg); };
const as = (role: "authenticated" | "anon", sub: string | null, sql: string) =>
  `begin; set local role ${role}; set local request.jwt.claims = '${JSON.stringify(sub ? { sub, role } : { role })}'; ${sql}; commit;`;
const file = (name: string) => readFileSync(join(here, name), "utf8");

let started = false;
try {
  let r = run(pgBin("initdb"), ["-D", data, "-A", "trust", "-U", "postgres", "--no-instructions"]);
  assert.equal(r.status, 0, r.stderr);
  r = run(pgBin("pg_ctl"), ["-D", data, "-l", join(dir, "log"), "-w", "-o", `-k ${dir} -p ${port} -c listen_addresses=''`, "start"]);
  assert.equal(r.status, 0, r.stderr + r.stdout); started = true;

  ok(file("supabase-stubs.sql"));
  ok(file("profiles.sql"));

  // Sign-up (Supabase Auth inserts into auth.users). B tries to self-promote through sign-up metadata.
  ok(`insert into auth.users (id, email) values ('${A}', 'a@example.com')`);
  ok(`insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values ('${B}', 'b@example.com', '{"role":"super_admin"}', '{"role":"super_admin"}')`);
  assert.equal(ok(`select string_agg(role, ',' order by id) from public.profiles`), "user,user", "trigger creates 'user' profiles; metadata ignored");

  // Reads: own row only
  assert.equal(ok(as("authenticated", A, "select id || ':' || role from public.profiles")), `${A}:user`);
  assert.equal(ok(as("authenticated", A, `select count(*) from public.profiles where id = '${B}'`)), "0", "can't read someone else's row");
  fails(as("anon", null, "select * from public.profiles"), /permission denied/);

  // Writes: all refused for API roles
  fails(as("authenticated", A, `update public.profiles set role = 'super_admin' where id = '${A}'`), /permission denied/);
  fails(as("authenticated", A, `insert into public.profiles (id, role) values ('${B}', 'super_admin')`), /permission denied/);
  fails(as("authenticated", A, `delete from public.profiles where id = '${A}'`), /permission denied/);
  fails(as("anon", null, `update public.profiles set role = 'super_admin'`), /permission denied/);

  // Defence in depth: a future "edit your own profile" grant + policy still can't touch role
  fails(`begin; grant update on public.profiles to authenticated;
         create policy "tmp update own" on public.profiles for update to authenticated using ((select auth.uid()) = id);
         ${as("authenticated", A, `update public.profiles set role = 'super_admin' where id = '${A}'`).replace(/^begin; |commit;$/g, "")}; commit;`,
        /role can only be changed by the project owner/);
  assert.equal(ok(`select count(*) from pg_policies where tablename = 'profiles'`), "1", "the failed transaction left nothing behind");

  // Only the owner (database owner, as in the dashboard SQL editor) grants super_admin, and only valid roles
  ok(file("grant-super-admin.sql").replaceAll("OWNER_EMAIL_PLACEHOLDER", "a@example.com"));
  assert.equal(ok(as("authenticated", A, "select role from public.profiles")), "super_admin");
  fails(`update public.profiles set role = 'admin' where id = '${A}'`, /profiles_role_check/);

  // Deleting the auth user removes the profile
  ok(`delete from auth.users where id = '${B}'`);
  assert.equal(ok(`select count(*) from public.profiles where id = '${B}'`), "0");

  const version = ok("show server_version").split(" ")[0];
  console.log(`PASS 03-profiles-rls: PostgreSQL ${version}; trigger→'user', own-row reads, no API writes, role guard, owner-only super_admin`);
} finally {
  if (started) run(pgBin("pg_ctl"), ["-D", data, "-m", "immediate", "stop"]);
  rmSync(dir, { recursive: true, force: true });
}
