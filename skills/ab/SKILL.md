---
name: ab
description: Decide by measurement whether a Claude Code config change — a hook, a rule or CLAUDE.md line, a model or effort setting, an MCP server, a plugin — earns its place before it is turned on, by an A/B of headless `claude -p` runs against a pass rule set before any data. Use on "/ab", "A/B this", "is this worth turning on", "does this hook/rule help", "measure this change", or a claim that a tool saves tokens.
argument-hint: '<the change>'
---

# /ab

$ARGUMENTS

A saving is measured end to end per task — turns × the cached context each turn re-sends, success held — never per artifact. ⁅measured 2026-12-14 · bones A/B, 24 runs: a hook that cut whole-file Reads to a tree-sitter skeleton, claimed to save 44–73 % per file, cost +49.5 % total tokens per task (165,181 → 246,896 mean) at the same 12/12 success, as the model came back for the bodies the skeleton dropped (turns 2.5 → 3.9)⁆

```sh
bun "${CLAUDE_SKILL_DIR}/ab.ts" <spec.json> <out>   # re-runs itself under run-loaded; a rerun on the same out resumes
```

## Procedure

⁅measured 2026-12-15 · /ab on this file: 3 spec-writing tasks × 2 runs, steps 1–4 as worded that day vs their earlier wording, success 4/6 → 6/6 (5/6 → 6/6 once a grader bug is set aside), total tokens −23 %⁆

1. **Two arms.** A is today, `"args": []`; B is A plus the change and nothing else, by its kind: a hook or setting `["--settings", <inline JSON or a file>]`; a rule or CLAUDE.md line `["--append-system-prompt-file", "{dir}/<file>"]`, its text written beside the spec; an MCP server `["--mcp-config", <inline JSON or a file>]`; a plugin `["--plugin-dir", "{dir}/<dir>"]`; a model, B's own `model`; `--effort`. A file is named by `{dir}`, which the runner fills with the spec's directory: each run starts in its own scratch cwd, so a bare relative path misses. The model is pinned on every run (`model`, default `opus` per `rules/models.md`).
2. **Pre-register the pass rule** in the spec before any run, and never edit it after: the runner pins the spec in `<out>/spec.json` and refuses a changed one. The kind follows the claim. A claim to save tokens or cost: `{"kind": "tokens", "cut": 0.15}`, B cuts mean total tokens per task by ≥ 15 % with no success loss. A claim of better or more correct work: `{"kind": "quality", "rise": <bound>}`, B raises success with tokens at most that fraction higher.
3. **Tasks that favour B**, so a miss is a real miss: the work the change claims to help, at least three, `"repeats": 2` or more. Each has an answer key or check set from the code first, never from a run: `{"jq": "<expr>"}` on the JSON answer, or `{"run": [argv…]}` from the spec's directory, exit 0 for a pass. Each run of a task with `repo` gets its own `git worktree add --detach … HEAD`, removed after, its path filled in for `{wt}` in the prompt and the check: name it in the prompt, as the run does not start there; the main checkout is never touched. The runner refuses the batch if a `repo` task's `run` check passes on unedited code; it cannot test a `jq` check so. It also refuses an empty task list and two tasks with one `id`, case aside.
4. **A probe on B**: a prompt and a marker that shows in the transcript only when the change is in effect (a hook's output string, a code word placed in the rule's file, the model id), never a word either arm might say. The runner runs it under both arms, so A takes none of its own, and refuses the batch unless the marker shows under B alone and claude reports neither probe as an error.
5. **Run, then judge against the rule.** Report the summary table, the verdict, and the two or three transcript observations that explain it (read `raw/` and the transcripts, by `session` under `~/.claude/projects/`). A definitive PASS (every task moves the same way, past the noise between repeats) lands without asking. A marginal one goes to him with its numbers. ⁅since 2026-12-15 · "i will always accept a definitive improvement"⁆

## The spec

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
  "minutes": 30,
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

Unknown keys are refused. `minutes` is the `run-loaded` declaration, at most 30 (run-loaded refuses more); `timeout` bounds, in seconds, each claude and each check: one that reaches it is sent SIGTERM, itself and not what it started, and leaves its run no row, and in preflight refuses the batch. `examples/bones/` is the worked example: the spec and its three edit checks.

## Output

`<out>/runs.jsonl`, one line per run: run (`<task>-<arm>-<rep>`, the name its `raw/` files carry), arm, task, rep, success, isError (claude reported an error: the check is skipped, success is false, and the run still counts), turns, input, cacheCreation, cacheRead, output, total (the four summed from the result's `usage`), cost, seconds, session, tools by name, toolErrors, stray. `<out>/summary.md`: means per task and arm, both arms overall, B vs A deltas, the verdict (PASS, FAIL or INCOMPLETE). `raw/` keeps each run's result, stderr, check output and diff.

## What is not isolated

- **No `--safe-mode`** on either arm: it drops `--settings` hooks, so a hook under test would vanish. Both arms run on the owner's full config, and so share his CLAUDE.md, rules, plugins and permissions. A task or probe with `"tools": []` narrows only the tools: it gets no built-in ones, and no MCP server but one an arm's own `--mcp-config` names.
- **`--allowedTools` is not isolation**: the owner's own permissions let other tools through (Bash did, in bones). The `stray` count is every use of an unlisted tool, run or denied. It compares tools by name, so a listed tool used outside its scope (`git push` under `Bash(git diff:*)`) is not counted, and zero does not prove isolation. The summary's table always has it, and an `isolation:` line is added when it is non-zero. Report it, never claim isolation.
