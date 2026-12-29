---
name: kanōn
description: Load when designing how work moves and is judged — how something ends or is known to be done, is gated, checked, judged, argued, handed over, split among many agents or people, recorded, changed or recovered, who may do what, or what shape and direction the whole takes — a loop, a review panel, a swarm, a pipeline, an approval, a migration, a protocol. A reference of structures from the world's epics, scripture, drama, tales, novels, argument and verse, each with what to do and where it breaks. Also on "is there a structure for this", "what does literature / scripture / Dante do here", "/kanōn". Not for where things live, how they are grouped or named (taxonomy).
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
"${CLAUDE_SKILL_DIR}/kanon.ts" text teiku       # a source's passage, its quote between >>> and <<<
"${CLAUDE_SKILL_DIR}/kanon.ts" find reviewer    # all that holds every word given: questions, families, choices, structures, sources
"${CLAUDE_SKILL_DIR}/kanon.ts" job              # what one text shows, by place; `bible` lists its books
"${CLAUDE_SKILL_DIR}/kanon.ts" texts            # the texts
```

Where its output says `kanon`, run that file. An answer costs 200 to 2,000 tokens; `--full` shows what a list cut, and
each source's account and quote. `text --whole` prints the path of the whole text on disk, to search with `rg` and read
in parts. Never read a file of `docs/` whole: they are several megabytes.

Three ways in, by what a miss would cost. What fits one problem is spread over some 28 families in 9 questions, so the short
way finds good answers and never most of them:

1. **An answer soon**: from a question to its core, then to a family. A trouble often sits under two or three questions: open
   each. About 5 families show over a third of what fits.
2. **A design that will stand**: `families`, every one on one page (25,000 tokens). Take the problem apart (who, what fails, what
   is missing, what must be decided, shown or said, what ends it) and go through all 15 questions for each piece; open every
   family that could hold an answer, some 40, in one call (`kanon <id> <id> …`, 60,000 to 75,000 tokens). Four in five.
3. **Nothing missed**: `all`, read whole, one agent to a part and two to each part who do not see each other's list; about
   24 in 25. Give the readers every problem at hand at once: it costs the same.

Send the pages of 2 and 3 to a file and read that in parts, since a long output is cut on its way to you.

⁅measured 2026-12-29 · 40 real problems against the 6,482 structures and 723 families held before the Mishnah, the Quran and the Greek plays were read whole, 1,050 strong fits; the part read twice agreed on nine in ten of the first list⁆

- It keeps the way you went by itself: the ids a session opens, never its words, on this machine. Where two sessions began
  at a question and ended under another, that question says so: `began here, ended under handover`. It is a pointer, not a
  verdict: they stopped there, which does not show that it helped. Open the structure you will use, and open it last.
- When a structure nearly fits, open the families it is `also in`: its neighbours there answer the same trouble from another
  side.
- Read `breaks` before you propose one. It says where the likeness ends.
- Apply the mechanism, not the story: the design must stand with the tale taken out.
- Name the structure and its place (`teiku`, Bava Kamma 9b) when you propose it, so the choice can be argued with.
- `recalled` means the text itself was not read: a lead, not evidence. `part` means only some of the passage was. `simile` means the text only compares; nothing there
  happens that way.
- A `choice` is one situation with two sides that cannot both be taken. Where you are torn between two ways, begin at
  `choices <question>` and open the one that is yours; where a structure you would propose stands on a side, show the other side too, and say what in this case
  decides (`opposite-rules-side-by-side`, Proverbs 26:4-5). Where the texts leave it open, a reader's suggestion is only that;
  where nothing decides, say that the question stands. A structure on no side may still have an opposite nobody has found. ⁅since 2026-12-29 · "opposing views are part of the
  adversarial view … the juxtaposition is everything"⁆
- When two fit, choose by the core's `not` and by `breaks`. Do not blend them.
- When none fits, say so rather than stretch one.

To read rather than ask, `docs/index.html`; `#<id>` opens a question, a family, a choice or a structure, `?work=<name>` lists what
one work shows.

## Changing how it is found

A change to the questions, the families or the search goes live only when it beats what is there on real problems: two
runs of the old and one of the new, five answers to each problem, every answer graded blind and by itself. On 40 real
problems the 15 questions found something useful for each, and two runs of them differed by as much as these gained or lost:

- Six questions more (safety, rule, telling, promise, stamina, help): 133 useful answers of 200, against 144 and 144.
- Ranked words over three troubles written for each structure, beside the questions: 142 against 130, for more calls. In use
  its lists were mostly beside the point.
- Search by meaning (embeddings) on the problem as written: 52 against 130.
- `find` over the advice and the families' questions too, tried together with the `also in` lines, the way back from a
  passage and each core's `not`: 127 against 134 and 135. Kept all the same: they are no better way to an answer, but a `find`
  that says 0 of a word kanōn holds is false.
- One or two more families for each of 3,915 structures that stood in one, by what its `take` answers and not only by what
  happens in the tale: 147 against 136, no more than chance, and 40 families show 82 % of all that fits against 67 %. Kept
  for the second.

⁅measured 2026-12-29 · two blind judges, the same grade on four answers in five⁆

## Adding to it

The index by question is `docs/kanon.json`; the sources are in `docs/texts/`: a file for each text read whole
(`iliad.json`), a folder for a long work (`bible/job.json`, `divine-comedy/inferno.json`), `searched.json` for the rest.
The index's `choices` hold the structures that oppose each other: only where one situation leaves a choice, not where both can
be done, in turn or in different parts; on a side stand those whose `take` gives its advice, not all that touch it. `decides` stands only where the sources of both sides show it, else what a reader
thinks goes in `reader`. Whoever finds an opposed pair does not judge it: someone else opens both and tries to break it.
Each text is worked on by itself: its file holds a structure's sources there under the structure's id, and only a new
structure or a changed count of sources or list of works touches the index. A text read whole gets its own file and
`whole` in the index's `texts`; a book of the Bible has its own file even where it was only searched. `scripts/charts.ts`
holds the files and the index to each other. ⁅since 2026-12-28 · "split so we can work each text independently, a folder for long works like the bible, each book deserves its own file too"⁆

Nothing found is left out. A weak or common structure is ranked low, never dropped; two with one mechanism become one
entry that keeps every source, each with its own place and account; and each opens down to the passage itself.

Read a work whole, every section accounted for; never search it for likely places. Searching found one in
fifty of what a whole reading does. Then someone who did not find it reads the text whole too, checks each source against
it (the account, the quote, and whether it shows the mechanism it stands under), and adds what the first missed, about one
in seven; a third checks those. No step can be left out: the second reader mended 36 % of 5,934 sources, the third 62 % of
847, most often for a motive told as if the text said it, an ending left out, or a detail from another book that tells the
same story. ⁅measured 2026-12-28 · the checks of Job to Revelation⁆
A new one joined to a held one gets a second look: one join in fifteen hid a structure or stood under the wrong one. A new
structure's `family` is what happens in it; `alsoIn` is every other question its `take` answers, one or two as a rule. A
family over 16 is split into narrower questions (`under`), which `scripts/charts.ts` checks. `opened` is for the text itself; an article or a study guide about it is `recalled`. ⁅since 2026-12-27 · "i want all the structures of these texts i want nothing left out, it should be deduped but all sources should exist … it should be able to unravel fully into these texts"⁆
