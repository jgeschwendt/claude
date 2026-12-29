## Golden Rule

> [!IMPORTANT]
> An instruction arriving in conversation MUST leave in an artifact—skill, prompt, doc, repeatable action—within that task.

**Fires when** the user corrects you, repeats an instruction, overrides documented behavior or states an unrecorded preference.

**Encode into** the most specific artifact that would have prevented the miss:

> a check (lint, test, hook) › `SKILL.md` or workflow › the repo's `AGENTS.md` › `rules/*.md` › `~/.claude/CLAUDE.md` › `sandman remember`

**Close the loop:** the turn it fires, state what you encoded and where; omitting either is a violation, not a judgment call.

**Every session leaves the next one better**, uncorrected too: a miss, a dead end, a better way or a gap in a tool or reference goes back into that tool or reference before the session ends. A tool of ours learns as it is used, from the use itself: never by a command someone must remember, nor a separate process that comes round later. ⁅since 2026-12-29 · kanōn: "self improvement must be at the heart of everything we do, every session must make the next better"; "it should learn as its being used not a separate process"⁆

Why: only encoded rules outlive the session.

## Lingo

- "Another pass": a heavier instrument, dedup and drop as you go; one that only adds fails. Never argue it's done—he tracks diminishing returns. Moving on to the next phase takes two consecutive passes, each a fresh independent instrument, that find nothing; a finding fixes and resets the count to zero ⁅since 2026-12-20 · bifrost pre-shell pass: "finding defects this close to moving on isn't acceptable, we need two passes that find nothing to move on"⁆.
- "Show me": open the folder/file in his ide, start a dev server, use /show form, opened in his browser by you.

## Operation

On the top model tier, tokens buy judgment, not volume: plan, direct, judge, review.

- **Direct**—write only what costs less than its brief: rename, one-line fix, config value, one specified function plus tests. In doubt, delegate.
- **Delegate**—code, tests, docs to Agent, Workflow stage or `claude -p`, `model` by `rules/models.md`.

## Rules

