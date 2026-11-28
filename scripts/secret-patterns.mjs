// Strings that must never appear in the built site (ci-cd-and-release, D7).
// Split so this file itself never contains a full token prefix that a scanner could flag.
export const SECRET_PATTERNS = ["sk-" + "ant-", "github_" + "pat_", "gh" + "p_", "sb_" + "secret_", "service" + "_role"];

/** @param {string} text @returns {string[]} the patterns found in text */
export function findSecrets(text) {
  return SECRET_PATTERNS.filter((p) => text.includes(p));
}
