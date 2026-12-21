---
name: connect
description: Hand work that needs a claude.ai connector — Gmail, Slack, Google Calendar, Vercel, Claude Docs, IMCS — or a claude.ai artifact to a headless worker that has them, and take back only its result. Top-level sessions start without connectors or Artifacts, so use this whenever a task needs one of those services or publishes, reads or comments on an artifact page: "check my email", "post in Slack", "what's on my calendar", "Vercel deploy logs", "publish this as an artifact", "/connect".
argument-hint: '<the brief>'
---

# /connect

$ARGUMENTS

Top-level sessions start with `ENABLE_CLAUDEAI_MCP_SERVERS=false` (mise's global `[env]`), which keeps the connectors' 391 tool names (17 KB) out of every session; an Agent-tool subagent inherits that and cannot get them back, and `disableClaudeAiConnectors` cannot be overridden by a spawn, so the worker is its own process with the variable unset. ⁅measured 2026-12-15 · token-census form: 391 connector tool names, 17 KB; `true` at any settings scope beat a spawn's `--settings` `false`; `env -u` in the child brought Slack and Gmail back⁆

```sh
env -u ENABLE_CLAUDEAI_MCP_SERVERS MCP_CONNECTION_NONBLOCKING=0 claude -p --model opus --output-format json -- "<brief>" < /dev/null | jq -r .result
```

Artifacts likewise: `CLAUDE_CODE_DISABLE_ARTIFACT=1` (same `[env]`) keeps the built-in Artifacts server's upfront schemas and instructions, 7.0k tokens, out of every interactive request, and `claude -p` starts without Artifacts unless `CLAUDE_CODE_ARTIFACT=1`, so artifact work goes to its own worker. ⁅measured 2026-12-20 · agent-tap census interactive 47,785 → 39,785; /ab artifacts-off 12/12 → 12/12, total −11.6 %; this worker listed artifacts, the variable set did not⁆

```sh
env -u CLAUDE_CODE_DISABLE_ARTIFACT CLAUDE_CODE_ARTIFACT=1 claude -p --model opus --output-format json -- "<brief>" < /dev/null | jq -r .result
```

Run it in the background. The brief carries everything the worker needs and says what to return: the answer, the ids it touched, nothing else.

- **Read freely, write only with his word.** Sending a message or email, creating or deleting an event, deploying or changing a Vercel project, sharing or deleting an artifact or replying to its comments is outward-facing: confirm the exact action with him first, then brief the worker to do exactly that and nothing more.
- **Report what the worker did, from its result**, not what the brief asked.
- **Slack takes standard markdown, not mrkdwn.** Write the text `**bold**`, never `*bold*` (it renders italic), and hand it to the worker as a file sent verbatim; Slack itself appends a "Sent using Claude" line the connector cannot drop, so tell him before a send where attribution matters. ⁅since 2026-12-21 · imcs DM D1F8VT1FB: `*bold*` rendered italic, section breaks dropped, attribution line added⁆
