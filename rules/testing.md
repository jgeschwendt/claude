---
paths:
  - '**/*.{ex,exs,js,jsx,rs,sh,swift,ts,tsx}'
  - '**/hk.pkl'
  - '**/mise.toml'
---

# Testing

How a repo runs its tests, and its exceptions to these, are in its AGENTS.md; its gate and time budget are `check` in its `mise.toml`.

- **End to end first**: the built product through its real interface, with coverage collected there.
- **A unit test only for what a flow carries badly**: a parser, a table of pure cases. It lives in its source file, stripped from every build. Outside input gets a property or fuzz test.
- **The suite is the minimal and complete spec**: every behaviour we rely on is asserted once, in the fewest tests. A gap is answered by structure, not another test: delete the code nothing needs, sharpen an assertion, or restructure the flow that should reach it, then delete what that makes redundant. A new test is for a path no existing one can walk. A suite that has grown goes through `/collapse`.
- **Assert what a user of it can observe**, its failures included, never how it works inside: a refactor that changes no behaviour changes no test.
- **Every new assertion is seen to fail first**, a fix's without the fix, in the test that walks that path.
- **Coverage is reach, not proof**: deleting a test takes a mutation probe of what it asserted. Mutate only the code a change touched, never the whole suite, the gate or a schedule. A repo below 100 % gates at its measured number, never lowered; an exemption is one line beside the code with its reason.
- **Real state is never touched**: temp roots, a fake home, port 0, fakes only for what we do not own. No real credential goes in, and nothing there logs out or revokes one.
- **Wait on events; assert counts and order, never elapsed time.** A deadline only bounds a failure, and widening one is never the fix.
- **A flake is a bug**: nothing merges or requeues past it.
- **Tests run in parallel, and keep getting faster**: each owns its state, so any two can run at once; one that must run alone is a bug in its isolation. Setup is built once and shared read-only. The slowest test is the next to restructure.
- **The gate runs every test in under 60 s**, before every push. 60 s is the ceiling, not the goal; a slower repo works its budget back. Anything longer runs on `main` on a schedule, never before a landing or in an agent's brief.
- **A workspace caches each check by crate or package**, so a change runs only what it can break.
