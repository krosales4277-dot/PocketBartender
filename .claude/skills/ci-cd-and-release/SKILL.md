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
npm run test             # unit + contract + function
npm run build
npm run check:secrets    # grep dist/ for sk-ant-, github_pat_, ghp_, sb_secret_, service_role
npx playwright test      # e2e + axe (PRs / Deploy Previews)
npx lhci autorun         # performance budgets
```
- A failing step fails the deploy. Never skip or disable a test to get green.
- Deploys: push to `main` → production (including console Approve commits, D4). Branches/PRs → Deploy Previews.
- Release checklist: CI green; `security-testing` and `device-and-pwa-testing` done; privacy notice and attributions present (TheCocktailDB); Free-plan usage OK; `docs/decisions.md` current.
- Rollback: Netlify Deploys → last good deploy → Publish; then a revert commit on `main`. Write what happened in `docs/qa/incidents.md`.
- Tag releases `vYYYY.MM.DD` in Git for traceability.
