---
name: gigawalk
description: Drive a folder of code to its best form and place by argument — every part, file and folder of it attacked by one agent and defended by another, in its own clone, round after round, only what wins made and every check kept green — and hand back one patch with the why of each change. Use on "/gigawalk", "walk this to its best form", or code that matters enough to have each part of it argued over; the arguments are the repository and a folder in it.
argument-hint: '<repo> <folder> [--rounds <n>] [--end] [--max <dollars>]'
---

# /gigawalk

$ARGUMENTS

```sh
bun "${CLAUDE_SKILL_DIR}/gigawalk.ts" <repo> <folder>   # the same command resumes a killed run
  --dry              # print the parts, what is open and a round's estimate; no model
  --setup <cmd>      # makes the fresh clone ready, before the checks; repeatable, in turn
  --check <cmd>      # must be green before and after every change; repeatable, at once; default `mise run check`
  --format <cmd>     # on each batch and on the maker's work, before the checks
  --rounds <n>       # default 2
  --end              # until nothing is open, 12 rounds at most; once nothing is, as --fresh
  --fresh            # then two challengers who saw none of it, ruled on, never applied
  --max <dollars>    # hard stop, default 20
```

**Not this:** a document or prompt, or one pass over a module → /gigarefine. Is it right, is it safe to ship → /gigareview. Walks by local models, or proposals only → /line-walk. This one is for form and place, in code whose checks can catch a break.

**The checks run code the maker wrote, unsandboxed, with your environment.** The maker itself may only read, edit inside the folder and run the checks; a test or script it edited runs as you, with your files, network and credentials. Give no check that deploys, publishes or needs a secret.

## Procedure

1. **Dry run**, and read the cut: a folder of generated or vendored code is the wrong target. Tell the owner the folder, the rounds and the estimate times the rounds before anything is spent. The estimate is a high guess, never a cap, which `--max` is: ⁅measured 2026-12-27 · as now computed, against what a round cost: 150 parts of Rust $23.91, cost $21.97; 35 parts $3.98, cost $2.82; 9 parts $1.51, cost $0.66⁆. So a small folder costs down to half of it; a second try of the maker may add up to $3.
2. **Choose the checks**: the narrowest that still catch a break in the folder, its tests, types and lint, each quick, since they run after every batch and again as a red one is halved. The clone starts bare: `--setup` installs what they need, and what it leaves untracked is ignored from then on. Neither it nor `--format` may change a tracked file of the start. When a command ends, or is killed past 15 minutes (`exit 137`), so is all it started that is still in its process group: a check starts its own server, and stops itself what it put in a group of its own (a daemon, `setsid`). Commit or finish what is uncommitted in the folder first; the walk refuses it.
3. **Run it in the background** at two rounds. To stop it, send SIGTERM, SIGINT or SIGHUP: its agents, checks and setup end with it, but not what has a process group of its own, as every command `claude` runs has, so checks the maker had running go on to their end. `kill -9` stops the walk alone, and its agents spend on. Either way what is left writes only in that run's clone, which the next run replaces, taking nothing from it but the commits it had kept. `--end` only for the code that matters most: ⁅measured 2026-12-26 · /gigawalk's trial on skills/ab, ~1,100 lines: seven rounds brought 72, 25, 16, 25, 16, 8, 11 changes and made 45, 19, 15, 17, 14, 1, 6; the first two made 64 of the 117 for $10.61, all seven cost about $36; at the end all runtime code was closed, 8 of 81 parts were not, and two fresh challengers won nothing⁆.
4. **Review the patch yourself.** The last line of stdout names the directory of `result.patch` and `report.md`. Read every hunk against its why in the report, and drop what you would not defend: behaviour, output and documented promises must be as they were. What the report lists as unruled is a proposal no one answered, with its edits, for you to judge. A `red-<n>.diff` beside them is a maker's work that was refused, for a red check only after a second try could not mend it, its reason on top, for reading only.
5. **Land it** by the repository's own way: `git apply` on a branch, its full gate, its own commit form. The walk never touches the checkout.
6. **Report the faults.** They are bugs seen in passing, unverified and unfixed: hand them to /gigareview, or /gigahunt when there are many.

Exit 1 with "no agent answered" is a limit or a login, not the code: fix that and run the same command. A run out of money ends as any other does, exit 0, and says so; the same command starts another on top of it, its patch, changes, faults and fresh challengers those of both. Once the repository's HEAD has moved, the same command begins anew and says where the old patch and report are kept; looks and held rulings carry over, and what was made does if it has landed.
