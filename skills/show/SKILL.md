---
name: show
description: Put a decision, findings, a table or a choice of options in front of the owner as a live plan at http://127.0.0.1:7469/<slug>, and talk with him through it question by question until each is resolved. Use on "show me", and on anything complicated that would otherwise reach him as terminal prose — options to choose between, findings, tables, a proposal, a lesson in a language he is learning; the terminal carries one line and the link.
---

# /show

$ARGUMENTS

A plan is a JSON document: findings in an overview, then questions he answers. The daemon validates, serves and records it.

```sh
S=~/.claude/skills/show/show   # every verb; `show` alone prints them
```

## The loop

1. `$S open plan.json [--slug s]` validates the plan, each problem naming its question and field, prints the URL and opens a tab in his browser only when none is showing that plan, `--quiet` never; `update` never opens one. ⁅since 2026-12-09 · hud-rebuild ⑲: "show update never opens a tab; show open only when none is open"⁆
2. Look at it headless: `agent-browser` under your own `AGENT_BROWSER_SESSION`, desktop and `set viewport 420 900`; zero console errors, nothing clipped, no sideways scroll. The plan renders in a frame inside `<hud-link>`, so the top document's body is empty by design: probe `document.querySelector("hud-link").view.document`, and click through the snapshot's iframe ref.
3. Tell him one line and the link.
4. `$S wait <slug>` in the background blocks until his next event, prints it as one JSON line and exits. Re-arm it after every event; each arrives exactly once. A resumed or compacted session's waits died with the old process: re-arm every open plan's wait first thing, before anything else, and run it in the foreground once to drain what he picked meanwhile; a `version` error means `$S setup` before the wait ⁅since 2026-12-30 · bsd-second-leg pick went unseen across a session restart: "my pick didn't take?"⁆.
5. Act on each event, `[kind, props]` with `at` and `n` (its place in the log) among the props:
   - `["answer", {question, picks?, notes?, message?}]`: what he sent, at least one of the three, also drawn as his line in the question's thread. `picks` is `{"<choice id>": ["<value>", …]}` in authored order; `notes` is `{"<choice id>": {"<value>": "text"}}`, his comment on a picked option. Each control sends only its part:
     - a pick-one option's ↵ (shown on hover or pick; picking opens its comment): that option and its comment;
     - a pick-many's tall ↵ (live once one is ticked): that choice's ticks and their comments;
     - Send ↵, under a question with two or more choices: every pick and the message;
     - the message box's ↵: the words alone, as his own option;
     - a ⋯ reply (More context, Deep compare, Show me a picture, Your call): its words alone as `message`, a request to act on.

     Every choice stays drawn under the thread, answered or not, on his latest picks or else the ★ leans; each Send adds a new line to the thread and arrives as a new `answer`: the newest answer on a choice wins. ⁅since 2026-12-09 · bsd-next: "form isn't showing options"⁆ ⁅since 2026-12-09 · hud-rebuild: "i dont see new options"⁆ ⁅since 2026-12-09 · local-models, twice: "i don't have choices on that form"⁆ ⁅since 2026-12-09 · hud-rebuild: "i need the options again they are gone, we need to fix this"⁆

   - `["ask", {question, message}]`: his Ask, the words alone, never a pick: answer it, and nothing on the question is decided by it. ⁅since 2026-12-30 · "show form is sending inputs when i click ask"⁆
   - `["comment", {question?, text, thread}]`: a comment he left through hud.
   - `["resolve", {question}]`: his own Resolve, its threads already closed; note it and move on.

   A factual claim of his is answered with a probe, not recall.

6. Answer in a few short lines: `$S reply <slug> <question|thread> [--working] <text…>`. A plain reply hands the question back to him; `--working` keeps it yours while work is in flight and nothing is asked of him. `$S status <slug> <line>…` replaces the status lines. `$S update <slug> plan.json` changes the plan and loses nothing he said; when a reply changes the picture, rewrite that question's lead and options in the same step.
7. `$S resolve <slug> <question|thread>` settles a question; his next Send reopens it. A question acted on leaves the plan in the same update: its outcome becomes a line in an overview `list` titled "Done", its entry deleted from `questions`. While work is in flight, progress goes in `status` and the overview. `$S close <slug>` when all is done.

**A question is a thread, not a ballot.** Work every thread until you can state the proposal, then put that on the plan as its own question.

`$S list` counts each open plan's questions by turn; its "agent working" count is only what the plan's `status.json` says, so before calling a plan done or live, check its owning session (`status.json` `session`, its 8-character prefix a directory under `~/.claude/jobs/`): a plan whose session is gone is orphaned, and cleaning up complete plans takes orphans too. `close` moves the plan's directory to `.closed/<slug>-<ms>` in show's state directory; an orphan with unresolved threads is also copied to `~/.local/state/show-archive/<date>/` first ⁅since 2026-12-09 · "remove the complete /show plans" → "you sure about the others?"⁆. `$S health` gives the daemon's state and version. An error is `show: <code>: <message>`, exit 1; branch on the code: `ambiguous`, `booting`, `down`, `exists`, `hud` (hud refused the move, as a reply on a resolved thread: the message says why), `invalid`, `no_thread`, `not_found`, `running` (`serve` beside a live daemon), `setup` (launchd did not take the job), `stopping`, `unknown` (sent, outcome not known: check before repeating), `version` (the line names the fix).

## Authoring

A plan is the tuple `[title, overview, questions]`, a question `[title, body]` under its id, and every node inside a part `[kind, props]`. Every question has one shape: its context parts stacked on top, its thread growing down under them, then the `choice` parts and message box that add to it; a context after a choice fails validation. ⁅since 2026-12-04 · "we should only have one type of question, we just stack the visuals on top for context and the questions below"⁆

