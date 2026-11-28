# Claude Code subagents: what matters for orchestration

Source: https://code.claude.com/docs/en/sub-agents (read 2026-11-28).

* **Start the team from the orchestrator:** `claude --agent orchestrator`. "When an agent runs as the main thread with claude --agent, it can spawn subagents using the Agent tool. To restrict which subagent types it can spawn, use Agent(agent_type) syntax in the tools field." The allow-list "applies only to an agent running as the main thread"; inside a subagent the type list is ignored.
* "If you omit Agent from the tools list entirely, the agent can't spawn any subagents" → our experts can't call each other; hand-offs come back to you.
* **Parallel:** "For independent investigations, spawn multiple subagents to work simultaneously… When subagents complete, their results return to your main conversation. Running many subagents that each return detailed results can consume significant context." → ask experts for the short hand-off block, not full dumps.
* **Chain:** "Each subagent completes its task and returns results to Claude, which then passes relevant context to the next subagent."
* A subagent "starts fresh" without your conversation history → every brief must be self-contained.
* By default, custom subagents spawned from the main conversation **start in the background**; permission prompts surface in the main session naming the subagent.
* **Limits:** nesting up to three layers below the main conversation (`CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`); **20** subagents running at once by default (`CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`), else "Concurrent subagent limit reached" — don't retry, wait for some to finish.
* Each subagent's `skills:` are preloaded in full at startup (up to 32).
