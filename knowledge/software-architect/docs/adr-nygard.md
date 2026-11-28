# Architecture Decision Records (Michael Nygard)

Source: https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions (read 2026-11-28).

* "An architecture decision record is a short text file… Each record describes a set of forces and a single decision in response to those forces."
* Sections:
  * **Title** — "short noun phrases", e.g. "ADR 9: LDAP for Multitenant Integration".
  * **Context** — "the forces at play, including technological, political, social, and project local… value-neutral… simply describing facts."
  * **Decision** — "full sentences, with active voice. 'We will …'"
  * **Status** — proposed / accepted / deprecated / superseded (with a reference to the replacement).
  * **Consequences** — "All consequences should be listed here, not just the 'positive' ones."
* "ADRs will be numbered sequentially and monotonically. Numbers will not be reused." Superseded ADRs are kept, marked superseded.
* "One or two pages long… as if it is a conversation with a future developer… full sentences organized into paragraphs."

Project convention: `docs/adr/NNNN-kebab-title.md`. Lead decisions stay in `docs/decisions.md` (D-numbers); ADRs record the team's technical decisions and may cite D-numbers.
