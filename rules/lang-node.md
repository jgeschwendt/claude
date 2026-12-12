---
paths:
  - '**/*.{cjs,cts,js,mjs,mts,ts}'
---

# Bun

For code Bun runs (`#!/usr/bin/env bun`, skill scripts).

- **Never import `node:*`.** Use the `Bun` global (`Bun.file`, `Bun.write`, `Bun.spawn`, `Bun.spawnSync`, `Bun.stdin.json()`, `Bun.env`); a builtin with no `Bun` equivalent comes through `process.getBuiltinModule("<name>")` at the call site.
- **The subcommand comes first: `bun test --cwd <dir>`, never `bun --cwd <dir> test`.** A flag before `test` runs the package.json `test` script instead, and where that script is the gate, the gate forks itself until memory runs out. ⁅since 2026-11-23 · two freezes ended by the power button⁆
- **An over-long function may move to a file of its own.** `@jlg/oxlint`'s `max-statements` (10, `ignoreTopLevelFunctions`) exempts a file's only top-level function, as ESLint does; a function that reads whole past 10 statements goes 1:1 into its own module rather than into helpers that split one thought. Nested functions still count. ⁅since 2026-12-12 · oxlint 1.97 bump: "remember you can go beyond with this 1:1 (fn:file) exception when needed"⁆
