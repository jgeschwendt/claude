---
paths:
  - '**/*.{css,exs,html,js,md,rs,sh,toml,ts,tsx,yaml}'
---

# Stamps

A stamp dates a claim that can go stale, so the next editor knows what to check again. Its brackets let one search for `⁅` find them all.

- `⁅measured 2026-07-19 · <what was counted>⁆`: a number we worked out.
- `⁅since 2026-07-19 · <source>⁆`: when a rule began, and on whose word; never git's.
- `⁅unverified 2026-07-19 · <why>⁆`: not checked yet; `⁅verified 2026-07-19⁆` replaces it.

They go in a docs page, a skill's body or a source comment; never in a CLAUDE.md, an AGENTS.md, a rule or a description, where every session pays for them.
