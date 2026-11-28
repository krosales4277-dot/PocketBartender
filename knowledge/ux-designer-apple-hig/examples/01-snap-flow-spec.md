# Example 1 — Flow spec: "Snap my bar" (what a good UX hand-off looks like)

Docs used: `../docs/hig-tab-bars.md`, `../docs/hig-sheets.md`, `../docs/hig-onboarding-and-privacy.md`, `../docs/hig-accessibility-and-wcag22.md`.

**Job to be done:** "I'm standing at my counter and want a good drink I can make right now with what's here."

## Happy path
| Step | Screen | What the person does | What they see / hear |
|---|---|---|---|
| 1 | Snap tab (default) | Taps **Snap my bar** (primary, tinted glass, bottom third) | System camera / photo picker opens. No permission screen of ours before it. |
| 2 | Snap tab, analysing | — | Photo thumbnail + "Looking at your bar…" (status region, announced once). Cancel available. |
| 3 | Confirm ingredients | Removes a wrong chip, adds "Simple syrup" | Chips with "Remove Gin" buttons (44 px); "Add ingredient" opens a **sheet** (Cancel + Done, swipe to dismiss) |
| 4 | Results | Taps **Show drinks** | "12 drinks · 4 you can make now" announced; "Can make now" section first; each card: name, photo, Alcoholic / Non-alcoholic label (text + icon), "Missing: Triple sec" |
| 5 | Recipe | Taps a card | Ingredients with measures, glass, steps (ordered list), attribution, "Learn the technique" outbound link ("opens in browser") |

## Other states (every one designed, none left to the engineer)
| State | Design |
|---|---|
| No camera / prefers typing | "Type ingredients instead" link always visible under Snap; same Confirm screen |
| Empty photo result | "I couldn't spot any drink ingredients. Try a closer photo, or type them in." + both actions |
| Vision error / offline | "You're offline. Your saved bar still works." + **Use My Bar** button; never a raw error |
| Nothing makeable | Show closest matches with "Missing 1" first + one-tap **Mocktails** filter |
| First launch | One screen: short age notice ("For adults of legal drinking age where you live. Mocktails are for everyone.") + **Continue**. No other onboarding wall; tips appear in context. |
| Install (iPhone, in Safari) | Help in Settings ▸ "Add to Home Screen" (same place every screen, WCAG 3.2.6) |

## Acceptance criteria (for qa-engineer)
1. From launch to results in ≤ 4 taps with the camera, ≤ 6 typing.
2. Every interactive element has an accessible name and a ≥ 44×44 px target.
3. Focus never hides under the tab bar (WCAG 2.4.11); dragging chips is never required (2.5.7).
4. No permission prompt before the person taps Snap. The app never asks for location.
5. My Bar is never asked for twice in a session (3.3.7).
6. Every state above is reachable in the E2E suite with mocked `/api/vision`.