```json
[
  "Release #109",
  [
    [
      "chart",
      {
        "kind": "split",
        "rows": [
          ["green", 41],
          ["red", 1]
        ],
        "title": "Last runs"
      }
    ]
  ],
  {
    "land": [
      "Land it?",
      [
        ["note", { "text": "The branch is green." }],
        [
          "choice",
          {
            "id": "go",
            "options": { "land": { "label": "land it", "lean": true }, "hold": { "label": "hold" } }
          }
        ]
      ]
    ]
  }
]
```

**Findings go in `overview`; a question is only for something he answers.** The overview is rewritten, never appended: findings that supersede a list delete it in the same update, and a question never restates in a `list` what its choices offer.

- **A lint or style decision shows the code each option makes him write**, one labelled `code` per option, not only the rule names.
- **A question that grows into several is replaced, not followed.** Title each new question with the parent's name and its place (`Lint pairs · 3 of 4`), say so in a reply on the parent, and resolve the parent in the same update.
- **Never bundle choices into one option** ("the starred four"): each pickable item is its own option, with `pick: "many"` when they are independent and a `choice` apiece when they are separate decisions.
- **Pictures, not prose.** An explanation is a `figure` with a short `note` for caption: the real thing computed and unfolding step by step (SMIL in the `svg`, data from a script), never boxes and arrows standing in for it. A question's lead is a `note` of one or two sentences, first in its body; detail goes in a `list`, a chart or a `machine`, never a paragraph.
- **Teach** when the decision is in a language or area he is learning: `[note(the plain statement), compare(today → alternative, lang), note("Cost: …"), choice(…)]`. Every code sample compiles: prove it first.
- **Work every option through before setting a lean.** Trace each against the same concrete case (what runs, what is stored where, what breaks, what it costs to undo), look for the option not yet listed (first: how his own repos already did it; then split every option into its independent axes and offer the strong cells of their cross product: "three.js or d3" is renderer × dimension, so a three.js 2D map is a cell, never a casualty of the either-or ⁅since 2026-12-09 · hyperdrive canvas: "why didn't you offer the 4th option the first time?"⁆), and put that comparison on the question as a `list` or a figure from its first version.

| kind      | props, each with `title?` besides                                            |
| --------- | ---------------------------------------------------------------------------- |
| `chart`   | `kind` `"bar"` or `"split"`, `rows` `[[label, value], …]`                    |
| `choice`  | question body only: `id`, `options`, `pick?` `"one"`/`"many"`                |
| `code`    | `code`, `lang?`                                                              |
| `compare` | `pair` `[today, alternative]` side by side, `lang?`                          |
| `figure`  | `svg` (an `<svg viewBox>`, drawn in the page)                                |
| `list`    | `items` `[string]`                                                           |
| `machine` | `machine` an xstate config, or `[string]` steps + `loop?`; `walk?` `[event]` |
| `note`    | `text`                                                                       |
| `tabs`    | `tabs` of `[label, code]` or `[label, code, lang]`                           |

`options` is `{"<value>": {label, lean?: true, hint?}}` in display order. A question starts on its `lean` options (★), so a Send ↵ sends them unless he moves a pick-one's pick to another option or unticks a pick-many's; `lang` is a shiki language id (`rust`, `sh`, `ts`…); a `machine` lights its `walk`, by default the longest simple path. `example.json` beside this file uses every kind.

**A new component** when none explains the thing well: its verax part in `contexts` and `KINDS`, its body beside them (all `catalog.tsx`), its kind in `partOf` (`part.tsx`), a use of it in `example.json`, then a daemon restart.

`/ui` shows every part of `example.json` beside its source, so check a new kind there, then a question's states (`/ui?states`: the states alone); his hud comments on it arrive through `$S wait ui`.

## No browser streams

Live changes ride WebSockets only, hud's and show's: never an EventSource, a polling loop or a long-lived fetch in the page. Chromium shares 6 streams per host:port across every tab, so a seventh open plan would hang.

## The daemon

launchd's `io.jlg.show` (KeepAlive) once `$S setup` has run: restart it with `$S setup`, which boots the job out and in again as `rules/daemons.md` requires of a `managed LWCR` job, never `kickstart -k`, never a hand-started `$S serve` beside it (that is for a test daemon on its own `SHOW_PORT` and `XDG_STATE_HOME`). 127.0.0.1:7469 is `@jlg/hud`'s `src/serve.ts`, the daemon's child: it keeps the threads (`threads.json`, screenshots beside it) and relays every page to the daemon; the two start and stop together, and the daemon does not boot without it (`hud`). hud is the repo's `@jlg/hud` dependency, bun's global link (`link:@jlg/hud`) to the `typescript` checkout's `packages/hud`, registered once by `bun link` there: the daemon resolves its `serve` export at every boot, exits 0 (log `exit hud changed <file>`) once that export's directory has sat still 500 ms after a change, so launchd brings it back on the new code (a hand-started daemon just ends), and imports its routes, token header and thread type (the store's shape), so a rename in hud fails show's `tsc` (against hud's built `dist`: rebuild it with `bun run build` in `packages/hud` after hud changes), and the tests run that same server. A tab gets hud's shell, the page framed under the shell's `<hud-link>`: a Send says his words through that element's `open` or `reply`, the page follows its `threads` event. `SHOW_HUD=<a serve.ts>` overrides the path, and `$S setup` run under one writes it into the job. Plans live under `${XDG_STATE_HOME:-~/.local/state}/show/<slug>/` (`plan.json`, `answers.jsonl`, `status.json`).
