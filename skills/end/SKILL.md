---
name: end
description: Finish what is owed, give the final report, then close this session yourself and remove it from the sessions list; the transcript is archived as on any exit. Use on "/end", "end the session", "close this session when you're done"; an argument is the condition to finish first ("/end after the tests pass"). Erasing instead is /forget.
argument-hint: '[condition]'
---

# /end

Condition: $ARGUMENTS

## Before closing

- Finish and verify what is owed, or what the condition names. Start nothing new.
- Park anything irreversible or outward-facing (a push, a merge, a send, a deploy, a deletion) as ready and awaiting his word.
- Kill only processes this session started, by their own PIDs.
- A background job that owes a `result:` line writes it now.
- If the condition cannot be met, say why and do not close.

Then the final report: **done** since the last report, and all that is still **parked** or **needs you**, reported before or not, a line apiece. None of the three: "nothing owed".

## Close

The last action of the turn:

```sh
bun "${CLAUDE_SKILL_DIR}/session.ts"
```

`▸ ending <id>`: the close is underway; write nothing after it. Any other line: the session is still open; relay the line as it stands.

A message from him before that call cancels the ending, unless he repeats it.
