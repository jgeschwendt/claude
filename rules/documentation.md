---
paths:
  - '**/*.{html,md}'
---

# Documentation

## What docs are

- **Docs are HTML pages; markdown is runner input.** A project's design, plan and contracts are `docs/index.html` on GitHub Pages, proxied at gigantic.dev/<project>/, and `docs/<name>.html` beside it, one `<section id>` per heading, cited as `docs/<name>.html#<section>`. Two exceptions: `claude` keeps its pages unpublished, no Pages site serving `docs/`, and `jlg.io` carries no `docs/` at all ⁅since 2026-12-09 · docs-pass form: "keep don't publish to pages"; "remove the jlg.io docs"⁆. Design or plan markdown is deleted on sight, its unique content folded into the page, with no "this page mirrors …" strip. A plan, report or write-up is a hud-served page under the harness's plans or reports directory, never a `.md`. Markdown stays only where a tool reads it: AGENTS.md, SKILL.md, rules, routine docs, the README cover.
- **A README is `# <name>` and one sentence.** No link, license, commands or install: operations live in AGENTS.md, the design on the page. An npm landing keeps its full README; HexDocs reads the module docs, so a Hex package's README is the cover too. ⁅since 2026-12-09 · docs-collapse form: pty README cut to the cover, "go ahead with all of them"⁆
- **Present tense only.** Docs describe what exists; migrations, predecessors and retired designs live in git. Repoint or delete a dead reference, never leave a note saying where it went.
- **Machine-neutral.** Docs carry no host-local facts (absolute paths, local ports, launchd wiring, one machine's setup); a tracked `~/.claude` file points at the owning repo, whose AGENTS.md carries the wiring.

## Pages

- **The page ships with the code and is where we design.** A feature, rewrite or new project lands its end-to-end flow (trigger, components crossed, data path, configuration), d3 charts and figures (`artifacts` skill) in the same change, and a brief names them beside code and tests. A decision settled in conversation or a thread lands on the page before the reply that reports it, the unbuilt marked next.
- **World class: minimal yet complete.** Every sentence earns its place, and every pass over a page also cuts slop, reporting lines before → after.
- **Contracts live on the page, operations beside their config.** AGENTS.md links a page section (`docs/index.html#take`), never restates its contract; how the repo's own gate or tooling is wired (gate spans, mise steps) is a comment in `mise.toml` or the workflow beside it, never a page section. ⁅since 2026-12-09 · docs-collapse form: contracts "page keeps; AGENTS links the page", gate spans "delete the sections; mise.toml + ci.yaml comments are the home"⁆
- **Examples run.** Editable on the page, their output from a real run the tests check.
- **The layout is gigantic's.** `ui.css` and `docs.css` under `<html class="ui">`, `main.docs-shell` (centred, `--ui-wrap` wide, 80rem, the home's content width, plus its gutters), widths in rem against the 16px root, `--ui-*` tokens ⁅since 2026-12-09 · "use rem not 1280px", "base font must be 16"⁆. The theme toggle is `<script src="https://gigantic.dev/ui/theme.js">` in `<head>`, which renders it into the appbar: no sprite symbols, toggle markup or inline theme script on the page; inline `<code>` in the shell is bare, no `class="code"` ⁅since 2026-12-09 · docs-collapse form: chrome "fold into ui's theme.js", code "docs.css rule, drop the class"⁆. A report groups by topic, never by pass.
- **Reviewed live with the hud.** Serve through `@jlg/hud`'s review server (`packages/hud` README § Serve) and keep a background watch on `/__hud/watch` for as long as it runs: it exits on the first frame of any kind, every frame being a plain-text watch line, never JSON to filter ⁅since 2026-12-09 · a watcher filtering for `"comment"` missed four comments: "you see my feedback?"⁆ and restarts after each answer (a Monitor lapses at 30 minutes); one that skips the replayed backlog first checks `GET /__hud/threads` for threads whose last word is the owner's. Read the whole thread, shots included, mark it read with `POST /__hud/read` (delivery reads nothing, and a reply or resolve on an unread thread is refused `409`), answer with `POST /__hud/reply`, and `POST /__hud/resolve` once the work is done ⁅since 2026-12-09 · hud-rebuild ④: "the agent's read is its own write"⁆. Never edit the store.

## Claims

- **Own the whole file, not the diff.** Verify every claim about an external system against the live system or its primary source, never a recap, and a negative one ("X can't", "the only way is") by a live probe; stamp what you can't check `⁅unverified …⁆`. A dated `⁅verified …⁆` stands until the platform has plausibly moved. A brief delegating a doc edit carries this custody.
- **A changed fact is fixed everywhere it is asserted.** `rg` its key noun across the cluster: SKILL.md and its references, prose and its diagram or table, the files it links. A skill describes itself only in its frontmatter; a list carries no count.
- **A rename, move or delete leaves no resolving reference.** `rg --hidden` the old name repo-wide, after any parallel work merges, and fix every link, glob, step and label; history (stamps, changelogs, memories) stays. Relative links are recomputed from the linking file.