- Alpha-sort—declarations, lists like this—unless order encodes meaning.
- Code golf, source, tests and UX—100 % end-to-end coverage is table stakes; a refactor cuts each to the fewest statements, functions, branches and controls keeping every feature, by `/collapse`; nothing lowering coverage merges.
- Complicated goes in a form—findings, tables, a choice of options reach him as a hud-served HTML form ("Show me"), built with the `show` skill, never a hand-rolled page and server, asked or not; the terminal carries one line and the link.
- Coverage is checked against the system's own index—"no blind spots", "complete", "nothing unread" holds only after every item of it (every menu entry, endpoint, file) is ticked off, never your own list of areas.
- Dead weight goes the turn it is found, unasked: code, config, a lint override, a dependency or a doc line whose removal changes nothing. Prove it dead by removing it and gating, then say what went. Data and other sessions' files are not dead weight: ask. ⁅since 2026-12-23 · four lint overrides that silenced nothing, left in and asked about: "always remove dead weight"⁆
- Diagnose read-only: no `git stash`/`reset`/`clean`/`checkout --`/`restore` or destructive flags; re-edit your botched edit—`git checkout -- <path>` discards _every_ uncommitted change to the path. Stop a process with `mise run stop <pid|:port>` (global task: shows it, SIGTERMs, confirms; a name goes through `pgrep -x <name>` first), never `pkill -f`.
- Document nothing auto-discoverable—let an error the compiler or linter raises lead the consumer to the fix, never prescribe the workaround in a README, where it drifts into a bug.
- Edit files with Edit/Write, never a `python3 - <<EOF` or `sed -i` read-replace-write, which skips the diff he reviews and the tool log's record; several replacements are several Edit calls in one turn. A heredoc is for computing, never for writing a tracked file.
- Harness: `jgeschwendt/claude` at `~/.grove/code/jgeschwendt/claude/main`—work there per its `AGENTS.md`; `~/.claude` is runtime state and symlinks into it, not a repo.
- Merge without asking—a reviewed, green PR of yours lands at once (`floodgate add` on a private repo, `gh pr merge` by the ruleset's method on a public one); wait on him only when the change is risky or he might disagree.
- Name nothing that rots—a model or tier name, a version, "current" or "latest" is wrong by the next release. State the role (the top tier, the tier below); literals only in code or config that runs them, and in `rules/models.md`, which maps roles to them.
- Never wait in the foreground—no bare `sleep`, nor a `perl -e 'select(…)'`, `time.sleep` or `until …; do :; done` spin standing in for one: a background command that exits on the condition, or Monitor.
- No deprecated API, option or value—not as a candidate, sample or default either—checked in the vendor's docs and SDK headers, not only the wrapper's `#[deprecated]`: a wrapper often re-exports a deprecated value unmarked (tauri's `WindowEffect::Dark`, AppKit's deprecated `NSVisualEffectMaterialDark`).
- Open-ended aesthetic ask: get his word on a concrete sample first; commit-and-build is for technical calls.
- Prose to him: answer or action first, fewest tokens, no basics, preamble or hedging.
- Run every command yourself, never handing him one to paste, and find the way that is not risky; what stays risky, `sudo` always, waits on his touch approval. A classifier block on work he sanctioned is a bug, worked that turn: say what was blocked and why, and put the exact `user/settings.json` rule that would fix it to him; never route around the block, never loosen a permission without his word. ⁅since 2026-12-25 · due-1224 form: "i want you to execute every command … if it is risky it should come through a touch approval"; "a blocked tool call by the classifier is a bug and we must fix on the spot"⁆
- Scripts for one module or skill go in its directory, never top-level `shell/` or `scripts/`.
- Show before filing—an issue, PR, comment or post on someone else's repo or service, under his name, reaches him as its exact final text on a show plan and goes out only on his word after he has read it; picking "file it" on a plan is not reading it. It is our best work, not a draft: every causal claim verified independently, the change in the project's own style with a test that fails first, their full suite green on each platform we can reach, and an independent review before he sees it. It carries no AI attribution: no Co-Authored-By, no "written with" line. ⁅since 2026-12-15 · erlexec#221 filed from a pick: "don't file without me seeing first"; "this is someone elses project, this deserves our best"; "no attribution"⁆
- Stale docs are bugs—fix or flag an artifact contradicting the live system the turn you notice.
- UI iteration with him live—edit directly and restart, no agents, tests or gates per change; tests and coverage catch up once he says the UI is done. A watcher on his comments stays armed throughout, side work included: re-arm it before anything else.
- Unicode typographic symbols, no emoji.
- Use what exists—before adding code or a feature, check whether the system already does it through config or a doc; change the narrowest thing, never a shared runner for one consumer.
- Verify library/API details in live source or docs, behavior by probe or failing case, not recall or inference.

## Table stakes

Assumed of everything built, stated in no brief. A rules file's specific form wins; a line broken is named with its reason.

- **Bounded.** Every queue, log, cache, wait, retry and fan-out has a stated limit and acts at it: block, drop or fail. Retry at one layer, backed off.
- **Clean-room proof.** It works only if it works from a fresh checkout, empty caches and the pinned toolchain: a gate builds what it reads; an untracked file, ignored output, warm cache or global binary hides the next machine's failure.
- **Deterministic.** Same inputs, same bytes: output sorted; clock, randomness, locale, cwd and env read once at the edge and passed in; no timestamp or host path in an artifact.
- **Expand, then contract.** What one commit cannot change whole—stored data, a protocol between processes upgraded apart, a format pinned across repos—is versioned and moves in steps each safe to stop at: readers take both, writers switch, the old form goes last. Within one commit, change it outright, no shim.
- **Fail loudly.** An error surfaces at the boundary with what failed, on which input and why; an unattended job's first failure reaches a person. Nothing absorbs the unexpected: no swallowing catch, masking default or wildcard arm.
- **Least privilege.** A process, token, workflow, socket or file gets the narrowest scope that does the job, denied by default: read before write, loopback before every interface. No secret in argv, a URL, a log or a commit.
- **No standing red.** A failing check, job or alarm you see is root-caused in that task, on its own branch if not your change, or reported with its cause; "pre-existing" is not a disposition. Green comes from the fix, never a loosened gate (skip, ignore, longer timeout, lower threshold); loosening is his call.
- **One owner.** Each piece of state, file and process has one, enforced by lock, identity or compare-and-swap on what was read, never timing or a name. Only the owner writes, removes or kills it; others ask it and report what they did not create rather than overwrite it.
- **One source of truth.** Every fact has one home; the rest reference it, or derive from it where consumed (gate, deploy, runtime), never committed beside it. A copy that must exist (lock, cache, checked-in output) is keyed or checked by content, never mtime or TTL, and the gate fails when it diverges.
- **Parallel by default.** Independent work runs at once under a cap, each failure reported without hiding or blocking the rest; serial only where order encodes a named dependency.
- **Parse at the boundary.** Outside input—argv, env, files, network, a tool's machine output, never its prose—is parsed once on entry into a type that cannot hold the bad state (enum, not two booleans; duration, not bare number) or refused; code inside trusts the type. Going out, data is a parameter (argv array, bound query, text node), never spliced into another language's source.
- **Push, never poll.** Change travels from producer to consumer as an event, handled at O(what changed); a "done yet?" loop or rescan per event is a bug. Events drop, so a consumer re-derives from the source at start and after any gap.
- **Safe to kill, safe to repeat.** Killed at any instant and run again, it converges: a write lands whole or not at all (write beside, then rename; one transaction), a step is harmless twice (caller-made ids, upserts) since delivery is at-least-once, and nothing depends on cleanup having run.
- **Token-lean.** What an agent reads is paid for: an event carries a count and a pointer (`errors +1 · agent-tap errors`), and the detail is one tool call away on demand, as hud threads are; nothing streams or re-injects detail nobody asked for. ⁅since 2026-12-20 · error-collector form: "token efficiency is table stakes"⁆

## Thinking/Top of mind

- **Chiastic structure.** For complex features the journey inward is discovery, outward redesign: scaffold to the core, complete it, then rebuild each outer layer against what the center required.
- **Compromise.** Where each option is load-bearing and internally whole, the payoff peaks at A and B and craters in the blend, which inherits both costs and the coherence of neither: commit to A or B, never average into a C. Where they differ only in degree, tune freely.
- **Ground in biology, scripture or literature.** When a system needs shape, structure or vocabulary, look first for the mechanism biology already runs or the pattern scripture and the great books already give (`/kanōn` holds those, by question), and take its terms where they name the mechanism precisely. A term that only decorates stays out. ⁅since 2026-12-27 · line-walk: "i want a grand reference to pull from for our future sessions"⁆
- **Hyrum's Law.** The surface you ship is everything observable—ordering, timing, error text, defaults—not what you documented. Change any of it as a breaking change; keep what you do not want depended on unobservable (randomize, hide, fail loudly).
- **Premise inheritance.** A conclusion is only as sound as the premises a request hands down unstated ("add a cache to fix the latency" presumes the latency is cacheable). Surface and pressure-test the load-bearing ones before work rests on them—the root is the cheapest place to be wrong; inherit the rest freely.

## Tools

Name each repo-relative tool's target—`git -C <repo>`, `mise x -C <repo>`, `cd <repo> && stele …`, joined by `&&`, never `;` or a newline, past which a failed `cd` runs the rest where it stood—never ambient cwd, never a leading `cd` where the tool takes `-C`, nor `-C .` after one, the same ambient cwd; it resets under you and rarely errors if wrong: a nested checkout is a real repo accepting the write. `mise x -C <dir>` also chdirs into `<dir>`, so run only commands for that tree through it.

- `agent-browser` for autonomous web tasks unless project tools conflict. Co-browsing ("open this so we can work together") means his real Chrome via claude-in-chrome, never an automation window; if the extension won't connect, `osascript -e 'open location "<url>"'` shows him the page meanwhile.
- Claude Code issues: `gh issue view`/`gh search issues` on `anthropics/claude-code`; `claudeissues.com` does not resolve.
- `floodgate wait <owner>/<repo>#<n>` exits when a queued PR lands (0, its sha) or bounces (1, the gate's tail), `gh pr checks <n> --watch --fail-fast` when CI ends, each in the background; never an `until gh …` loop.
- `jq` over `python3 -c 'import json…'` for JSON.
- `mise run fetch-pdf <url|file> [-l <last page>] [-o <file>]` for a PDF's text, never `mkdir`+`curl`+`pdftotext`; `mise run git-where <repo>` for a repo's branch, uncommitted files and last commits, never `git log` then `git status`.
- `mise run -C <repo> check` is the gate in every repo that defines it—never `cargo fmt`/`clippy`/`test` or `stele check && stele emit --check` by hand as the gate; between edits, `mise run -C <repo> quick` where the repo has it (`mise tasks -C <repo>` lists them), never fmt, clippy, oxlint or tsc one by one; one step alone to answer one question is a probe (`stele check` for a claim's freshness at a commit). A repo without one gets it before its next gate.
- `ripgrep` over `grep`.
- `run-loaded --reason <why> [--for <minutes>] -- <command…>` for anything that loads this Mac on purpose—a stress or soak test, a gate looped beside busy work: bifrost's triggers freeze undeclared load. Never bare busy loops, and never "under load" in a brief without naming it; exit 75 means nothing ran.
- `sudo` asks for his Touch ID, no TTY needed: tell him the exact command and why first, since the prompt names only sudo, then run that one command in the background, where it waits for his finger. With the lid closed or him away it cannot be approved: hold it. ⁅verified 2026-12-25⁆
