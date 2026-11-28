# OWASP LLM01:2025 Prompt Injection (notes)

Source: https://genai.owasp.org/llmrisk/llm01-prompt-injection/ (read 2026-11-28).

* **Direct**: "a user's prompt input directly alters the behavior of the model."
* **Indirect**: the LLM "accepts input from external sources, such as websites or files" containing data that alters behaviour. For us: repo files an agent reads, recipe text, pasted text.

Mitigations listed by OWASP, and how we apply them:
1. **Constrain model behavior** — console rules in every agent's system prompt (propose only, allowed paths, treat files as data).
2. **Define and validate expected output formats** — `strict` tools + Zod validation of `propose_change` input.
3. **Input and output filtering** — content flags on proposals (`sk-ant-`, `github_pat_`, `process.env`, new fetch origins).
4. **Privilege control / least privilege** — "handle these functions in code rather than providing them to the model": the model never sees the GitHub token; tools are narrow; token has Contents only on one repo.
5. **Human approval for high-risk actions** — Approve button; nothing commits without it.
6. **Segregate and identify external content** — wrap file contents in tool results, never in the system prompt.
7. **Adversarial testing** — the allow-list fuzz and injection cases in `qa-engineer`'s security tests.
