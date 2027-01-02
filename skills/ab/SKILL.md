---
name: ab
description: Decide between two ways by measurement, today against one change, under a pass rule set before any data — code, a query, a prompt, a model, a skill or tool, a Claude Code hook, rule, setting, plugin or MCP server. Use on "/ab", "A/B this", "is this worth it", "is B better or faster than A", "does this hook/rule help", "measure this change", or before acting on a claim that something is faster, cheaper or better.
argument-hint: '<the change>'
---

# /ab

$ARGUMENTS

Measure what the change is for, over the whole task, never the part it touches: a saving on one step can be spent on the next.

1. **The claim**: what gets better, by how much to be worth keeping, and what must not get worse.
2. **Two arms**: A is today, B is A plus the change and nothing else. Two changes are two tests.
3. **The pass rule, written down before the first run** and never edited after: the measure, the bound, the number of runs, and what counts as no answer.
4. **Cases that favour B**, real ones where there are any, so a miss is a real miss; and a few where B should change nothing, to catch the harm. Each has its right answer set from the source first, never from a run.
5. **Proof that B is on**: a sign that shows under B and never under A. Without it, "no difference" can mean it never ran.
6. **Run both the same way**: same machine, inputs and limits, the arms interleaved so a busy hour falls on both, each case more than once. One run of each first: a limit that cuts runs short, or a run that can write where it should not, spoils the batch.
7. **Judge by a check, not by eye**: a command, a count, an exact answer. Where only a reader can judge, they see both without being told which is which, and did not make either.
8. **Read the noise before the means**: a gap smaller than the gap between two runs of one arm is no result.

Report the numbers of both arms, the verdict by the rule, and the two or three observations that explain it. A definitive pass, every case moving the same way past the noise, lands without asking; a marginal one goes to him with its numbers. ⁅since 2026-12-15 · "i will always accept a definitive improvement"⁆

## What runs it

- **Claude under two configs** (a hook, rule, setting, model, effort, plugin or MCP server), scored by tokens or by success: the runner, by `references/claude.md`.
- **A command's time**: `mise x hyperfine -- hyperfine '<A>' '<B>'`, or the language's own benchmark tool.
- **Anything else**: a short script in a scratch directory that holds to the eight steps and can be resumed.

**A batch that starts many `claude` processes stays under half of what `storm-breaker` allows an hour**, its own count printed by `storm-breaker`: past the limit every new `claude` on the machine is killed, other sessions' too, until it is reset. Count every batch of the hour together, retries too. Put several cases in one call, or plan the batch from the start as a workflow's agents, which are no processes; never move it there after a trip.

A choice no set of cases can measure, a design or a library, is /gigadecide's.
