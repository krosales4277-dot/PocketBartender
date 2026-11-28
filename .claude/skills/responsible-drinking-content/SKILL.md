---
name: responsible-drinking-content
description: "Responsible-drinking rules for Pocket Bartender's content and UI: alcohol labels, mocktail alternatives, age notice, allergen disclaimer, no health claims, safe copy for AI blurbs. Use when writing any user-facing drink text or reviewing AI output."
metadata:
  roster-id: S16
  owner: mixology-expert
---

# Responsible-drinking content

- Label every drink clearly: Alcoholic / Non-alcoholic / Alcohol optional (from `strAlcoholic`). Text plus icon, never colour alone.
- Offer a non-alcoholic alternative next to alcoholic results when one exists; "Mocktails only" is one tap away.
- First launch: a short age notice ("For adults of legal drinking age where you live. Mocktails are for everyone."). Wording is still open with the lead.
- Never encourage heavy drinking, drinking games, drink-driving or drinking by minors. No "strongest", "get wasted", shot-count copy.
- No medical or health claims about alcohol or ingredients.
- Allergens: "TheCocktailDB is a recipe source, not an allergen guide. Check product labels." on recipe screens with dairy, egg, nuts, etc.
- AI-written blurbs: grounded in the recipe record, at most 2 sentences, same rules as above. Reject and fall back to no blurb if they break a rule.
- Attribution on every recipe: "Recipe data and imagery: TheCocktailDB".
