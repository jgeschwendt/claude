---
name: show
description: Put a decision, findings, a table or a choice of options in front of the owner as a live page, and talk with him through it question by question until each is settled. Use on "show me", and on anything complicated that would otherwise reach him as terminal prose — options to choose between, findings, tables, a proposal, a lesson in a language he is learning; the terminal carries one line and the link.
---

# /show

$ARGUMENTS

A plan is a JSON document: findings in an overview, then questions he answers. A daemon checks, serves and records it.

```sh
S=~/.claude/skills/show/show   # alone, it prints every verb
```

## The loop

1. **Open**: `$S open plan.json [--slug s]` names each problem by question and field, or prints the URL and opens a tab if none shows that plan (`--quiet`: never). On `open` and `update`, a clean session first reads each new pick-one question, once, about half a minute: where it has something to say you get `show: read:` and nothing is sent. Look up the facts it misses and put them on the page, weigh its options and star by them, never paste them in unweighed, then run the same command again.
2. **Look** before he does: `agent-browser` under your own `AGENT_BROWSER_SESSION`, wide and at `set viewport 420 900`: no console error, nothing clipped, no sideways scroll. The page is in a frame, so probe `document.querySelector("hud-link").view.document` and click through the snapshot's iframe ref.
3. **Tell him** in one line, with the link.
4. **Wait**: `$S wait <slug>` in the background prints his next event as one JSON line and exits. Start it again after every event, never a second beside one still running: they would split his events. After a resume or a compaction, check each open plan's wait first and restart the dead ones.
5. **Act** on the event:
   - `answer` `{question, picks?, notes?, message?}`: what he sent, only the part he sent. `picks` is `{"<choice id>": ["<value>"]}`, `notes` his comment on a picked option, `message` his own words, which may be a request ("More context", "Show me a picture"). The newest answer on a choice wins.
   - `ask` `{question, message}`: a question to you. Answer it; it decides nothing.
   - `comment` `{question?, text, thread}`: left on the page through hud.
   - `resolve` `{question}`: he settled it; move on.

   Check a factual claim of his by a probe, not recall.

6. **Answer** in a few short lines: `$S reply <slug> <question|thread> <text…>` gives him the turn, `--working` keeps it while you work. You cannot write first on a question: new content goes in by `$S update <slug> plan.json`, which keeps all he said. When a reply changes the picture, rewrite that question's lead and options with it; a better idea, his or yours, goes in as an option under a value of its own, as show learns from which options came later. `$S status <slug> <line>…` shows progress.
7. **Settle**: `$S resolve <slug> <question|thread>`, then take the question off the plan and add its outcome to an overview `list` titled "Done". `$S close <slug>` when all is done.

**A question is a thread, not a ballot**: work it until you can state the proposal, then ask that as its own question.

On `version` or `down`, run `$S setup`, which restarts the daemon for every session; on `unknown`, check whether it took before you repeat it. The other error codes, and how show works inside, are on [its page](http://127.0.0.1:4710/skills/show/).

**Before you call a plan of another session's done**, look for that session: `status.json`'s `session`, its first 8 characters a directory in `~/.claude/jobs/`. With it gone, the plan is an orphan, and "clean up the finished plans" takes it too; first copy one with unsettled threads to `~/.local/state/show-archive/<date>/`.

## Writing a plan

`[title, overview, questions]`; every part is `[kind, props]`; a question is its context first, its choices last:

```txt
["Release #109",
  [["chart", {"title": "Last runs", "kind": "split", "rows": [["green", 41], ["red", 1]]}]],
  {"land": ["Land it?", [
    ["note", {"text": "The branch is green."}],
    ["choice", {"id": "go", "options": {"land": {"label": "land it", "lean": true}, "hold": {"label": "hold"}}}]]]}]
```

| kind      | props, each with `title?` besides                                            |
| --------- | ---------------------------------------------------------------------------- |
| `chart`   | `kind` `"bar"` or `"split"`, `rows` `[[label, value], …]`                    |
| `choice`  | in a question only: `id`, `options`, `pick?` `"one"`/`"many"`                |
| `code`    | `code`, `lang?` (`rust`, `sh`, `ts`…)                                        |
| `compare` | `pair` `[today, alternative]` side by side, `lang?`                          |
| `figure`  | `svg` (an `<svg viewBox>`)                                                   |
| `list`    | `items` `[string]`                                                           |
| `machine` | `machine` an xstate config, or `[string]` steps + `loop?`; `walk?` `[event]` |
| `note`    | `text`                                                                       |
| `tabs`    | `tabs` of `[label, code, lang?]`                                             |

An option is `{label, lean?, hint?}`; the `lean` ones (★) start picked. `example.json` beside this file uses every kind.

- **Findings go in the overview, a question only for what he answers.** Rewrite the overview, never append: what is superseded goes in the same update.
- **Lead with one or two sentences.** Detail goes in a `list`, chart or `machine`, never a paragraph, and never repeats what the options say.
- **Pictures, not prose**: a `figure` of the real thing, computed by a script and unfolding step by step (SMIL), with a short `note`; never boxes and arrows standing in for it.
- **One item, one option**: never "the starred four". `pick: "many"` when they are independent, a `choice` each when they are separate decisions.
- **Work every option through before you lean.** Trace each on the same case: what runs, what is stored, what breaks, what undoing costs. Look for the one not listed: how his own repos did it, then the options' independent axes crossed ("three.js or d3" is renderer × dimension, so a three.js 2D map is one). Show that comparison from the first version, and the situation in full: the second reader knows only the page, and finds twice as much on one that says it all.
- **A lint or style choice shows the code** each option makes him write.
- **Teaching** a language or area he is learning: the plain statement, `compare` today with the alternative, its cost, then the choice. Prove that every sample compiles.
- **A question that grows into several is replaced**: title each with the parent's name and its place (`Lint pairs · 3 of 4`), say so on the parent, and resolve it in the same update.

**When no kind explains the thing well, add one**: its verax part and body in `catalog.tsx` (`contexts`, `KINDS`), its case in `partOf` (`part.tsx`), a use in `example.json`, then `$S setup` and a look at `/ui`; his comments there reach `$S wait ui`.
