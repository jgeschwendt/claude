---
name: kanōn
description: Load when designing how work moves and is judged — how something ends or is known to be done, is gated, checked, judged, argued, handed over, split among many agents or people, recorded, changed or recovered, who may do what, or what shape and direction the whole takes — a loop, a review panel, a swarm, a pipeline, an approval, a migration, a protocol. A reference of structures from the world's epics, scripture, drama, tales, novels, argument and verse, each with what to do and where it breaks. Also on "is there a structure for this", "what does literature / scripture / Dante do here", "/kanōn". Not for where things live, how they are grouped or named (taxonomy).
---

# Kanōn

$ARGUMENTS

Two data files of several megabytes: never read either whole. Ask for one level at a time and stop at the first that
answers; the number is about how many tokens the answer costs.

```sh
K="${CLAUDE_SKILL_DIR}/docs/kanon.json" S="${CLAUDE_SKILL_DIR}/docs/sources.json"

# 1 · the questions · 430
jq -r '.questions[] | "\(.id): \(.question) (\(.covers))"' "$K"

# 2 · one question's families, the smaller questions under it, a big one's parts indented · 600
jq -r --arg q ending '.families as $all | $all[] | select(.question == $q and .under == null) | .id as $id
  | if any($all[]; .under == $id) then .ask, ($all[] | select(.under == $id) | "  \(.id): \(.ask)") else "\(.id): \(.ask)" end' "$K"

# 2 · one question's core, the two to four structures to know first · 700
jq --arg q ending '.structures[] | select(.core.problem == $q) | {id, name, when: .core.when, not: .core.not, mechanism, take, breaks}' "$K"

# 3 · one family's structures, strongest first · 800, 1,200 at most
jq -r --arg f en-open '[.structures[] | select([.family, .alsoIn[]?] | index($f))] | sort_by(-.strength)[] | "\(.id): \(.name). \(.mechanism)"' "$K"

# 3 · a word in a structure or in what its sources say; a hit in a source names it · 600, 1500 at most
jq -r --arg w oath --slurpfile s "$S" 'def has: map(. // "") | join(" ") | test("\\b" + $w; "i");
  .structures[] | "\(.id): \(.name)" as $n | if [.name, .mechanism] | has then $n
  else $s[0][.id][] | select([.work, .author, .place, .account, .quote] | has) | "\($n) · \(.work), \(.place)" end' "$K" | head -40

# 4 · one structure, by its id or an older one · 250
jq --arg id teiku '.structures[] | select(.id == $id or (.was // [] | index($id)))' "$K"

# 4 · where its sources stand · 100
jq -c --arg id teiku '.[$id][] | {find, work, place, checked}' "$S"

# 5 · one source: what the text says there, and its quote · 200; without the last select, all of them · 200 each
jq --arg id teiku --arg f teiku '.[$id][] | select(.find == $f)' "$S"

# 6 · the passage in its own text, the quote between >>> and <<< · 300
bun "${CLAUDE_SKILL_DIR}/text.ts" teiku
```

`text.ts` takes a source's `find`. `--place <text>` names one where a find has several, `--around <lines>` widens it from
15 lines either side, and `--whole` prints the path of the whole text on disk, to search with `rg` and read in parts.

- Go from the question to its core, then to a family only if no core structure fits.
- Read `breaks` before you propose one. It says where the likeness ends.
- Apply the mechanism, not the story: the design must stand with the tale taken out.
- Name the structure and its place (`teiku`, Bava Kamma 9b) when you propose it, so the choice can be argued with.
- `checked: "recalled"` means the text itself was not read: a lead, not evidence. So is `also`, the parallels. `simile` means
  the text only compares; nothing there happens that way.
- When two fit, choose by `core.not` and `breaks`. Do not blend them.
- When none fits, say so rather than stretch one.

To read rather than ask, `docs/index.html`; `#<id>` opens a question, a family or a structure, `?work=<name>` lists what
one work shows.

## Adding to it

Nothing found is left out. A weak or common structure is ranked low, never dropped; two with one mechanism become one
entry that keeps every source, each with its own place and account; and each opens down to the passage itself.

Read a work whole, every section accounted for; never search it for likely places. Of the sources found by searching,
45 % had an error a second reader had to fix, of those from a whole reading 7 %, and searching found one in fifty. Then
someone who did not find it reads the text whole too, checks each source against it (the account, the quote, and whether
it shows the mechanism it stands under), and adds what the first missed, about a fifth of the whole; a third checks those.
A new one joined to a held one gets a second look: one join in fifteen hid a structure or stood under the wrong one. A
family over 16 is split into narrower questions (`under`), which `scripts/charts.ts` checks. `opened` is for the text itself; an article or a study guide about it is `recalled`. ⁅since 2026-12-27 · "i want all the structures of these texts i want nothing left out, it should be deduped but all sources should exist … it should be able to unravel fully into these texts"⁆
