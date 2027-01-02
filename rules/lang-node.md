---
paths:
  - '**/*.{cjs,cts,js,jsx,mjs,mts,ts,tsx}'
---

# Bun

For code Bun runs:

- **Bun 1.5 and Node 26 are the least any machine of ours runs**: use what they have, with no fallback.
- **Native ESM**: a relative import names its file, `./slow.ts`, never `./slow`; JSON takes `with { type: 'json' }`; `module` is `nodenext`, never `bundler`, and `lib` is `esnext`, never a year.
- **`Temporal`, never `Date`.** A page's entry calls `install` of `temporal-polyfill/shim` first, for the browsers without it.
- **The `Bun` global, never a `node:*` import.** What it lacks comes through `process.getBuiltinModule('node:<name>')`.
- **`bun test --cwd <dir>`, never `bun --cwd <dir> test`**: that runs the package's `test` script, and where the script is the gate, the gate starts itself until memory runs out.
- **A function over `max-statements` that reads as one thought moves, alone, to its own file**, where the lint exempts it, rather than into helpers that split it.
