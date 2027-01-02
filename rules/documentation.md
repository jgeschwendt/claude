---
paths:
  - '**/*.{html,md}'
---

# Documentation

- **Docs are HTML pages built like `gigantic-code/tools`'**: copy its place, name, layout and sections, never an older page's.
- **Markdown only where a tool reads it**: AGENTS.md, SKILL.md, rules, routines, prompts, the README. Any other is folded into the page and deleted.
- **A README is a cover**: name, one sentence, a link to the page. Any other copy drifts.
- **The page is the spec**: it ships in the change it describes, and a decision lands on it before you report it. Present tense; the unbuilt is under `#next`, the gone is in git.
- **Contracts on the page, operations in AGENTS.md, a gate's wiring in a comment beside it.**
- **Someone new to the language can follow it**: each term explained with an example before it is used, no sentence with two readings, none that could go.
- **A decision carries its reason and what would change it**, a thing left out included. Gaps are closed, never parked.
- **A figure is drawn in the page**, in the style of those it has, never an image file, and only for a shape words cannot carry. It makes full sense at first glance, before any control is touched. Look at it wide and narrow, light and dark.
- **An example's output is from a real run** the tests check.
- **An edit owns the whole file**: every claim in it checked live, else stamped (`rules/stamps.md`).
