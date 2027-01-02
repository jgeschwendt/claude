# Claude under two configs

```sh
bun "$HOME/.claude/skills/ab/ab.ts" <spec.json> <out>   # a rerun on the same out resumes
```

- **The arms**: A is `"args": []`. B's `args` by kind, a file named by `{dir}` (the spec's directory), since each run starts in its own scratch cwd:
  - a hook or setting: `["--settings", <inline JSON or a file>]`
  - a rule or CLAUDE.md line: `["--append-system-prompt-file", "{dir}/<file>"]`
  - an MCP server: `["--mcp-config", <inline JSON or a file>]`
  - a plugin: `["--plugin-dir", "{dir}/<dir>"]`
  - a model: B's own `model`, else the spec's, by default `opus`; an effort: `["--effort", "<level>"]`
- **The rule**, pinned in `<out>/spec.json`; a changed spec is refused:
  - saves tokens or cost: `{"kind": "tokens", "cut": 0.15}`, B cuts mean total tokens per task by at least that share with no success lost
  - better or more correct work: `{"kind": "quality", "rise": <bound>}`, B raises success with tokens at most that share higher
- **The tasks**: at least three, `"repeats": 2` or more. The check is `{"jq": "<expr>"}` on the JSON answer, or `{"run": [argv…]}` from the spec's directory, exit 0 for a pass. A task with `repo` runs each time in its own worktree at HEAD; name `{wt}` in its prompt and check, as the run does not start there. A `run` check that passes on unedited code is refused; a `jq` check cannot be tested so.
- **The probe on B**: a prompt, and a marker that shows in the transcript only when the change is in effect (a hook's output string, a code word placed in the rule's file, the model id), never a word either arm might say. The batch is refused unless it shows under B alone.

```json
{
  "arms": [
    { "args": [] },
    {
      "args": ["--settings", "{dir}/b.json"],
      "probe": { "marker": "…", "prompt": "…", "tools": ["Read"] }
    }
  ],
  "concurrency": 4,
  "model": "opus",
  "name": "…",
  "repeats": 2,
  "rule": { "cut": 0.15, "kind": "tokens" },
  "tasks": [
    {
      "check": { "jq": ".n == 3" },
      "id": "q1",
      "prompt": "…",
      "repo": "/abs/or/spec-relative",
      "tools": ["Read", "Grep"]
    }
  ],
  "timeout": 600
}
```

`timeout` bounds, in seconds, each claude and each check; one that reaches it is stopped, what it started is not, and its run has no row. `examples/bones/` is a worked example with three edit checks.

`<out>/summary.md` holds the means, the deltas and the verdict (PASS, FAIL or INCOMPLETE: rerun to fill it); `runs.jsonl` a line a run, its `session` naming the transcript under `~/.claude/projects/`; `raw/` each run's result, stderr, check output and diff.

## What is not isolated

- **A run can write to his memory and use his MCP servers**, whatever `tools` lists: a prompt worded as his was saved as his words. Where the prompts are not plain tasks, give both arms `--strict-mcp-config`, with an `--mcp-config` of what the test needs and `--disallowedTools` for its write verbs. After the batch run `sandman forget <session>` for each run's session, and no other. ⁅since 2027-01-01 · a trigger test of kanōn, 75 runs: one false note, two notes judged⁆
- **Both arms run on his full config**: CLAUDE.md, rules, plugins, permissions. `--safe-mode` is refused, since it drops the hooks under test. `"tools": []` takes away every built-in tool and every MCP server but one an arm's own `--mcp-config` names.
- **`--allowedTools` is not isolation**: his permissions let other tools through. `stray` counts every use of an unlisted tool by its name, so `git push` under `Bash(git diff:*)` is not counted and zero proves nothing. Report it, never claim isolation.
