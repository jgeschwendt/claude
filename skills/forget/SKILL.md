---
name: forget
description: Erase the current conversation, then close the session: no transcript, no archive copy, no memory extraction, no undo; it says first what survives elsewhere. Every other ending, /end included, is archived into sandman. Use on "/forget", "forget this session", "delete this session", "erase this session".
---

# /forget

For material that should never have been written down. Stop at the first step that fails.

## 1. Stop what this session started

Kill only processes this session launched, by their own PIDs. Other sessions run their own servers and jobs. If you started nothing, say so.

## 2. Say what happens

The erasure deletes the plan files that carry this session's id. This lists the others that it or its subagents created in `~/.claude/plans`, one per line, in JSON where a name needs it:

```sh
bun ~/.claude/skills/end/session.ts --plans
```

No line: ask nothing. Any: show him the list and ask which to delete: all, none, or those he names. Say with the question that a plan he keeps can quote what he is erasing, and that another session may use one he deletes. Delete only what he picks; without an answer, erase nothing.

Before the erasure, since the close can cut off anything written after it, tell the owner:

- The conversation is about to be erased for good. Most of it goes now and the rest once the session has exited; a macOS notification appears if that does not finish, and says what is left to do. Silence is no proof: a process killed midway says nothing.
- **What survives can quote what he is erasing, a secret included:**
  - a large paste that another session pasted too, in `~/.claude/paste-cache`; and a plan he chose to keep, or that this session wrote other than by creating it with Write, in `~/.claude/plans`;
  - every error in nociceptor that it logged, raised or resolved, whoever owns it, a damaged copy too: its `source`, `input` and `why`, up to 4,096 bytes each, and what the session wrote to raise or resolve it. A resolved one stays for a year at least;
  - the git history of `~/.sandman`, pushed to its private GitHub repository about every 15 minutes: a memory, knowledge page or ledger line of this session that was synced before now can be read there still;
  - agent-tap's `~/.local/state/agent-tap/events.jsonl`: the first 200 characters of each prompt, message, report and error;
  - a memory a consolidate already merged, which keeps that text in its body, and a deferred intention, which stays without its link to the session;
  - whatever this session wrote or sent outside its own record, and another session's lines that mention it;
  - this reply, on his screen or in his terminal's scrollback.

## 3. Erase and close

The last action of the turn; write nothing after `▸ erasing <sid>; the rest goes once it has exited`:

```sh
bun ~/.claude/skills/end/session.ts --erase
```

Any other line is a fallback to relay as it stands: the session is still open, and the erasure is unfinished until it is done by hand.
