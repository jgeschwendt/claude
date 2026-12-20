# Finish line

Run before any `result:` that follows a change; every item is a miss that reached the owner, the unstamped ones during the typescript cleanup (2026-10-10 → 14). A checklist, not a judgment: skip none, report any that fails.

- **Reference sweep** for every name renamed, moved or deleted, by `rules/documentation.md`'s rename rule, with `rg --hidden`: plain rg skips `.changeset/`, `.stele/`, `.github/` (the `@jlg/lint` revert left three files behind).
- **Order in config.** No linter checks the alpha-sort in JSON, TOML, Pkl, YAML: read the diff for every key or list touched (`glob` above `check` in hk.pkl).
- **Pinned runtime only.** Probe under `mise x -C <repo>`, gate with `mise run -C <repo> check`; a global bun called a real Bun 1.3 failure "non-reproducible", a global oxfmt reformatted commits. Hooks and CI call `bunx <tool>` or `mise x`, never a bare binary name.
- **Scripts and their callers agree.** After editing package.json scripts, rg hk.pkl, the workflows and AGENTS `commands:` for the old names (`fmt:check` vanished under a live gate).
- **Publish surface.** After a rename or move, `files` and `exports` resolve; a shipped README's links to unpublished targets are absolute.
- **Types.** `tsc -p` the package when the repo carries tsconfigs; a Buffer into `JSON.parse` passes the tests, fails tsc.
- **Pointer moves.** After `update-ref`, rebase or merge: `mise run git-where <repo>`, one gate. A moved ref over stale worktree files read as 24 modified files.
- **Landing rules before planning the landing.** `git fetch`, `git rev-list --left-right --count`, then `gh api repos/<r>/rulesets` (merge method, linear history, required checks, sign-off labels); a merge commit was built for a rebase-only main.
- **Landed means live.** In the task that merges to `main`, unasked, bring this machine's running copy up to it and confirm from the running thing, by the repo's own steps (a private tool: `mise run install`; a daemon: its swap). Never report a release or install as the owner's step when the local copy runs from `main`; name what is not live and why. ⁅since 2026-11-24 · "get this into my local app - do this every time you get code into main"⁆
- **Owner-only steps named up front.** A sign-off label or release decision is his; say so in the plan.
- **A changeset rides its PR.** The release workflow keeps the Version Packages PR a draft; only the owner's ready-and-merge tags and publishes, so a changeset lands with its change and the draft accumulates the batch ⁅since 2026-10-29 · draft: "why don't we add changesets along the way? … keep this release pr in draft until i'm ready"; before that, a patch-only Version Packages PR auto-merged and 0.1.4 shipped a single rule change mid-pass, 2026-10-20⁆.
- **Every check green, not just the workflow.** A job-level `continue-on-error` keeps the run green yet posts a red check on the commit, read as "ci failed". Make the job pass (shape the config so both tools agree) or do not ship it. ⁅since 2026-10-28 · typescript lint (bun) sort-keys⁆

⁅since 2026-10-14 · "you are not as ocd as i am, how do we fix that?"⁆
