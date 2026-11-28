# Example 2 — A good skill vs. a weak one

**Good** (`.claude/skills/netlify-blobs/SKILL.md`, abbreviated):
```markdown
---
name: netlify-blobs
description: "Use Netlify Blobs in Pocket Bartender for caches, job state, proposals and rate counters: stores, keys, consistency, conditional writes. Use when reading or writing Blobs from a function."
metadata:
  roster-id: S10
  owner: netlify-engineer
---
# Netlify Blobs
- `getStore(name)` is site-wide… Default consistency is eventual (60 s)… use `consistency: "strong"` for jobs, proposals, counters.
| Store | Keys | Consistency |
…
```
* Third-person description with **what + when**, key use case first, well under 1,024 chars.
* Project-specific facts the model can't know (our store names, which data needs strong consistency).
* Short, imperative, a table instead of prose.

**Weak:**
```markdown
---
name: Blobs Helper!
description: Helps with storage.
disable-model-invocation: true
---
Netlify Blobs is a storage product. Storage is important because… (300 lines of general explanation)
```
* Name has uppercase, a space and `!` (spec: lowercase, digits, hyphens).
* Description says neither what exactly nor when.
* `disable-model-invocation: true` → it can **never be preloaded** into an agent.
* Explains what Claude already knows; costs tokens every turn.
