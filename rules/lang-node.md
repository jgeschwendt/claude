---
paths:
  - '**/*.{cjs,cts,js,mjs,mts,ts}'
---

# Bun

For code Bun runs (`#!/usr/bin/env bun`, skill scripts).

- **Never import `node:*`.** Use the `Bun` global (`Bun.file`, `Bun.write`, `Bun.spawn`, `Bun.spawnSync`, `Bun.stdin.json()`, `Bun.env`); a builtin with no `Bun` equivalent comes through `process.getBuiltinModule("<name>")` at the call site.
- **The subcommand comes first: `bun test --cwd <dir>`, never `bun --cwd <dir> test`.** A flag before `test` runs the package.json `test` script instead, and where that script is the gate, the gate forks itself until memory runs out. ⁅since 2026-11-23 · two freezes ended by the power button⁆
