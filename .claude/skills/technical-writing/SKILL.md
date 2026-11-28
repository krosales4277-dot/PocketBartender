---
name: technical-writing
description: "Write clear project documentation for Pocket Bartender: ADRs, docs in docs/, runbooks, change summaries and hand-off notes. Use when recording a decision, documenting a feature or explaining a change."
metadata:
  roster-id: S04
  owner: software-architect
---

# Technical writing

- Docs live in `docs/`. Add new topics to `docs/README.md`'s index.
- Decisions by the lead go in `docs/decisions.md` (D-numbers, newest first): decision, consequences, owners.
- Architecture decisions by the team: ADRs in `docs/adr/NNNN-title.md` with Context, Decision, Consequences, Status.
- Write for the reader who wasn't there: plain words, short sentences, lead with the answer.
- Use tables for comparisons and lists of settings; code blocks for commands and config.
- Cite official sources with links; mark your own reasoning as "(inference)".
- Runbooks: numbered steps, the exact command or UI path, how to tell it worked, how to undo.
- Change summaries: what changed, why, how to test, risks.
- Never paste secrets, tokens or real user data into docs.
