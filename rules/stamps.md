---
paths:
  - '**/*.{js,md,ts,tsx}'
---

# Stamps

Stamp what a future editor must re-ground—rules, standing claims, incident-derived exceptions—never prose whose truth doesn't age.

Wrap each stamp in quill brackets, `⁅ ⁆`, so one grep finds them all, every unchecked claim included.

Dates are ISO (`2026-07-19`), never the `MM/DD/YY` commit-subject format.

- `⁅measured <date> · <source>⁆`—an analytical result: a count, ratio, or benchmark derived rather than read; the source names what was counted, so the next editor can re-derive it.
- `⁅since <date> · <source>⁆`—when a rule or claim began or changed meaning; the source is external—a vendor doc, API behavior, a decision thread—never git.
- `⁅unverified <date> · <reason>⁆`—a claim that couldn't be checked.
- `⁅verified <date>⁆`—the last live check; replaces `⁅unverified …⁆` once checked.
