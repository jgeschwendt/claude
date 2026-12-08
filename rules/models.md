# Models

Delegated work (Agent, Workflow stage, `claude -p`) sets `model` by what the work leaves to judgement; an unset `model` inherits the session's.

- **Code, tests, docs and prose → `fable`.** Never `sonnet` or lower for code. ⁅since 2026-12-03 · "don't use sonnet for codeing"; docs the same day, models form⁆
- **No judgement left → `sonnet`.** Only work any run would finish the same way, at any scale: a rename, a reference sweep, a mass edit specified to the line. A mass edit that decides anything per site is code. ⁅since 2026-12-03 · "sonnet should be given tasks where there is no judgement left - it would always produce the same output - a rename is a good example"⁆
- **Read-only search → `sonnet`,** unless a miss matters: a sweep behind a "complete", "nothing unread" or coverage claim inherits. ⁅since 2026-12-03 · "as long as it won't miss"⁆
- **Research, review, verification, judging → `opus`, pinned,** never inherited: a fan-out inheriting a `fable` session spends the week's `fable` (4 quick gigaresearch runs, 294 agents, half of 2026-12-07 → 08). Sessions default to `opus` (`user/settings.json`), naming `fable` per agent for code. ⁅since 2026-12-08 · fable-burn form: pin by role, opus session default; was inherit since 2026-12-03⁆
- **Near the weekly cap, `fable` work drops to `opus`;** nothing else moves, and the 5-hour window never triggers it. ⁅since 2026-12-03 · "only switch from fabel to opus when the window is near the cap (5h) window doesn't apply to us"⁆
