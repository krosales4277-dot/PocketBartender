// Strings that must never appear in the built site (ci-cd-and-release, D7, D8).
// Split so this file itself never contains a full token prefix that a scanner could flag.
// Scan 1 (dist/): broad substrings. Narrowing was rejected by security-expert (Vera): any hit fails.
export const SECRET_PATTERNS = [
  "sk-" + "ant-", "github_" + "pat_", "gh" + "p_", "sb_" + "secret_", "service" + "_role",
  "-----" + "BEGIN", "ANTHROPIC_" + "API_KEY", "GITHUB_" + "TOKEN",
];

// Scan 2 (agent files, knowledge, function code): full-token shapes only, because those folders may
// legitimately talk about the prefixes. Each entry is [label, regex].
export const TOKEN_REGEXES = /** @type {[string, RegExp][]} */ ([
  ["Anthropic key", new RegExp("sk-" + "ant-[A-Za-z0-9_-]{20,}")],
  ["GitHub fine-grained token", new RegExp("github_" + "pat_[A-Za-z0-9_]{20,}")],
  ["GitHub token", new RegExp("\\bgh[pousr]" + "_[A-Za-z0-9]{30,}")],
  ["Supabase secret key", new RegExp("sb_" + "secret_[A-Za-z0-9_-]{16,}")],
  ["private key block", new RegExp("-----" + "BEGIN [A-Z ]*PRIVATE KEY-----")],
  ["AWS access key", /\bAKIA[0-9A-Z]{16}\b/],
  ["Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
]);

const JWT = /eyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;

/** @param {string} jwt @returns {Record<string, unknown> | null} the decoded payload, or null */
export function jwtPayload(jwt) {
  try {
    const p = JSON.parse(Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString("utf8"));
    return p && typeof p === "object" ? p : null;
  } catch { return null; }
}

/** @param {string} text @returns {string[]} the patterns found in text (broad scan) */
export function findSecrets(text) {
  return SECRET_PATTERNS.filter((p) => text.includes(p));
}

/** @param {string} text @returns {string[]} labels of JWT-shaped strings whose role is service_role */
export function findServiceJwts(text) {
  return (text.match(JWT) ?? []).filter((j) => jwtPayload(j)?.role === "service" + "_role").map(() => "service-role JWT");
}

/** @param {string} text @returns {string[]} labels of full tokens found (strict scan) */
export function findTokens(text) {
  return [...TOKEN_REGEXES.filter(([, re]) => re.test(text)).map(([l]) => l), ...findServiceJwts(text)];
}

/** A Supabase publishable key: new `sb_publishable_...` form, or a legacy JWT whose role is anon. @param {string} key */
export function isPublishableKey(key) {
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true;
  if (!/^eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key)) return false;
  return jwtPayload(key)?.role === "anon";
}
