# Lessons

- A config value restating its tool's default → accept only after reading the pinned tool's source, never from recall: cargo-deny's `unmaintained`/`unsound` default is "workspace", not "all".
- A `deny` level in a tool's own config that the gate's CLI `-D warnings` also implies → reject: the config file is the home, so a hand run fails as the gate does; keep the CLI flag as the catch-all.
- A file its updater rewrites byte for byte from upstream (a vendored stub, a fetched mirror) → reject any edit to its text: the next update reverts it; fix it upstream, and ending the mirror is the owner's call.
- A form the repo's lint forbids (an expression-bodied void callback, `await` inside a loop, `toSorted()` without a comparator, a boolean function without its `is`/`did` prefix) → reject: read the repo's lint config before proposing an idiom.
- A vocabulary spelled in two places (a union, a list, an enum, a message format, a key) → accept: one owner, the rest derive or import it.
- A bound, path or marker written out again beside the constant or helper that holds it, tests included → accept: derive it, so one change moves both.
- A doc's table row or figure that contradicts the rule stated beside it → accept: fix the row, then look for its siblings in the same pass.
- A one-caller function extracted where the repo denies `single_call_fn`, its price a lint expectation → reject: the same behavior and more lines.
- An idiom every sibling crate or package shares (explicit target paths, `.lock()` before a write), dropped in one → reject: change them all together or none.
- An export no file imports → accept: drop it from the export list, keep the declaration where it is used.
- An unreachable `None` removed with let-else or if-let under a 100 % regions gate → reject: the implicit else is an uncovered region; `for x in it.take(1)` keeps it covered.
- A staging name beside the target (`x.new`, then rename over `x`) called redundant → reject: it is write-beside-then-rename, keeping the old copy until the new one sits on the target's volume, and its leading `rm` keeps a rerun from nesting.
- Signal numbers or other platform constants written out in tests → accept the platform crate's names (signal-hook's consts).
- The same change proposed by several walks → judge one, reject the rest as duplicates.
