---
name: forget
description: Erase the current conversation, then close the session — no transcript, no archive copy, no memory extraction, no undo; it says first what survives elsewhere. Every other ending, /end included, is archived into sandman. Use on "/forget", "forget this session", "delete this session", "erase this session".
---

# /forget

For material that should never have been written down. Stop at the first step that fails.

## 1. Stop what this session started

Kill only processes this session launched, by their own PIDs; if it started none, say so.

## 2. Say what happens

The erasure deletes the plan files whose name holds this session's id. This lists the others that it or its subagents created in `~/.claude/plans`, one per line, in JSON where a name needs it:

```sh
bun ~/.claude/skills/end/session.ts --plans
```

No line: ask nothing. Any: show him the list and ask which to delete: all, none, or those he names. Say with the question that a plan he keeps can quote what he is erasing, and that another session may use one he deletes. Delete only what he picks; without an answer, erase nothing.

Then tell him, before the erasure, since the close can cut off anything written after it:

- **It is for good.** Most of the conversation goes now, the rest once the session has exited. A macOS notification says what is left to do if that does not finish; silence is no proof, since a process killed midway says nothing.
- **What survives can quote what he is erasing, a secret included:**
  - a large paste that a line left in `~/.claude/history.jsonl` still names, another session's or one of its own cut short, in `~/.claude/paste-cache`; and in `~/.claude/plans`, a plan he kept, or one this session wrote other than by creating it with Write;
  - every error in nociceptor that it logged, raised or resolved, whoever owns it, a damaged copy too: its `source`, `input` and `why`, up to 4,096 bytes each, and what the session wrote to raise or resolve it. A resolved one stays for a year at least, unless 10,000 newer ones push it out;
  - the git history of `~/.sandman`, pushed to its private GitHub repository about every 15 minutes: anything of this session synced before now can still be read there;
  - a memory a consolidate already merged, which keeps that text in its body, and a deferred intention, which loses only its link to the session;
  - whatever this session wrote or sent outside its own record, another session's lines that mention it, and a line of its own cut short as it was written, in agent-tap's ledger, the tool log or `~/.claude/history.jsonl`;
  - this reply, on his screen or in his terminal's scrollback.

## 3. Erase and close

The last action of the turn:

```sh
bun ~/.claude/skills/end/session.ts --erase
```

`▸ erasing <sid>; the rest goes once it has exited`: write nothing after it. Any other line: the session is still open, and the erasure unfinished until it is done by hand; relay the line as it stands.
