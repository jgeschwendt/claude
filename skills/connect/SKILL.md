---
name: connect
description: Hand work that needs a claude.ai connector — Gmail, Slack, Google Calendar, Vercel, Claude Docs, IMCS — to a headless worker that has them, and take back only its result. Top-level sessions start without connectors, so use this whenever a task needs one of those services: "check my email", "post in Slack", "what's on my calendar", "Vercel deploy logs", "/connect".
argument-hint: '<the brief>'
---

# /connect

$ARGUMENTS

Top-level sessions start with `ENABLE_CLAUDEAI_MCP_SERVERS=false` (mise's global `[env]`), which keeps the connectors' 391 tool names (17 KB) out of every session; an Agent-tool subagent inherits that and cannot get them back, and `disableClaudeAiConnectors` cannot be overridden by a spawn, so the worker is its own process with the variable unset. ⁅measured 2026-12-15 · token-census form: 391 connector tool names, 17 KB; `true` at any settings scope beat a spawn's `--settings` `false`; `env -u` in the child brought Slack and Gmail back⁆

```sh
env -u ENABLE_CLAUDEAI_MCP_SERVERS claude -p --model opus --output-format json -- "<brief>" < /dev/null | jq -r .result
```

Run it in the background. The brief carries everything the worker needs and says what to return: the answer, the ids it touched, nothing else.

- **Read freely, write only with his word.** Sending a message or email, creating or deleting an event, deploying or changing a Vercel project is outward-facing: confirm the exact action with him first, then brief the worker to do exactly that and nothing more.
- **Report what the worker did, from its result**, not what the brief asked.
