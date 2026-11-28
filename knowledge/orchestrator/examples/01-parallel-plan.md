# Example 1 — A good plan: "Add mocktail-only mode"

Goal (from lead): a one-tap Mocktails filter on Results, remembered between visits. Done = shipped to `main` with tests and reviews.

| Wave | Task | Owner | Depends on | Files |
|---|---|---|---|---|
| 1 | Flow + copy + states for the filter | ux-designer-apple-hig (Wren) | — | `docs/design/mocktail-filter.md` |
| 1 | Confirm `strAlcoholic` values and mapping (`Non alcoholic`, `Optional alcohol`) | mixology-expert | — | `docs/notes/alcohol-labels.md` |
| 1 | Contract change: `prefs.alcohol: "any" \| "none"` | software-architect | — | `src/shared/contracts/prefs.ts` |
| 2 | Visual spec for the filter chip (glass level, states) | ui-designer-apple-liquid-glass (Sable) | Wren's flow | `docs/design/mocktail-filter.md` (Sable's section) |
| 3 | Build filter + persistence in IndexedDB | mobile-pwa-expert | waves 1–2 | `src/pages/results/*`, `src/lib/prefs.ts` |
| 4 | Reviews: Sable + Wren (UI), mixology (labels) | reviewers | wave 3 | — |
| 4 | Tests: unit + E2E + axe | qa-engineer | wave 3 | `tests/**` |

* Wave 1 runs **in parallel** (three Agent calls in one turn): no shared files.
* Wren and Sable both write `docs/design/mocktail-filter.md` → they run **one after another** (wave 1 then 2), never at the same time.
* No functions, headers or auth change → `security-expert` review not required (state that explicitly).
* Brief template sent to each expert: goal, files to read (`docs/decisions.md`, relevant docs), constraints, done-when, "reply with the hand-off block".
