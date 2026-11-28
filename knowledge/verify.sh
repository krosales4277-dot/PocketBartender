#!/usr/bin/env bash
# Runs every runnable worked example in knowledge/*/examples and fails if any fails.
# Needs Node 22.18+ (runs .ts directly) and `npm install` in this folder. No network or API keys needed:
# examples use recorded fixtures and local mock servers that follow the documented wire formats.
set -euo pipefail
cd "$(dirname "$0")"
run() { (cd "$(dirname "$1")" && node "$(basename "$1")") || { echo "FAIL $1"; exit 1; }; }
for f in \
  api-integration-expert/examples/01-cocktaildb-lookup-to-recipe.ts \
  api-integration-expert/examples/02-cached-fetch-with-timeout.ts \
  mobile-pwa-expert/examples/01-manifest/check-manifest.ts \
  mobile-pwa-expert/examples/02-offline-shell/prove-offline.ts \
  mobile-pwa-expert/examples/03-install-button/prove-install-ui.ts \
  agent-console-engineer/examples/01-streaming-chat/prove.ts \
  agent-console-engineer/examples/02-tool-loop/prove.ts \
  agent-console-engineer/examples/03-github-atomic-commit/prove.ts \
  security-expert/examples/01-password-hash.ts \
  security-expert/examples/02-session-cookie-and-csrf.ts \
  security-expert/examples/03-path-allowlist-and-content-flags.ts \
  netlify-engineer/examples/01-function-with-config.ts \
  netlify-engineer/examples/02-site-config/check-headers.ts \
  netlify-engineer/examples/03-background-job-idempotent.ts \
  ui-designer-apple-liquid-glass/examples/01-check-contrast.ts \
  ui-designer-apple-liquid-glass/examples/02-prove-tab-bar.ts \
  ui-designer-apple-liquid-glass/examples/03-check-type-scale.ts \
  ux-designer-apple-hig/examples/03-prove-sheet.ts \
  orchestrator/examples/03-validate-handoffs.ts \
  meta-agent/examples/03-validate-team.ts \
  software-architect/examples/02-shared-contract.ts \
  software-architect/examples/03-endpoint-budget.ts \
  mixology-expert/examples/01-parse-recipes.ts \
  mixology-expert/examples/02-rank-for-my-bar.ts \
  mixology-expert/examples/03-balance.ts \
  supabase-auth-engineer/examples/01-verify-jwt-and-role.ts \
  supabase-auth-engineer/examples/02-approve-step-up.ts \
  supabase-auth-engineer/examples/03-profiles-rls/prove-rls.ts
do run "$f"; done
(cd qa-engineer/examples && npx playwright test --trace off --reporter=line) || { echo "FAIL qa-engineer Playwright suite"; exit 1; }
echo "ALL KNOWLEDGE EXAMPLES PASS"
