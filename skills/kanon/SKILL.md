---
name: kanōn
description: |-
  Our engineering manual. Load it before reasoning alone on any question that one look at the code, the docs or a test will not settle — how to shape, split, order, name, check, decide, hand over, change, recover or end anything; two ways that both look right; a trouble that keeps coming back — and before acting on a claim that would be costly if wrong, such as a cause, a "nothing uses this" or an "all green". It gives the way to find a fact, never the fact. It holds what the world's epics, scripture, drama, tales, novels, argument and verse found to work, each with what to do, where it breaks, and the opposite way where there is one. Also on "is there a structure for this", "what does literature / scripture / Dante do here", "/kanōn".
---

# Kanōn

$ARGUMENTS

One command opens the reference a level at a time, from the questions down to the passage in its own text. Each level
says how many it holds and names the next command. Stop at the first level that answers.

```sh
"${CLAUDE_SKILL_DIR}/kanon.ts"                  # the questions
"${CLAUDE_SKILL_DIR}/kanon.ts" ending           # a question: the core to know first, then its families
"${CLAUDE_SKILL_DIR}/kanon.ts" en-open-close    # a family: its structures, strongest first
"${CLAUDE_SKILL_DIR}/kanon.ts" teiku            # a structure: what to do, where it breaks, its sources
"${CLAUDE_SKILL_DIR}/kanon.ts" families         # every family's question, on one page; then open many ids in one call
"${CLAUDE_SKILL_DIR}/kanon.ts" choices ending   # a question's choices between two ways; without one, all of them (20,000 tokens)
"${CLAUDE_SKILL_DIR}/kanon.ts" all --part 1/24  # every structure, to be read whole, a part at a time
"${CLAUDE_SKILL_DIR}/kanon.ts" text teiku       # a source's passage, its quote between >>> and <<<; the source's own id, from a structure's list
"${CLAUDE_SKILL_DIR}/kanon.ts" find reviewer    # all that holds every word given: questions, families, choices, structures, sources
"${CLAUDE_SKILL_DIR}/kanon.ts" job              # what one text shows, by place; `bible` lists its books
"${CLAUDE_SKILL_DIR}/kanon.ts" texts            # the texts
```

Where its output says `kanon`, run that file. An answer costs 200 to 6,000 tokens. `--full` shows what a list cut, and
each source's account and quote: up to 9,000 for a structure, and over 50,000 for a common word in `find`, so add a word instead
or send it to a file. `text --whole` prints the path of the whole text on disk, to search with `rg` and read
in parts. Never read a `.json` of `docs/` whole: the index alone is eight megabytes.

## How far to go

By what a miss would cost. What fits one problem is spread over some 28 families in 9 questions, so the first way finds good
answers and never most of them:

1. **An answer soon**: from a question to its core, then to a family. A trouble often sits under two or three questions: open
   each. About 5 families show over a third of what fits.
2. **A design that will stand**: `families`, all on one page (25,000 tokens). Take the problem apart (who, what fails, what
   is missing, what must be decided, shown or said, what ends it) and go through all the questions `kanon` lists for each piece; open every
   family that could hold an answer, some 40, in one call (`kanon <id> <id> …`, 60,000 to 75,000 tokens). Four in five.
3. **Nothing missed**: `all`, read whole: each part by two agents who do not see each other's list, no agent more than one part; about
   24 in 25. Give the readers every problem at hand at once: it costs the same.

Send the pages of 2 and 3 to a file and read that in parts, since a long output is cut on its way to you.

⁅measured 2026-12-29 · 40 real problems against the 6,482 structures and 723 families held before the Mishnah, the Quran and the Greek plays were read whole, 1,050 strong fits; the part read twice agreed on nine in ten of the first list⁆

## How to use what you find

- **Apply the mechanism, not the story**: the design must stand with the tale taken out.
- **Read `breaks` before you propose one**: it says where the likeness ends.
- **Name the structure and its place** (`teiku`, Bava Kamma 9b), so the choice can be argued with.
- **When one nearly fits**, open the families it is `also in`: they answer the same trouble from another side.
- **When two fit**, choose by the core's `not` and by `breaks`; do not blend them. When none fits, say so rather than stretch one.
- **Torn between two ways**, begin at `choices <question>` and open the one that is yours: a `choice` is one situation with two sides
  that cannot both be taken. Where a structure you would propose stands on a side, show the other side too, and say what in this
  case decides (`opposite-rules-side-by-side`, Proverbs 26:4-5). Where it says `the texts leave it open`, what `a reader suggests`
  is only that; where nothing decides, say that the question stands. A structure on no side may still have an opposite nobody
  has found. ⁅since 2026-12-29 · "opposing views are part of the adversarial view … the juxtaposition is everything"⁆
- **How far to trust a source**: `recalled`, the text itself was not read, so a lead and not evidence; `part`, only some of the
  passage was; `simile`, the text only compares, and nothing there happens that way.
- **Open the structure you will use, and open it last**: kanōn keeps the ids a session opens, never its words, on this machine. Where
  two sessions began at a question and ended under another, that question says so, `began here, ended under handover`: where they
  stopped, not proof that it helped.

To read rather than ask, <http://127.0.0.1:4710/skills/kanon/> (opened from disk it draws nothing): `#<id>` opens a question, a
family, a choice or a structure, `?work=<name>` lists what one work shows.

Before changing this file, the questions, the families, the choices or the search, or adding or mending a text, a structure, a
choice or a source, read the sections `#changing` and `#adding` of `${CLAUDE_SKILL_DIR}/docs/index.html`: each step there was
paid for by a miss.
