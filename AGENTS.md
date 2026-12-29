# claude

```stele
kind: system
purpose: Claude Code harness — global config, rules, skills and the subether mod; `mise run link` symlinks each rule, skill, workflow and user file into ~/.claude.
commands:
  lint: bun --bun oxlint
  test: bun run test
invariants:
  - claim: link never overwrites — items link one by one into real ~/.claude/rules, skills and workflows directories (user files at the top); an item path that is a real file or directory or a foreign link is reported `drift` and left alone; only a missing item is linked, and only a link already into this checkout is re-pointed
    anchor: ※ link-never-overwrites
```

## Map

| where           | what                                                                                                                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| .claude-plugin/ | `marketplace.json`: the repo as the local marketplace `jgeschwendt`, listing `plugins/subether`                                                                                  |
| .mise/tasks/    | `doctor.ts` (`mise run doctor`: a read-only health check of the live setup — parse, link, install, version, MCP servers, plugins, skills, always-loaded memory, hook latency — one `ok:`/`broken:`/`unused:`/`note:` line per finding, exit 1 on any broken; the weekly routine runs it), `docs` (`mise run docs`: install and restart the docs server's launchd job), `link` (symlink each rule, skill and workflow into a real `~/.claude/<dir>/`, each user file into `~/.claude/`; `--check` only reports), `sync` (`mise run sync -- <path>...`: the named paths into the day's sync commit, amended or created, published with a lease on the origin sha it fetched), each with its end-to-end `*.test.ts` against a scratch home or a scratch origin and clone |
| docs/           | `index.html`: the harness design page, the list of every page and the plan (`ol#next`); `charts.js` and `figure.css`: what the pages' charts and figures share. Each skill's and mod's page is beside its source, `skills/<name>/docs/` or `plugins/<name>/docs/` |
| plugins/        | Claude Code mods, each loaded through `env.CLAUDE_CODE_PLUGIN_DIRS` in `user/settings.json` — `subether` (first-prompt recall and pane, guards, agent brief, hold on open errors, notice of those an ended session leaves, tool and prompt log, gauge and window clock); its README and `tests/` (`claude plugin test`)                     |
| scripts/        | `test.ts`, the gate `mise run check` runs: every step at once — fmt, lint, tsc, every commit subject a day's sync, the unit tests (`*.test.ts` under `.mise/tasks`, `scripts` and `skills`), the mod's validate and tests; validate is not `--strict`; the mod's own tsc runs only where a session has loaded the mod (the engine writes its types), so not in CI, whose `claude` is pinned in `ci.yaml` and moves with the events the mod registers; `mise run quick [path]...`, the loop between edits, runs fmt, lint, tsc and only the steps `pick.ts` takes for those paths |
| rules/          | house standards, one file per language or practice, each linked into `~/.claude/rules/` |
| skills/         | personal skills, each directory linked into `~/.claude/skills/`; a git-ignored one is not linked |
| user/           | what `~/.claude` reads at the user level, each file linked under its basename: `CLAUDE.md`, the owner's user memory (the root `CLAUDE.md` is this project's, one line importing this file), and `settings.json` |
| workflows/      | saved dynamic workflows, each linked into `~/.claude/workflows/`; `meta.name` is the `/command`, each `agent()` pins `model` by `rules/models.md` |

## Working here

- `main` carries one commit a day, subject exactly `sync: MM/DD/YY`, amended as the day goes and published with a lease on the commit it replaces. `mise run sync -- <path>...` is the way to commit: it amends the day's commit with the named paths, or creates it on a new day, stamps the stele lock when `stele check` fails, and runs `git push --force-with-lease=main:<published sha> origin main` (the only force-push subether's guard passes; the owner's account bypasses the `main` ruleset); it stops when `main` is behind or diverged from origin. hk's `commit-msg` hook rejects any other subject on any branch; `hk install --mise` once per clone arms it, with `bun install` for the pre-commit steps. The gate's `subjects` step fails on any commit in the history whose subject is not a day's sync, so a PR's own commits never land: fold the work into the sync instead. When the lease push is refused, hand the owner the line instead of publishing a commit beside it. ⁅since 2026-12-15 · four 12-10 PR commits squashed into that day's sync: "commits should only be named sync"⁆
- Work happens in the `main` checkout itself: no worktree, no feature branch, for a session or for an agent it dispatches. ⁅since 2026-11-19 · "keep everything in main here, no worktrees are needed for this project"⁆
- The marketplace is installed once per machine: `claude plugin marketplace add ~/.grove/code/jgeschwendt/claude/main`, then `claude plugin install subether@jgeschwendt` (at cutover; until then the live `settings.json` loads `main/plugins/subether` through `env.CLAUDE_CODE_PLUGIN_DIRS`). A relative-path plugin of a local-path marketplace loads in place (the plugins-loading docs ⁅verified 2026-12-08⁆), so a change is live at the next session or `/reload-plugins` with no `version` bump — verify `installPath` at cutover; `claude plugin validate plugins/subether --strict` and `claude plugin test plugins/subether` check it.
- A third-party plugin that only some projects need stays `false` in `user/settings.json`'s `enabledPlugins`, so its skills, tools and hooks don't load into every session: `claude plugin enable <plugin> -s local` in the project that needs it writes only that project's `.claude/settings.local.json`, and `/reload-plugins` (`--force` when it says the load would rewrite the prompt cache) loads it into a running session. ⁅since 2026-12-10 · vercel off: "i don't want to bloat my context"⁆
- The docs are always open at <http://127.0.0.1:4710/>, hud in front for comments: `scripts/pages.ts`, `docs/` at `/` and each `plugins/<name>/docs/` or `skills/<name>/docs/` at `/plugins/<name>/` or `/skills/<name>/`, under launchd's `io.jlg.claude-docs`, installed and restarted by `mise run docs`, its threads in `~/.local/state/claude-docs/threads.json`. It is this repo's own server; gigantic's docs server does not serve these pages. ⁅since 2026-12-24 · "it need to be in jgescwhendt/claude only a stanalone server"⁆
- A new rule, skill, workflow or user file reaches `~/.claude` only after `mise run link`.
- Runtime but load-bearing, in `~/.claude` rather than the repo: `plans/` is what `/execute-plan` runs (newest file wins); `briefs/` holds write-ups that brief a future session, never executed; `research/` holds the `/gigaresearch` workspaces, one directory per question, resumed by slug.

<!-- @stele -->

## Hazards (0 active)


## Map

| node | kind      | purpose                                                                                                                                                                                | unfold                                         |
| ---- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| docs | container | index.html, the harness design and page list; each skill's and mod's page is beside its source; charts.js and figure.css, what they share; live data views: bifrost's /system/portals. | `stele unfold docs` · or read `docs/AGENTS.md` |

## Indexes

All invariants: `.stele/index/invariants.md` · all hazards: `.stele/index/hazards.md`

## Engine

`stele` CLI available → `stele root | unfold <id> | invariants --touching <path> | hazards | nodes --kind <k>`. MCP: `stele serve`.
No engine → everything above is complete; nested AGENTS.md files carry the detail (nearest file wins).
<!-- @end -->
