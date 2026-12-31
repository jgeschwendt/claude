---
paths:
  - '**/*.{ex,exs,js,jsx,rs,sh,swift,ts,tsx}'
  - '**/hk.pkl'
  - '**/mise.toml'
---

# Testing

A test earns its place by failing when a behaviour someone relies on breaks. Coverage measures reach; only a failing mutant proves a guard.

## Shape

- **End to end first: the built, instrumented product through its real interface**, a browser for a UI (hyperdrive), the binary for a CLI or daemon, the public API for a library. Coverage is collected there. ⁅since 2026-12-09 · testing-manifesto form: "test the built instrumented product"⁆
- **Browser flows run on hyperdrive** in every jgeschwendt repo; jlg.io's own harness migrates to it, and imcs moves from Playwright once hyperdrive is stable. ⁅since 2026-12-09 · testing-manifesto form: "to start, imcs will pick this up when we are stable"⁆
- **A unit test only for what a flow carries badly**: dense detail (a regex, a parser, a table of pure cases), a regression pin, a case no flow reaches cheaply. Never to cover a line.
- **A unit test lives in its source file by default**, stripped from every build: Rust `#[cfg(test)]`, Elixir doctests, bun `if (process.env.NODE_ENV === "test") { … }` (`bun test` sets it, `bun build --production` folds it away; `check` names the source files). A library whose contract is its public API (verax) instead tests that API from outside, plus a regression set. ⁅since 2026-12-09 · testing-manifesto: "in-source makes sense as the default, but idk that i want it to be the only way"⁆
- **Real state is never touched**: temp roots, a fake HOME, port 0, stubs on `PATH`, every path owned per checkout. Fakes stand in only for what we do not own (gh, launchctl, a remote API); our own components run real. A real credential never enters a fake home: a run that needs auth borrows none and fails loudly (its refusal is the test), and nothing run there logs out, revokes or refreshes, since `gh auth logout` revokes the token on GitHub for every copy ⁅since 2026-12-20 · pass-6 clean room piped the owner's gh token into a fake HOME and logged out, revoking it⁆. A scratch `CARGO_HOME` or `RUSTUP_HOME` never rides a `mise` call without a scratch `HOME` and `MISE_DATA_DIR`: mise keeps one install link per rust version and re-points it at that `CARGO_HOME`, for every session on the machine ⁅since 2026-12-24 · a reviewer's scratch folder, deleted, took the compiler from another session's gate mid-run⁆. A probe script names its directory in every command (`git -C <full path>`) or opens with `cd <dir> || exit 1`: a session starts inside the owner's home repo, so a failed `cd` writes and commits there ⁅since 2026-12-24 · twice in one day, by two agents: four commits undone, 16 stray files removed⁆.
- **A parser, codec or anything taking outside input gets a property or fuzz test** over its input space, beside its examples. ⁅since 2026-12-09 · testing-manifesto form⁆
- **A fix lands behind the test that failed without it**, named after the cause.

## Coverage

- **100 %, gated in `check`, on every metric the toolchain gates stably** (llvm-cov lines, functions and regions; bun lines and functions; Istanbul all four), so `/collapse` cuts against the most we can measure ⁅since 2026-12-09 · testing-manifesto form: "as much as we can measure so we can make educated refinements to collapse code"⁆. A repo below 100 % gates at its measured number, raised with every landing that climbs and never lowered; the gap is owed work. An exemption is one line beside the code with its reason (hardware I/O); never folding a live branch to count it covered.
- **Coverage is reach, not proof.** Deleting a test needs a mutation probe of each behaviour it asserted; an "equivalent mutant, delete the code" verdict needs an old-vs-new differential fuzz; a behaviour-preserving refactor needs an old-vs-new oracle shown to bite with one flipped mutant. Mutation runs at these events and on a schedule on `main` (**Gate**), never as a step of the gate: it is the instrument that lets `/collapse` cut hard. ⁅since 2026-12-09 · testing-manifesto form: "aim for strong collapse"⁆

## Time

- **Wait on events, assert counts and order, never elapsed time.** A deadline bounds a failure; it never measures success, and widening one is never the fix.
- **One exception, the `claude` repo's gate; widen nowhere else.** The hard limit there is 30 s, and 5 s still binds on a quiet machine: a test past it passes only because the machine was busy (1-minute load above the core count), and is named and recorded. This repo first. ⁅since 2026-12-24 · busy-mac form: "higher limit under pressure"⁆
- **No flakes.** A flake is a bug, root-caused in the task that notices it, on its own branch if the change did not cause it; a PR red on one waits for that fix, never merged or requeued past it. ⁅since 2026-12-26 · sandman-review form: "no flakes should merge, they must be fixed before merging - a flake is a bug"⁆
- **Deliberate load, a soak or a repeated suite, runs bare with its jobs capped**, and no timing is measured there. ⁅since 2026-12-30 · run-loaded dropped: "can't our machine handle this?"⁆

## Gate

- **`mise run check` runs every test, instrumented, in under 60 s quiet.** Steps run at once where independent. A repo over 60 s states its measured budget beside `check` in `mise.toml`; only a run past the budget bounces, and the budget is debt worked back to 60 s, slowest step first, never by a skipped step or a longer timeout. ⁅since 2026-12-09 · testing-manifesto form: "we can lift bifrost and hyperdrive, but we need to work them back to 60s or faster"⁆
- **60 s is all the testing a change waits for on its way into `main`.** What runs longer (every mutant, a repeated suite, a soak, a race hunt) runs on `main` on a schedule or after so many changes, never before a landing nor in an agent's brief, a reviewer's included, and what it finds is an error fixed next, before new work. A change proves itself by its own tests, each seen to fail without it, and the gate. ⁅since 2026-12-31 · "60s is the limit to get changes into main, long tests run on main on a schedule"; a day of 100-suite rounds before each landing⁆
- **The gate runs from a pre-push hook, never from memory**: an `hk.pkl` step, hk pinned in `mise.toml` and installed per clone with `hk install --mise`. Its command opens with `unset $(git rev-parse --local-env-vars)`, or git's exported `GIT_DIR` aims a test's fixtures at the host repo.
- **Live UI iteration with the owner runs no tests per change**; they catch up when he calls the UI done, before commit.
