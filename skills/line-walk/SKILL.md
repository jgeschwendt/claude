---
name: line-walk
description: Walk code micro to macro — each expression and line, then the block, function, type, file and directory, then walks across them (call stack, data flow, state, coupling, twins and more) — asking at every rung whether it is as good as it can be, alone and together with its siblings, and whether it lives in the right place. One session or a fleet; local oMLX walkers can walk without end, proposing only, while the session judges and lands. Use on "/line-walk", "walk the line", "walk this", "micro macro walk", or a request to let local models search a codebase for its best structure; the argument is the target (path, module or repo).
argument-hint: '<target> [--walker opus|pi] [--forever] [--breadth <level>] [--depth <level>] [--jobs <n>] [--passes <n>] [--timeout <s>]'
---

# /line-walk

$ARGUMENTS

Walk the line: every rung asks the same two questions of its unit — is it as good as it can be, and is it as good as it can be together with what sits beside it — then one more of its parent: does it belong here?

## The ladder

Containment, each rung asking of its children together and of its own home:

| rung       | as good as it can be                                    | together, and home                                      |
| ---------- | ------------------------------------------------------- | ------------------------------------------------------- |
| expression | the fewest tokens, a magic literal named                | —                                                       |
| line       | one statement saying one thing plainly                  | —                                                       |
| block      | guard clauses, no control flag, conditions consolidated | does it want to be a function                           |
| function   | its blocks as one thought; parameters it needs          | does it belong in this file, beside its data            |
| type       | each method and field                                   | one job or two; the behaviour beside its data           |
| file       | each function and type                                  | do they belong together; does the file belong here      |
| directory  | each file                                               | do they belong together; does the directory belong here |

Walks, cutting across containment, each over the whole target:

| walk      | asks                                                                                        |
| --------- | ------------------------------------------------------------------------------------------- |
| cochange  | do files git changes together sit together, and files changed apart sit apart               |
| comments  | does a comment restate the code; could the code say it instead                              |
| config    | does a value restate the tool's default, or the same setting live in two layers             |
| control   | can a chain of branches become a table, an enum match, or data                              |
| coupling  | does a unit reach into another's data, chain through it, or import what it could not need   |
| derived   | is anything checked in that derives from another source: output, mirrored schemas, copies   |
| effects   | do I/O, mutation, the clock and randomness sit at the edge, queries apart from modifiers    |
| errors    | do catch, wrap and rethrow layers or repeated validation add nothing                        |
| flow      | does a value take a longer path than it needs: temporaries, reshapes, parameters re-derived |
| lifecycle | does each spawn, open or retry have one owner, a bound and an end                           |
| names     | does each name say what the thing is, no more                                               |
| primitive | could the language, its standard library, the platform or config do this instead            |
| reach     | does anything exist that nothing reaches: dead code, unused exports, output nobody reads    |
| stack     | from entry to effect, can a hop that only forwards, a single-caller layer or a detour go    |
| state     | does each piece of state have one owner; is derived state stored                            |
| tests     | do tests repeat each other, test the framework, or build fixtures they could derive         |
| tooling   | do build steps, hooks, scripts and workflows repeat or outlive their reason                 |
| twins     | is the same job done in several places                                                      |
| types     | can the type forbid the bad state: an enum for flags, a parsed shape for a primitive        |
| ui        | do two controls do one job; can a step be inferred or a confirm be an undo                  |

A rung's findings are about its own unit or how its children fit; a rung never re-asks what a lower rung settled. A walk or macro finding (move, merge, delete a hop) outranks the micro ones beneath it: it can make them moot, so the units it touches are walked again after it lands. The ladder is open: see Grow. ⁅measured 2026-12-19 · every entry of Fowler's refactoring catalog and the code-smell taxonomy maps to a rung or walk⁆

## Roles

