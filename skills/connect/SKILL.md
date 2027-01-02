---
name: connect
description: Hand work that needs a claude.ai connector — Gmail, Slack, Google Calendar, Vercel, Claude Docs, IMCS — or a claude.ai artifact to a headless worker that has them, and take back only its result. Top-level sessions start without connectors or Artifacts, so use this whenever a task needs one of those services or publishes, reads or comments on an artifact page — "check my email", "post in Slack", "what's on my calendar", "Vercel deploy logs", "publish this as an artifact", "/connect".
argument-hint: '<the brief>'
---

# /connect

$ARGUMENTS

This session has no connectors and no Artifacts, and neither has a subagent of it. A new process can have them. Run the one you need in the background:

```sh
# a connector
env -u ENABLE_CLAUDEAI_MCP_SERVERS MCP_CONNECTION_NONBLOCKING=0 \
  claude -p --model opus --effort medium --output-format json -- "<brief>" < /dev/null | jq -r .result
# an artifact
env -u CLAUDE_CODE_DISABLE_ARTIFACT CLAUDE_CODE_ARTIFACT=1 \
  claude -p --model opus --effort medium --output-format json -- "<brief>" < /dev/null | jq -r .result
```

- **The brief is all it knows**: say what to do, and what to return: the answer and the ids it touched, nothing else. A follow-up is a new worker with a new brief; work that needs both kinds is two.
- **Read freely, write only with his word.** Sending, creating or deleting, deploying, sharing, replying: confirm the exact action with him, then brief the worker to do that and nothing more. When you only read, say so in the brief: "read only: send and change nothing".
- **Report what its result says it did**, not what you asked. An empty line or `null` is a worker that failed, not an empty answer.
- **Slack takes standard markdown**: `**bold**`, since `*bold*` comes out italic. Give a long message as a file to be sent word for word. Slack adds a "Sent using Claude" line that cannot be dropped, so tell him before a send where that matters.
