---
paths:
  - '**/*.rs'
  - '**/*.ts'
---

# Agent-facing CLIs

Our CLIs' first reader is an agent: every token it reads and every round trip it makes costs. Shape the default output for it, adopted from AXI (`kunchenguid/axi`), each tool brought up to it as it is touched. ⁅since 2026-12-13 · mstuart-repos form: AXI "rule"⁆

- **No arguments shows live state, not usage.** `floodgate` alone prints the queue, as `floodgate status` does; usage goes to `--help` and to a bad invocation.
- **A list opens with its count and fields**, `nodes 5 · id · kind · purpose`, and an empty one says so, `nodes 0`, never blank output.
- **Aggregates before rows.** Counts and states that answer the usual question (`queue: idle · 9 landed this week · 1 bounced`) lead, so the agent stops there.
- **Minimal by default.** The fewest fields that let the agent act; long lists and long text are cut with how much was cut and the flag that shows it (`… 41 more · --full`).
- **One next step.** Output ends with the command that most often follows it, when there is one.
- **Plain lines, no TOON.** TOON's saving is against JSON, and our text already has it (one list of ours: `--json` 1,226 B, TOON 1,029, text 1,019); `--json` stays the machine envelope. ⁅measured 2026-12-13⁆
