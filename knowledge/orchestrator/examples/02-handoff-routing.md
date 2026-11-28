# Example 2 — Routing a hand-off (good vs bad)

`agent-console-engineer` returns:
```
STATUS: needs-review
SUMMARY: Added propose_change validation and the Approve endpoint. Approve commits to main via the Git Data API with force:false.
CHANGED: netlify/functions/console-proposals.mts, netlify/functions/_shared/allowlist.ts, tests/allowlist.test.ts
HANDOFF: security-expert: review allow-list and Approve flow (auth, CSRF, conflict handling) before merge
HANDOFF: qa-engineer: add the allow-list fuzz cases from the security-testing skill and run them
QUESTIONS FOR LEAD: none
```

**Good routing (orchestrator):** start `security-expert` and `qa-engineer` **in parallel** (different outputs: a review vs. tests in `tests/`), each with a self-contained brief:

> security-expert — Review the Agent Console Approve flow just built. Read `netlify/functions/console-proposals.mts`, `netlify/functions/_shared/allowlist.ts`, `docs/04-agent-console.md` §6–7 and `docs/decisions.md` (D2, D4). Check: session + Sec-Fetch-Site/Origin/header on POST, allow-list run again at approve, base-SHA conflict check, `force:false` ref update, no token in responses. Reply with findings ranked by severity and the hand-off block.

**Bad routing:** "security-expert: please review what the console engineer did" (no files, no criteria, no decisions) — the subagent starts without our history and will guess.

When both reply: if security finds a High issue → route back to `agent-console-engineer` with the finding; only report "done" to the lead after security says "pass" and QA is green.
