// Agent Console: server-side path allow-list and content flags.
//
// Every proposal passes these checks twice: when `propose_change` stores it and again at Approve,
// right before the commit to `main` (D4). This module is the control; the console rules in the
// agents' system prompts are only advice.
//
// Policy: docs/04-agent-console.md §7.4, D8 #10, docs/security/threat-model-v1.md §5.
// Source example: knowledge/security-expert/examples/03-path-allowlist-and-content-flags.ts.
// Owner: security-expert. Human-only file (netlify/**): agents can't edit it through the console.
//
// No dependencies other than node:path, so it runs the same way in functions and in Vitest.
import { posix } from "node:path";

export const MAX_FILES = 10;
export const MAX_FILE_BYTES = 200 * 1024;
export const MAX_PATH_LENGTH = 200;
/** Matches the proposal contract (src/shared/contracts): summary ≤ 500 characters. */
export const MAX_SUMMARY_LENGTH = 500;

// ---------------------------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------------------------

/**
 * Write allow-list. Matched CASE-SENSITIVELY on the normalised path, so `SRC/a.ts` is not allowed.
 * Anything that matches none of these is denied (default deny).
 */
const WRITE_ALLOW: readonly RegExp[] = [
  /^src\//,
  /^public\/(?!_headers$|_redirects$|sw\.js$)/,
  /^tests\//,
  /^docs\//,
  /^index\.html$/,
];

/**
 * Write deny-list. Checked before the allow-list and matched CASE-INSENSITIVELY, so a case
 * variant of a protected path (`Netlify/…`, `src/Shared/…`, `public/_Headers`, `claude.md`) is
 * refused too. Those variants would collide on case-insensitive checkouts (macOS, Windows).
 */
