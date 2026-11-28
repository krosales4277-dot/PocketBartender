# Anthropic: Building effective agents (notes)

Source: https://www.anthropic.com/engineering/building-effective-agents (read 2026-11-28).

* **Workflows** = "LLMs and tools are orchestrated through predefined code paths". **Agents** = "LLMs dynamically direct their own processes and tool usage".
* **Orchestrator-workers** fits "complex tasks where you can't predict the subtasks needed… subtasks aren't pre-defined, but determined by the orchestrator based on the specific input." That's us.
* **Parallelization:** *sectioning* (independent subtasks in parallel) and *voting* (same task several times for diverse outputs — useful for reviews, e.g. two reviewers on a risky change).
* **Prompt chaining with gates:** check intermediate results before continuing (our required reviews are gates).
* **Evaluator-optimizer:** one generates, another evaluates in a loop (design ↔ review with Sable/Wren; code ↔ qa-engineer).
* Principles: "Maintain simplicity", "Prioritize transparency by explicitly showing the agent's planning steps", document and test the tools. "Start with simple prompts… add multi-step agentic systems only when simpler solutions fall short." → don't spin up five agents for a one-file fix.
