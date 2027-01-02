---
name: agent-cli
description: How the output of a command-line tool of ours is shaped, for the agent that reads it. Load before designing, writing or reviewing a CLI - a new verb or flag, what it prints, its lists, its errors and exit codes, its --help or --json.
---

# Agent-facing CLIs

An agent reads it first: every token and every round trip costs. The principles are AXI's (`kunchenguid/axi`).

- **No arguments shows live state.** Usage is for `--help` and a bad call.
- **The answer leads**: the counts and states that settle the usual question, then the rows.
- **A list opens with its count and fields**, `nodes 5 · id · kind`; an empty one says `nodes 0`, never nothing.
- **The fewest fields that let the agent act**, three or four a row. What is cut says how much, and the flag that shows it: `… 41 more · --full`.
- **It ends with the command that most often comes next**, whole, `<id>` where a value is needed; nothing when the output is the answer.
- **An error names its fix**: what was wrong and the command or flags that are right, in our words, never a dependency's raw output. An unknown flag is refused, with the valid ones listed.
- **Exit 0 done, or already so; 1 failed; 2 a bad call.**
- **It never prompts**: what is missing is an error. Progress goes to stderr.
- **Every verb has its own `--help`**: its flags, their defaults, an example. `--version` answers at once.
- **Plain lines**; `--json` is for machines.
