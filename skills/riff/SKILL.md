---
name: riff
description: Stretch a thing of any size—a name, a sentence, a paragraph, a file, files that load together, code—to its breaking point, past the model's first answers, then fold back to the edge: for a name, the one whose picture says it all; for text, the fewest tokens that still say everything; for code, the very best of many solutions laid out as a landscape. Use on "/riff", "riff on this", "find the floor", "how short can this get", "what's the best way to write this", "riff me some names"; the argument is the target ("/riff operation").
argument-hint: '<target>'
---

# /riff

$ARGUMENTS

Exploit the model's intelligence: its first answers are everyone's, its best lie past them. Stretch the target to the breaking point to find that edge, then fold back down to what holds. Short is what is left after the fold, never the aim. Nothing is applied; his word lands it. ⁅since 2026-12-30 · "seems to have drifted from its original design of stretching a model's intelligence"⁆

## 1. Hold the meaning

- **Clauses**: what it must still say or do, numbered, each pointing at the target—for text, words already in it; for code, its tests, or cases written first. A version missing one is broken, not short.
- **Bindings**: what may not change: literals, his handles and coined terms, emphasis he chose, public names. Settle the handles with him first; a label looks empty and often carries the rule's scope.

## 2. Stretch and fold

The target's own size is the scale: the riff stays at it. One writer plays version after version, each from the best intact one, cut past the floor on purpose until the meaning breaks, then folded back to the last version that held.

- **A name**: the clauses are what the thing does that its neighbours do not. Spend the words for its category first (`scheduler`, `ticker`): no one of them can win. Then go field by field through whatever already does the same work (a body, a trade, a rite, a tale, a machine), each name tried against every clause, on past real words into coined ones until they stop meaning anything. The edge is the one whose picture does all the clauses; length only breaks a tie.
- **A sentence, a paragraph, a file**: the moves are small and literal: drop a word, merge two clauses, reorder so one word does two jobs, let structure say what a word said. No analogy, relabelling or change of register.
- **Files that load together**: each to its own floor, then one pass as one text, a rule stated twice keeping one home ⁅since 2026-12-13 · "we need to look at them all together to cut too, not just per file"⁆.

Every line goes through a validator into an append-only log, `{"n", "chars", "words", "parent", "move", "broken"?, "text"}`; a break is logged with the clause it lost, since breaks mark the edge. No count caps a run: the writer decides how far the model can still go, stops when pushing no longer finds anything, and says why it stopped.

## 3. Code: a landscape

For code the versions are solutions, and they differ. A comparison is fair only when every approach is at its best, so code is the one place /riff fans out; text keeps a single writer.

- **Frame**: this session writes the tests, a harness that measures every solution on the same case (statements, branches, dependencies, runtime, cost to undo), and the axes: data shape, algorithm, where state lives, library or none. The cells are the strong combinations of those axes, the way his own repos already do it first.
- **Write**: each cell gets its own writer on the code tier, told only its approach, the tests and the harness, to take that approach as far as it goes.
- **Fold**: this session runs the harness and drops every solution another beats on every axis. What remains is the frontier; pick the very best from it and name what it gives up.

## 4. Read cold

The floor, or the pick, gets one cold reader on the tier below: `claude -p --safe-mode`, from a scratch directory, no tools, given a few scenarios written from the clauses. A guess or a misread is a blur: fold back until it reads clear. For names, every survivor goes to one reader in two calls, first the names alone (what does each do?), then the clauses (which fits, what misleads?): asked at once, the answer leaks into the guess. Where it ranks another above your pick and its reason names a clause, it wins.

## 5. Show

Give him the floor in full with before → after counts, the ladder of cuts, and each break with the clause it lost. For code, the landscape: every solution's measurements, the frontier marked, the frontier solutions' code, and the pick. Splice nothing until he picks.
