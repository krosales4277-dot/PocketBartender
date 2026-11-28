---
name: prompt-engineering-and-evals
description: "Write, tune and test prompts for Pocket Bartender (agent prompts, the photo-to-ingredients prompt, pairing blurbs) and build small labelled eval sets to measure them. Use when a prompt or model changes or quality is in doubt."
metadata:
  roster-id: S03
  owner: meta-agent
---

# Prompt engineering and evals

## Writing prompts
- Say what to do, for whom, and what good output looks like. Prefer plain instructions over long rule lists.
- Put stable text first (system prompt), volatile text last, so prompt caching works.
- For machine-read output use structured outputs (a JSON schema / Zod) instead of asking for "JSON only".
- Ground the model: give it the recipe record or candidate list; tell it not to invent recipes, ingredients or measures.
- Current Claude models don't accept assistant prefill or forced `tool_choice`; steer with instructions and `strict` tools.

## Evals
- Keep evals in `tests/evals/<name>/` with inputs, expected outputs and a runner script.
- Photo → ingredients: 30–50 labelled photos (bars, fridges, food, poor light, rotated). Score precision and recall per canonical ingredient; track false "hallucinated" items separately.
- Pairing / blurbs: a rubric (grounded in the record, safe-drinking language, ≤ 2 sentences) graded by a human or a model.
- Before switching a model or editing a prompt: run the eval, record the score, change one thing, run again. Keep the change only if it's better.
- Real API runs cost money: get the lead's OK and state the expected cost first.
