---
name: collapse
description: Restructure code, its tests or a UI so whole paths fall away, folding a thing done in several places into one, then cut what is left to the fewest statements, branches, controls and steps, every feature kept and coverage held at 100 %. Use on "/collapse", "collapse this", "golf it", "no fluff", "these do the same thing", or a UI with a control another already does; the argument is the target (path, module, package, page or flow).
argument-hint: '<target>'
---

# /collapse

$ARGUMENTS

The code-golf rule as a pass: "very efficient and to the point, no fluff, and collapsed as far as we can take it", held by "do not collapse to the point of hasty abstractions, use language for language". It is mostly structural change: a reorganization that makes code paths obsolete deletes more than any line-level fold.

## 1. Baseline

- **Gate green**: `mise run -C <repo> check`. A red baseline is reported, not collapsed over.
- **Count after formatting**: statements, functions, branches, lines; for UI, controls, states and the steps a task takes.
- **Coverage**: 100 % end to end; anything less is the first thing to fix.
- **An oracle**: the observable surface (stdout, stderr, exit codes, file bytes and modes, error text, rendered layout) captured from the old build, or the old functions ported into a throwaway worktree and fed generated inputs; flip one mutant to prove it bites.

## 2. Collapse paths

- **Reorganize until paths fall away**: move state to its one owner, so the paths that synced it go; make the default the only behaviour, so the option and its branch go; put each job where its data lives, so the hand-offs go.
- **The same thing done in several places folds into one.** Do not hunt for an abstraction; the shared one shows itself where the code already repeats a job, and the copies are deleted in the same change.
- **A hasty abstraction is one nothing repeats yet**: a helper with one caller, a generic over one type, a macro to dodge repetition the language handles plainly. Never.
- **UI**: a control another already does goes; a confirm the action can undo goes; a step the system can infer goes. Per-option submits collapse away the Send button.

When the collapse moves, merges or deletes components, or spans more than one module, call the Workflow tool with `name: 'gigaredesign'` and `args: {scope: '<target>', goal: 'collapse: restructure so code paths become obsolete and a job done in several places is done in one, per ~/.claude/skills/collapse/SKILL.md § 2'}`, show him the design it commits to, and build its plan with `/execute-plan`. A collapse inside one module is done here.

## 3. Cut what is left

- **One form per thing.** Where the language or a canon lint allows a shorter form, it becomes the only form ("i always want to use the shorthand, i want to collapse options").
- **Fold** duplicated branches, dead paths, needless temporaries, wrappers that only forward, options nobody passes, config that restates a default.
- **Tests**: merge cases that run the same path, keep every assertion; list each old assertion and where it now lives.
- **Language for language**: no idiom of another language forced in; a named function that carries meaning stays even when inlining is shorter.
- **Every feature kept.** A cut that drops behaviour is his decision, raised, never taken.

## 4. Prove

- The oracle diff is empty on every touched path. Dropping a truthiness guard probes every falsy value (`0`, `''`, `null`, `undefined`, `NaN`, `false`); a layout move is compared rendered.
- Re-count after formatting; revert any fold the formatter re-wraps longer.
- Coverage is still 100 %, the gate is green. Nothing lowering either lands.

## 5. Report

The paths made obsolete and what replaced them, then counts before → after (statements, functions, branches, lines; controls and steps for UI), coverage, gate; the cuts reverted and why, and any feature-dropping cut left for his word, through `/show` when more than one.