const WRITE_DENY: readonly (readonly [RegExp, string])[] = [
  // Human-only per CLAUDE.md: functions, Netlify config, CI, agent and skill files.
  [/^netlify\//i, "Netlify Functions are human-only"],
  [/(^|\/)netlify\.toml$/i, "Netlify config is human-only"],
  [/^\.github\//i, "CI is human-only"],
  [/^\.claude\//i, "agent and skill files are human-only"],
  [/(^|\/)claude\.md$/i, "CLAUDE.md is human-only"],
  // Dependency and toolchain files, at any depth.
  [/(^|\/)package\.json$/i, "dependency files are human-only"],
  [/(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|yarn\.lock|bun\.lockb?)$/i, "lockfiles are human-only"],
  [/(^|\/)node_modules(\/|$)/i, "node_modules is never committed"],
  [/(^|\/)(vite|vitest|playwright|eslint)\.config\.[cm]?[jt]s$/i, "build and test config is human-only"],
  // B4-ter: esbuild reads the nearest tsconfig.json OR jsconfig.json (paths, baseUrl) when bundling functions.
  [/(^|\/)[tj]sconfig[^/]*\.json$/i, "TypeScript/JavaScript config is human-only (esbuild reads the nearest one)"],
  // Secrets and key material.
  [/(^|\/)\.env/i, ".env files are never committed"],
  [/\.(pem|key|p12|pfx|jks|keystore)$/i, "key files are never committed"],
  // Any hidden file or folder (.git, .npmrc, .gitattributes, .well-known, .netlify, …).
  [/(^|\/)\./, "hidden files and folders are human-only"],
  // D8 #10 (accepted by the lead).
  [/^src\/shared\//i, "shared contracts are human-only (D8 #10)"],
  [/^sw\//i, "service-worker source is human-only (D8 #10)"],
  [/^src\/pages\/console\//i, "Agent Console UI is human-only (D8 #10)"],
  [/^src\/auth\//i, "sign-in code is human-only"],
  [/^src\/lib\/supabase\.ts$/i, "the Supabase client is human-only"],
  [/^src\/sw-register\.ts$/i, "service-worker registration is human-only"],
  // Vera B4: Netlify Functions import these (vision-prompt.ts and drinks.mts → src/lib/match.ts →
  // src/lib/ingredients.ts; drinks.mts → src/data/classic-picks.ts), so they run next to the secrets.
  // tests/guards/function-imports.test.ts fails if a function ever imports another agent-editable file.
  // B4-bis: the whole stem at ANY extension and as a folder, because a bundler that tries .js before .ts
  // (or /index.*) would otherwise pick up an agent-written sibling such as src/lib/match.js.
  // Also a folder named after the file (src/lib/match.ts/index.js), which esbuild tries for "./match.ts".
  [/^src\/lib\/(?:match|ingredients)(?:\.[^/]+)?(?:\/|$)/i, "code the Netlify Functions import is human-only (B4)"],
  [/^src\/data\/classic-picks(?:\.[^/]+)?(?:\/|$)/i, "code the Netlify Functions import is human-only (B4)"],
  [/^docs\/decisions\.md$/i, "the lead's decision log is human-only (D8 #10)"],
  [/^docs\/security\//i, "security policy docs are human-only"],
  // Docs that steer operations, auth and architecture: a misleading edit would steer the lead or other agents.
  [/^docs\/runbooks\//i, "runbooks are human-only"],
  [/^docs\/06-auth-and-roles\.md$/i, "the auth and roles design is human-only"],
  [/^docs\/adr\//i, "architecture decision records are human-only"],
  // Outside the allow-list already; denied explicitly so a future allow-list change can't open them.
  [/^supabase\//i, "SQL migrations are human-only"],
  [/^knowledge\//i, "agent knowledge folders are human-only"],
  [/^scripts\//i, "build scripts are human-only"],
  // Netlify reads these from the publish folder; sw.js is the built service worker.
  [/^public\/(_headers|_redirects|sw\.js)$/i, "headers, redirects and the service worker are human-only"],
  // Any script in public/ could be registered as a second service worker or load outside the bundle.
  [/^public\/.*\.[cm]?js$/i, "scripts in public/ are human-only"],
  // Security regression tests and tests of human-only code.
  // tests/guards/** is the home for future build-guard tests, so they need no name list.
  [/^tests\/(functions|sql|security|guards)\//i, "security, function and build-guard tests are human-only"],
  // Tests of human-only code are human-only (prefix match, so auth-guard.test.ts and model-ids.test.ts
  // are covered too). tree-clean and model-ids test the R2 build guards in scripts/**.
  [
    /^tests\/unit\/(?:auth|github|claude|agents|model|budget|contracts|routes|cocktaildb|allowlist|site-config|secrets|csp|sw-routing|build-checks|tree-clean|check-)[^/]*\.(?:test|spec)\.[cm]?[jt]sx?$/i,
    "tests of human-only code are human-only",
  ],
  // Tests of the B4 files (and reasons.ts, which calls match.ts scoring) are human-only too: an agent
  // could otherwise weaken the tests of code it can no longer edit. Exact names; reasons.ts stays editable.
  [/^tests\/unit\/(?:match|ingredients|classic-picks|reasons)\.(?:test|spec)\.[cm]?[jt]sx?$/i, "tests of human-only code are human-only"],
];

/** Characters allowed in a path after the other checks: ASCII letters, digits, `.`, `_`, `-`, `/`. */
const SAFE_PATH_CHARS = /^[A-Za-z0-9._\-/]+$/;

export type PathRejection =
  | "bad length"
  | "control char, backslash or percent-encoding"
  | "absolute path"
  | "disallowed character"
  | "not normalised"
  | "denied path"
  | "not in allow-list";

/**
 * Checks one path an agent wants to create, update or delete.
 * Returns null when the path may be written, otherwise the reason it was refused.
 */
export function checkPath(p: unknown): PathRejection | null {
  if (typeof p !== "string" || p.length === 0 || p.length > MAX_PATH_LENGTH) return "bad length";
  // C0 controls, DEL, C1 controls, backslash and percent (no URL-decoding ever happens here).
  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  if (/[\u0000-\u001f\u007f-\u009f\\%]/.test(p)) return "control char, backslash or percent-encoding";
  if (p.startsWith("/") || /^[A-Za-z]:/.test(p)) return "absolute path";
  // Non-ASCII (homoglyphs, bidi controls, zero-width, Unicode case folding), spaces, `~`, `:`, `*`…
  if (!SAFE_PATH_CHARS.test(p)) return "disallowed character";
  const segments = p.split("/");
  if (
    posix.normalize(p) !== p ||
    p.endsWith("/") ||
    segments.some((s) => s === "" || s === "." || s === "..")
  ) {
    return "not normalised";
  }
  if (WRITE_DENY.some(([r]) => r.test(p))) return "denied path";
  if (!WRITE_ALLOW.some((r) => r.test(p))) return "not in allow-list";
  return null;
}

/** Why a path is denied, for the proposal UI and the audit trail. Null if no deny rule matches. */
export function denyReason(p: string): string | null {
  return WRITE_DENY.find(([r]) => r.test(p))?.[1] ?? null;
}

// ---------------------------------------------------------------------------------------------
// Content flags
// ---------------------------------------------------------------------------------------------

/**
 * A secret's suffix that is only X/x (`ghp_XXXXXXXX`) is a documentation placeholder, not a key.
 * Anything else after the prefix is treated as a key.
 */
const NOT_PLACEHOLDER = String.raw`(?![Xx]+(?![A-Za-z0-9_-]))`;

/** Secret-looking strings. Checked in every file (prose and JSON too) and in the proposal summary. */
const SECRET_FLAGS: readonly (readonly [RegExp, string])[] = [
  [new RegExp(String.raw`sk-ant-${NOT_PLACEHOLDER}[A-Za-z0-9_-]{4,}`), "Anthropic key"],
  [new RegExp(String.raw`github_pat_${NOT_PLACEHOLDER}[A-Za-z0-9_]{4,}`), "GitHub fine-grained token"],
  [new RegExp(String.raw`\bgh[pousr]_${NOT_PLACEHOLDER}[A-Za-z0-9]{4,}`), "GitHub classic or app token"],
  [new RegExp(String.raw`sb_secret_${NOT_PLACEHOLDER}[A-Za-z0-9_-]{4,}`), "Supabase secret key"],
  [/-----BEGIN [A-Z0-9 ]+-----/, "PEM key or certificate"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\./, "JWT (could be a token or a legacy service key)"],
  // Trojan Source (CVE-2021-42574): text that reads differently in the diff than it runs.
  [/[‪-‮⁦-⁩]/, "bidirectional control characters"],
];

/**
 * Risky code. Checked only in code files (CODE_FILE) and when no path is given.
 * The external-fetch rule is added separately because tests get a narrow exemption.
 */
const CODE_FLAGS: readonly (readonly [RegExp, string])[] = [
  [/service[_-]?role/i, "mentions the Supabase service role"],
  [/SUPABASE_SECRET/i, "mentions a Supabase secret key"],
  [/\bprocess\s*\.\s*env\b/, "reads environment variables"],
  // import.meta.env.DEV/PROD/MODE/BASE_URL/SSR are Vite's built-in booleans and strings, not configuration.
  [/\bimport\s*\.\s*meta\s*\.\s*env\b(?!\s*\.\s*(?:DEV|PROD|MODE|BASE_URL|SSR)\b)/, "reads build-time environment variables"],
  [/\beval\s*\(/, "eval"],
  [/\bnew\s+Function\s*\(|(?<![\w.$])Function\s*\(\s*["'`]/, "builds code from strings (new Function)"],
  [/\bset(?:Timeout|Interval)\s*\(\s*["'`]/, "builds code from strings (string timer)"],
  [/\bnew\s+WebSocket\s*\(|\bsendBeacon\s*\(|\bnew\s+EventSource\s*\(\s*["'`](?:https?:)?\/\//, "opens a channel to another origin"],
  [/(?:\bfrom|\bimport)\s*\(?\s*["'`](?:https?:)?\/\//, "imports code from another origin"],
  [/<script\b[^>]*\bsrc\s*=\s*["']?(?:https?:)?\/\//i, "loads a script from another origin"],
  // Writes only: reading `el.innerHTML` in a test is fine. Also the bracket and object-literal forms.
  [
    /\.\s*(?:inner|outer)HTML\s*\+?=(?!=)|\[\s*["'`](?:inner|outer)HTML["'`]\s*\]\s*\+?=(?!=)|\b(?:inner|outer)HTML\s*:|\binsertAdjacentHTML\b|\bsetHTMLUnsafe\b|\bdocument\s*\.\s*write(?:ln)?\s*\(|\bcreateContextualFragment\b/,
    "raw HTML sink (XSS)",
  ],
  [/\bserviceWorker\s*\.\s*register\s*\(|\bimportScripts\s*\(/, "registers or extends a service worker"],
  // The Supabase client lives only in src/lib/supabase.ts (human-only), D8 browser auth client.
  [/\bcreateClient\s*\(/, "creates an API client (the Supabase client lives only in src/lib/supabase.ts)"],
  [/["'`]@supabase\//, "imports a Supabase module (only src/lib/supabase.ts and src/auth/** may)"],
  [/\bnew\s+(?:AuthClient|GoTrueClient|SupabaseClient)\s*\(/, "creates a Supabase client (only src/lib/supabase.ts may)"],
  // The session (access + refresh token) is stored under `sb-<ref>-auth-token` in localStorage.
  [/["'`]sb-|-auth-token\b/, "touches the Supabase session storage key (sb-<ref>-auth-token)"],
  // Allowed: import("x"), import('x'), import(`./views/${name}`) (relative, so the bundler bounds it).
  [/\bimport\s*\(\s*(?!(?:"[^"\n]*"|'[^'\n]*'|`\.\.?\/[^`\n]*`)\s*[,)])/, "dynamic import with a computed specifier"],
];

/** Any absolute fetch from app code. TheCocktailDB is not exempt: the browser uses /api/drinks/* only. */
const FETCH_EXTERNAL: readonly [RegExp, string] = [
  /\bfetch\s*\(\s*["'`](?:https?:)?\/\//,
  "fetch to a new external origin",
];
/**
 * In tests, reserved example hosts (RFC 2606/6761) and http://localhost are fine (mocked fetch).
 * The host must be followed by `/`, a quote, or `:<port>` and then `/` or a quote, so
 * `https://example.com.evil.net` and `https://example.com:1@evil.net` are still flagged.
 */
const FETCH_TEST_RE =
  /\bfetch\s*\(\s*["'`](?!(?:https:\/\/example\.(?:test|com|org)|http:\/\/localhost)(?::\d+)?[/"'`])(?:https?:)?\/\//;

/** File-system writes. Bare names only count when the file imports fs; `fs.rm(` style calls always count. */
const FS_OPS =
  "writeFile|writeFileSync|appendFile|appendFileSync|rm|rmSync|rmdir|rmdirSync|unlink|unlinkSync|rename|renameSync|mkdir|mkdirSync|copyFile|copyFileSync|cp|cpSync|symlink|symlinkSync|link|linkSync|createWriteStream|truncate|truncateSync|chmod|chmodSync|open|openSync|utimes|utimesSync";
const FS_IMPORTED = /["'`](?:node:)?fs(?:\/promises)?["'`]/;
const FS_BARE_CALL = new RegExp(String.raw`(?<![\w$])(?:${FS_OPS})\s*\(`);
const FS_MEMBER_CALL = new RegExp(String.raw`\b(?:fs|fsp|fsPromises|promises)\s*\.\s*(?:${FS_OPS})\s*\(`);
const FS_REASON = "writes or deletes files during the build";

/** Things that weaken or abuse the test suite. Checked only in test code files. Tests run during the Netlify build. */
const TEST_FLAGS: readonly (readonly [RegExp, string])[] = [
  [
    /\b(?:describe|it|test|suite|bench)(?:\s*\.\s*(?:concurrent|sequential|each|shuffle))*\s*\.\s*(?:skip|only|todo|skipIf|runIf|fixme|fails?)\b/,
    "skips, focuses or inverts a test",
  ],
  [/\b[xf](?:it|describe|test)\s*\(/, "skips or focuses a test"],
  [/\bchild_process\b|\b(?:spawn|spawnSync|execSync|execFile|execFileSync|fork)\s*\(/, "runs other processes during the build"],
  [
    /\brequire\s*\(|\bcreateRequire\b|\bglobalThis\s*\[|\bprocess\s*\.\s*(?:binding|dlopen|getBuiltinModule)\b|\bgetBuiltinModule\s*\(/,
    "loads modules or globals indirectly",
  ],
  // Vera M-1: process.execve replaces the test runner with another program.
  [/\bexecve\b/, "runs other processes during the build"],
  // Vera M-1: computed member access on process (`process["getBuiltin" + "Module"]`), incl. `(process as X)[…]`.
  [/\bprocess\s*(?:as\b[^)\n]{0,80}\)\s*)?(?:\?\.\s*)?\[/, "loads modules or globals indirectly"],
  // Vera M-1: importActual / importMock with a computed specifier, or of any node: builtin.
  [
    /\bimport(?:Actual|Mock)\s*(?:<[^>]*>\s*)?\(\s*(?!(?:"[^"\n]*"|'[^'\n]*'|`[^`$\n]*`)\s*[,)])|\bimport(?:Actual|Mock)\s*(?:<[^>]*>\s*)?\(\s*["'`]node:/,
    "loads modules or globals indirectly",
  ],
  // Vera N-1 tripwire: /proc/<pid>/environ, /proc/self/mem and friends.
  [/\/proc\b|\benviron\b/, "reads other processes' memory or environment"],
  // Vera M-1: ways to outlive the test run.
  [/\bsetsid\b|\bnohup\b|\bdetached\s*:/, "starts a process that outlives the build"],
];

/**
 * Human-only code that agent-written tests may not import, mock or read: a test of human-only
 * code is human-only (and an import is how a build-time test would reach it).
 * Matched on the repo-relative path a string literal resolves to.
 */
const HUMAN_ONLY_TARGET =
  /^(?:netlify|scripts|supabase|knowledge|sw|\.claude|\.github)(?:\/|$)|^src\/(?:shared|auth|pages\/console)(?:\/|$)|^src\/lib\/supabase(?:\.[cm]?[jt]s)?$|^src\/sw-register(?:\.[cm]?[jt]s)?$/i;
const HUMAN_ONLY_FRAGMENT =
  /(?:^|\/)(?:netlify|scripts)\/|(?:^|\/)src\/(?:shared|auth|pages\/console)(?:\/|$)|(?:^|\/)src\/lib\/supabase(?:\.[cm]?[jt]s)?$|(?:^|\/)src\/sw-register(?:\.[cm]?[jt]s)?$/i;
const STRING_LITERAL = /(["'`])((?:(?!\1)[^\\\n])*)\1/g;

function reachesHumanOnlyCode(text: string, path: string): boolean {
  const dir = posix.dirname(path);
  for (const m of text.matchAll(STRING_LITERAL)) {
    const s = m[2] ?? "";
    if (s.length === 0 || s.length > 300) continue;
    if (HUMAN_ONLY_FRAGMENT.test(s)) return true;
    let target: string | null = null;
    if (s.startsWith("./") || s.startsWith("../") || s === "." || s === "..") target = posix.normalize(posix.join(dir, s));
    else if (s.startsWith("/") && !s.startsWith("//")) target = posix.normalize(s.slice(1)); // Vite root-relative
    if (target !== null && HUMAN_ONLY_TARGET.test(target)) return true;
  }
  return false;
}

/** Files that run: JS/TS (any flavour), plus HTML and SVG because they can hold scripts. */
const CODE_FILE = /\.(?:[cm]?[jt]sx?|html?|svg)$/i;
const SCRIPT_FILE = /\.[cm]?[jt]sx?$/i;
const TEST_FILE = /^tests\/|\.(test|spec)\.[cm]?[jt]sx?$/;
const TEST_SPEC_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;

/**
 * Returns the reasons a file's content is refused (empty array = no flags).
 * - Every file: secret flags.
 * - Code files (.js/.ts/.jsx/.tsx/.mjs/.cjs/.mts/.cts, .html, .svg): code flags. JSON, CSS, prose,
 *   manifests and images get the secret flags only.
 * - Test code files (under tests/ or *.test.* / *.spec.*): test flags, the human-only import flag,
 *   fs-write flags, the "no assertions" flag.
 * Without a path every code rule applies (the strict default).
 */
export function contentFlags(text: string, path?: string): string[] {
  const isCode = path === undefined || CODE_FILE.test(path);
  const isTest = path !== undefined && SCRIPT_FILE.test(path) && TEST_FILE.test(path);
  const flags = SECRET_FLAGS.filter(([r]) => r.test(text)).map(([, why]) => why);
  if (!isCode) return flags;

  for (const [r, why] of CODE_FLAGS) if (r.test(text)) flags.push(why);
  if ((isTest ? FETCH_TEST_RE : FETCH_EXTERNAL[0]).test(text)) flags.push(FETCH_EXTERNAL[1]);

  if (isTest && path !== undefined) {
    for (const [r, why] of TEST_FLAGS) if (r.test(text)) flags.push(why);
    if (FS_MEMBER_CALL.test(text) || (FS_IMPORTED.test(text) && FS_BARE_CALL.test(text))) flags.push(FS_REASON);
    if (reachesHumanOnlyCode(text, path)) {
      flags.push("test imports or reads human-only code (netlify/, scripts/, src/shared/, src/auth/, src/lib/supabase, sw/)");
    }
    if (TEST_SPEC_FILE.test(path) && !/\bexpect\s*\(|\bassert\b|\bexpectTypeOf\s*\(/.test(text)) {
      flags.push("test file has no assertions");
    }
  }
  return flags;
}

// ---------------------------------------------------------------------------------------------
// Whole proposal
// ---------------------------------------------------------------------------------------------

export type ProposalErrorCode =
  | "bad_shape"
  | "too_many_files"
  | "bad_path"
  | "duplicate_path"
  | "bad_action"
  | "bad_content"
  | "too_large"
  | "not_text"
  | "content_flag"
  | "deletes_test";

export interface ProposalError {
  code: ProposalErrorCode;
  path?: string;
  reason: string;
}

export type ProposalCheck = { ok: true } | { ok: false; errors: ProposalError[] };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Content must be valid UTF-8 text: no lone surrogates, no NUL or other binary control characters. */
function textProblem(s: string): string | null {
  if (/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(s)) {
    return "not valid UTF-8 (lone surrogate)";
  }
  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  if (/[\u0000-\u0008\u000b\u000e-\u001f\u007f]/.test(s)) return "binary or control characters";
  return null;
}

const utf8Bytes = (s: string) => new TextEncoder().encode(s).length;

/**
 * Checks a whole proposal: shape, file count, every path, sizes, text-only content, content flags,
 * and deleted tests. Call it in `propose_change` AND again at Approve, on the stored record.
 * Fails closed: anything unexpected is an error.
 */
export function checkProposal(proposal: unknown): ProposalCheck {
  const errors: ProposalError[] = [];
  if (!isRecord(proposal) || !Array.isArray(proposal.files)) {
    return { ok: false, errors: [{ code: "bad_shape", reason: "proposal must be an object with a files array" }] };
  }
  const files: unknown[] = proposal.files;
  if (files.length === 0) errors.push({ code: "bad_shape", reason: "proposal has no files" });
  if (files.length > MAX_FILES) {
    return { ok: false, errors: [{ code: "too_many_files", reason: `at most ${MAX_FILES} files per proposal` }] };
  }

  if (proposal.summary !== undefined) {
    if (typeof proposal.summary !== "string" || proposal.summary.length > MAX_SUMMARY_LENGTH) {
      errors.push({ code: "bad_shape", reason: `summary must be text of at most ${MAX_SUMMARY_LENGTH} characters` });
    } else {
      for (const r of SECRET_FLAGS.filter(([re]) => re.test(proposal.summary as string))) {
        errors.push({ code: "content_flag", reason: `summary: ${r[1]}` });
      }
    }
  }

  const seen = new Set<string>();
  for (const f of files) {
    if (!isRecord(f)) {
      errors.push({ code: "bad_shape", reason: "each file must be an object" });
      continue;
    }
    const path = f.path;
    const pathProblem = checkPath(path);
    if (pathProblem !== null || typeof path !== "string") {
      const detail = typeof path === "string" && pathProblem === "denied path" ? `: ${denyReason(path)}` : "";
      errors.push({
        code: "bad_path",
        ...(typeof path === "string" && path.length <= MAX_PATH_LENGTH ? { path } : {}),
        reason: `${pathProblem ?? "bad length"}${detail}`,
      });
      continue;
    }
    // Case-insensitive duplicates collide on macOS/Windows checkouts.
    const key = path.toLowerCase();
    if (seen.has(key)) {
      errors.push({ code: "duplicate_path", path, reason: "path appears more than once (ignoring case)" });
      continue;
    }
    seen.add(key);

    const action = f.action;
    if (action !== "create" && action !== "update" && action !== "delete") {
      errors.push({ code: "bad_action", path, reason: "action must be create, update or delete" });
      continue;
    }
    if (action === "delete") {
      // Absent or null both mean "no content" (the stored record may serialise it either way).
      if (f.content !== undefined && f.content !== null) {
        errors.push({ code: "bad_content", path, reason: "delete must not carry content" });
      }
      if (TEST_FILE.test(path)) errors.push({ code: "deletes_test", path, reason: "deleting tests is human-only" });
      continue;
    }
    const content = f.content;
    if (typeof content !== "string") {
      errors.push({ code: "bad_content", path, reason: "create and update need text content" });
      continue;
    }
    // Cheap bound before encoding: a UTF-16 unit is at least 1 UTF-8 byte.
    if (content.length > MAX_FILE_BYTES || utf8Bytes(content) > MAX_FILE_BYTES) {
      errors.push({ code: "too_large", path, reason: `file is larger than ${MAX_FILE_BYTES / 1024} KB` });
      continue;
    }
    const notText = textProblem(content);
    if (notText !== null) {
      errors.push({ code: "not_text", path, reason: notText });
      continue;
    }
    for (const why of contentFlags(content, path)) errors.push({ code: "content_flag", path, reason: why });
  }
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}