- **Walkers propose, never edit.** Each walks one unit and returns findings in the contract below, or `keep`.
- **This session judges and lands.** It reads every proposal, accepts or rejects it with a reason, applies the accepted ones behind the repo's gate (`mise run -C <repo> check`), and asks the owner before any change that drops behaviour. A structural move across modules goes to `/collapse`'s escalation (`/gigaredesign` with the finding as its goal), never landed here.
- **On demand, opus walks; overnight, oMLX walks wherever needs it most.** ⁅since 2026-12-19 · timings form: "opus for on demand, we'll run omlx over night where ever needs it most"⁆ ⁅measured 2026-12-19 · one walk: opus 31–52 s, oMLX 119–248 s, ~97 % of oMLX's output its thinking⁆ Overnight targets the code moving into gigantic-code, the most-changed and least-recently-walked units first, skipping a unit with unjudged proposals, and never runs while the owner is at the machine. No overnight run is scheduled until the owner signs off on this skill and the repo. ⁅since 2026-12-19 · "no nightly runs until i sign off on this skill and the repo"⁆ ⁅since 2026-12-19 · timings form: "not everything needs to be walked, mostly the code moving into gigiantic-code"; "this shouldn't run while i'm on the machine working with you"⁆
- **Local walkers run on oMLX, driven by pi, only**: `pi -p --no-session --no-mcp --no-approve --tools read,grep,find,ls`, read-only by its allowlist, on the run's own oMLX child; cortex is rift's, never called here. LM Studio and ollama models are for probes, never walkers. ⁅since 2026-12-19 · "only use omlx the others are for probes"⁆ ⁅since 2026-12-20 · recruiter form: "i don't want to lean on cortex anymore … cortex is for rift, we should use pi to start"⁆ Their pins live in `local/` (oMLX by its wheel's URL and `uv.lock`, pi by `package-lock.json`, node and uv by `mise.toml`, the models by `roster.json`, the first the incumbent); `bun ~/.claude/skills/line-walk/install.ts` installs them under `$XDG_STATE_HOME/line-walk` (default `~/.local/state/line-walk`), and is rerun after any pin moves: a pi run refuses an install that is not of these pins.
- **A fleet** is `walk.ts` processes or opus agents (`rules/models.md`: review is opus) sharing one ledger: each claims a unit before walking it, so no unit is walked twice at once.

## Run

1. **Baseline**: the gate is green; a red baseline is reported, not walked over.
2. **Walk**: `bun ~/.claude/skills/line-walk/walk.ts <repo> [<path>…] [--walker opus|pi] [--jobs <n>] [--breadth <level>] [--forever [--depth <level>]]` in the background, opus by default at 8 jobs, pi at 2; a pi run starts its own oMLX, warms the incumbent, and stops it when the run ends or the driver dies. A 507 from it is oMLX's memory guard refusing the load (another model, rift's perhaps, holds the memory): the run exits 1 and nothing retries; walk with `--walker opus`, or again once the memory is free. It walks files (expression through file rungs in one pass), then directories deepest first, then each walk over the target, writing each unit's findings to `<repo>/.git/line-walk/units/`. A unit whose content digest matches its last walk is skipped, and one that left the tree has its record dropped unless a finding of it was judged; a changed file dirties its directories and every walk, so a full pass that walks nothing is the fixed point; a unit whose walk failed is retried once per run, then waits for its content to change or the next run. `--forever` keeps searching past the fixed point: it deepens, walking each unit again under one rung or walk at a time, oldest first, then once more for the best structure from scratch, each (unit, focus) once per digest and briefed with the unit's earlier proposals; and it escalates, the first pass at a shallow thinking budget for breadth and the deepening at a deep one: pi takes `--breadth` and `--depth` as its `--thinking` level (off, minimal, low, medium, high, xhigh or max), none when unset, while the budget is measured; opus ignores them. It idles once every (unit, focus) is walked at its digest, and a file event reopens that unit's foci. ⁅since 2026-12-19 · timings form: deepen and escalate⁆ Without an install, walk with `--walker opus`.
3. **Judge**: `bun ~/.claude/skills/line-walk/walk.ts <repo> --report` lists open proposals, walks first, then `structure`, then rungs from the top down, numbered within each unit as walked. Accept or reject each; `--verdict <unit> <n> accept|reject "<reason>"` records it in the unit's file.
4. **Land** accepted findings one at a time, gate after each; the walker then re-walks the units it changed, each briefed with its judged history (every verdict of its earlier digests and their reasons, the newest 30) so a rejected finding is not proposed again.
5. **Learn**: see below.
6. **Report** what landed by rung, what was rejected and why, the counts before → after, and anything left for the owner's word — through `/show` when more than one.

## Contract

A walker answers one JSON object: `{"unit": "<path, or <walk>:<path>>", "findings": [{"rung", "line"?, "what", "why", "proposal"}]}`, an empty list meaning keep. `rung` names one of the unit's own: a file's containment rungs below `directory`, a directory's `directory`, a walk's own walk; a deepening's, only its focus, `structure` included; `line` is for file units only; `proposal` is the replacement text for a rung inside a file, the move for a directory or walk. Anything else is a malformed walk, logged and counted, never read as keep.

## Grow

The rungs and walks above are a start, not the set: there are more ways to reduce code to its primitive than any list names. When the judge lands a reduction no rung or walk would have found, it adds that rung or walk to the ladder; the driver reads the ladder from this file, so nothing else changes. ⁅since 2026-12-19 · "i only gave examples there are likely many more ways to reduce code to its primitive"⁆

`lessons.md` beside this file is the walkers' memory, read into every brief. After judging, this session adds a lesson for each pattern it accepted or rejected twice or more, one line each: the pattern, accept or reject, why. A lesson accepted three times graduates to a check (a lint rule, a test) in the repo it holds for, and leaves the file; a lesson that misleads a walker is cut. The file stays under 40 lessons: past that, merge or graduate before adding. Only the judging session writes it; walkers never do, since a panel editing its own rubric drifts (the deleted golf skill).

`bench/` is the frozen measure for walkers: `v1/` holds the units pinned by the tag `bench/line-walk-v1` (rendered briefs, their sha256s and the walker settings in `manifest.json`), the judging protocol (`judge.md`) and the judged samples; `ledger.jsonl` takes one row per trial, append-only, keyed by model@revision × bench × settings × machine. A candidate earns a place in `local/roster.json` only by accepted issues the incumbent's rows miss, per machine-hour, judged blind by three opus judges. The `model-recruit` routine surveys Hugging Face weekly (`bench/survey.ts`, no tokens) and puts at most three candidates to the owner on a form; it downloads nothing without his approval.
