---
paths:
  - '**/*.{cjs,cts,js,jsx,mjs,mts,ts,tsx}'
---

# Bun

For code Bun runs:

- **The `Bun` global, never a `node:*` import.** What it lacks comes through `process.getBuiltinModule('node:<name>')`.
- **`bun test --cwd <dir>`, never `bun --cwd <dir> test`**: that runs the package's `test` script, and where the script is the gate, the gate starts itself until memory runs out.
- **A function over `max-statements` that reads as one thought moves, alone, to its own file**, where the lint exempts it, rather than into helpers that split it.
