---
name: forget
description: Erase the current conversation so that nothing of it is kept, then close the session: no archive copy, no memory extraction, not recoverable. Every other ending, /end included, is archived into sandman. Use on "/forget", "forget this session", "delete this session", "erase this session".
---

# /forget

For material that should never have been written down. Stop at the first step that fails.

## 1. Stop what this session started

Kill only processes this session launched, by their own PIDs. Other sessions run their own servers and jobs. If you started nothing, say so.

## 2. Say what happens

Before the erasure, since the close can cut off anything written after it, tell the owner:

- The conversation is about to be erased for good. Most of it goes now and the rest once the session has exited; a macOS notification appears only if that does not finish.
- What survives is outside this session's files: a memory a consolidate already merged keeps that text in its body, this session's id stays in subether's state folder, every error it had in nociceptor stays there under that id, resolved ones too, one left open is raised to him, one raised before keeps its reason, which can quote up to 500 characters of this session's last words, and this reply may still be on his screen or in his terminal's scrollback.

## 3. Erase and close

The last action of the turn; write nothing after `▸ erasing <sid>; the rest goes once it has exited`:

```sh
bun ~/.claude/skills/end/session.ts --erase
```

Any other line is a fallback to relay as it stands: the session is still open, and the erasure is unfinished until it is done by hand.
