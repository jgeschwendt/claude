---
paths:
  - '**/*.{bash,sh}'
---

# Bash

These rules also bind an extensionless script with a bash shebang (`.mise/tasks/*`), which the glob cannot load them for.

## macOS bash 3.2

`#!/bin/bash` and `sh` run macOS's frozen bash 3.2.57, so write 3.2-safe; a repo targeting newer bash (`#!/usr/bin/env bash` and its own convention) is exempt. Every row was probed on 3.2.57. ⁅verified 2026-07-19⁆

| use                             | never                             | needs                                    |
| ------------------------------- | --------------------------------- | ---------------------------------------- |
| a function called inside `$( )` | `case` nested in `$( )`           | — (the parser breaks on the pattern `)`) |
| parallel arrays or `case`       | `declare -A`                      | 4.0                                      |
| `while IFS= read -r`            | `mapfile`, `readarray`            | 4.0                                      |
| `tr '[:upper:]' '[:lower:]'`    | `${var,,}`, `${var^^}`            | 4.0                                      |
| `find`                          | `shopt -s globstar`               | 4.0                                      |
| `>> file 2>&1`                  | `&>>`                             | 4.0                                      |
| `${var%?}`                      | `${var:0:-1}`                     | 4.2                                      |
| `wait <pid>`                    | `wait -n`                         | 4.3                                      |
| values passed in and echoed out | `declare -n`                      | 4.3                                      |
| `$(date +%s)`                   | `$EPOCHSECONDS`, `$EPOCHREALTIME` | 5.0 (expand empty on 3.2)                |

## Conventions

A repo's own convention wins over these.

- **Pin `LC_ALL=C` where a glob or `case` pattern uses a range**: under UTF-8, `[a-z]` admits uppercase, so `[!a-z0-9-]` passes `AGENTS`.
- **Open with `set -u`; read optional vars as `${var:-}`.** Query and pipeline scripts, daemons included, add `-e -o pipefail`, and every expected failure under `-e` carries a guard (`|| true`, `|| die_json …`); lifecycle, hook and test scripts that must survive a partial failure stay `-u` only.
- **jq takes data through `--arg`/`--argjson` (`gh api -f`/`-F`)**; the filter is a single-quoted literal, never built from runtime values.
- **A JSON-stdout script fails as JSON**: `{"error":"…","hint":"…"}` on stderr and a non-zero exit, progress on stderr so stdout stays one payload. A plain-text script does `echo … >&2; exit N`.
- **Persist with `jq -c`**; pretty-print only the final stdout, since multi-line JSON corrupts a JSONL append.
- **State dirs resolve through an overridable env var**, `"${CLAUDE_HOME:-$HOME/.claude}"`, never a bare `~`, so tests can redirect them.
- **Document positional params on the opening-brace line**: `foo() { # $1=sid`.
