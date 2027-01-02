---
name: dispatch
description: Judge, close and rename the background sessions in `claude agents` for the owner. Use on "end/close/remove that session", "clean up the completed sessions", "which sessions can be closed", "rename the sessions", or a screenshot of the sessions list with an ask about its rows. Closing this session itself is /end.
argument-hint: '[what to do with which sessions]'
---

# /dispatch

$ARGUMENTS

## Read the records

- `claude agents --json --all`: every session's `id`, `name`, `state`. Check it again after each change.
- `~/.claude/jobs/<id>/state.json`: `intent` (its first prompt), `template`, `nameSource`, `output.result`, `needs`, `inFlight`, `children` (its PRs), `resumeSessionId`.
- `~/.claude/projects/*/<resumeSessionId>.jsonl`: the transcript; the user's turns show where the work went.

**An agent's** session has `template: bg`, a one-line probe or test as `intent` and no `originCwd`. **His** has `template: claude`, or `interactiveLineage: true` whatever the template.

## Close

Sort them into three groups and show him:

- **Safe**: `done`, nothing in flight but its own monitor, and its `output.result` checked where it lives: every PR merged, every commit on the remote, the tree clean.
- **His call**: finished, but it still holds something: an armed watch, a server, unpushed commits.
- **Keep**: `working` or `blocked`, a non-empty `needs`, an open PR, work waiting for him to land it.

An agent's session may go once it is `done` or `stopped`. **His goes only when he names it or says yes to a list of names**: "the complete ones" is not a yes for sessions this conversation never touched, since he comes back to `done` ones days later.

`claude rm <id>` takes it off the list and keeps its transcript. When it refuses, something is unsaved: show him what it says, and pass neither of its force flags without his word.

## Rename

Name the work, not the first prompt, since sessions drift. Kebab-case, the project first. Leave a name he set himself (`nameSource: user`) and any that still fits; say which you left, and which names rest on little.

No command renames another session, so `pty.ts` types it into the list:

```sh
P="bun ${CLAUDE_SKILL_DIR}/pty.ts"
$P open                        # holds the list in a terminal no one sees
$P rename <name-prefix> <new>  # the first row that starts so; exit 1 unless the list shows the new name
$P screen                      # the list as text
$P close                       # always, at the end
```
