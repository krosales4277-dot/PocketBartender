---
name: ci-cd-and-release
description: "Pocket Bartender's build, CI checks, deploy and release process on Netlify: pipeline steps, secret grep, Deploy Previews, release checklist and rollback. Use when changing the pipeline or shipping a release."
metadata:
  roster-id: S33
  owner: netlify-engineer
---

# CI/CD and release

Pipeline (Netlify build or GitHub Actions; `.github/` is human-only):
```
npm ci
npm run lint && npm run typecheck
npm test                 # sandboxed Vitest (scripts/run-tests-sandboxed.mjs), see below
npm run build            # runs the checks; the LAST step is the tree-clean guard
npm run check:secrets    # grep dist/ for sk-ant-, github_pat_, ghp_, sb_secret_, service_role
npx playwright test      # e2e + axe (PRs / Deploy Previews)
npx lhci autorun         # performance budgets
```
- **Sandboxed `npm test`** (ADR 0003, `docs/runbooks/build-sandbox.md`): agents may propose tests that run in the build, so Vitest runs under Node's permission model (writes only to one temp dir), `node_modules` is fingerprinted before and after, and `scripts/check-tree-clean.mjs` is the **last** build step (fails on any changed or untracked file or unexpected ignored file). `npm run test:raw` is for quick local runs only (the canary fails there). `tests/guards/**` is human-only (denied to the console). Four layers: (1) Node permission model; (2) full `node_modules` fingerprint; (3) `/proc` survivor sweep (on Netlify/CI only, local orphans only); (4) tree-clean incl. ignored files. The test process gets an environment allow-list. Caveat: `/proc` reads of ancestor environments are not blocked, so the Builds scope must hold no secrets (see `env-and-secrets-config`). A red canary means Approve stays off (`CONSOLE_APPROVE_ENABLED` unset).
- A failing step fails the deploy. Never skip or disable a test to get green.
- Deploys: push to `main` → production (including console Approve commits, D4). Branches/PRs → Deploy Previews.
- Release checklist: CI green; `security-testing` and `device-and-pwa-testing` done; privacy notice and attributions present (TheCocktailDB); Free-plan usage OK; `docs/decisions.md` current.
- Rollback: Netlify Deploys → last good deploy → Publish; then a revert commit on `main`. Write what happened in `docs/qa/incidents.md`.
- Tag releases `vYYYY.MM.DD` in Git for traceability.
