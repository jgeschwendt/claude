# line-walk-v1 judging

How a trial's proposals become verdicts. A judge reads the repo at the tag `bench/line-walk-v1`, never the live checkout.

## Pool

- Each unit's proposals from every sample under comparison (candidate reps, incumbent reps, the opus reference) go into one pool, `judge/<unit>-pool.jsonl`: one proposal a line, its `rung`, `line`, `what`, `why`, `proposal`, and an `id` of six hex chars drawn fresh per pool.
- What sample made each id goes only into `judge/<unit>-key.tsv` (`id`, `sample`), which no judge reads: the judging is blind.
- The pool is shuffled by a seed derived from the bench and the unit, `sha256("line-walk-v1\0<unit>")`, so the order is the same on every rerun and differs between units.

## Verdict

- Three judges a unit, each an opus agent given the pool alone, judging every proposal; the verdict is the majority of the three.
- `accept` means all three hold: the change is real (the code says what the proposal claims, checked by reading it, or by a probe when behaviour is in question), it preserves behaviour exactly (output, order, error text, timing that anything observes), and it is worth landing by the repo's own rules (AGENTS.md, `rules/`, the lint config, the skill's `lessons.md`). Anything else is `reject`.
- Each accepted proposal carries an issue slug, kebab-case, naming the defect rather than the fix's wording (`ledger-layout-one-owner`); two proposals for the same defect share a slug, across samples too. Slugs are grouped after the majority: the slug most judges gave wins, ties to the first in the pool's order.
- Each judge answers one line per proposal into `judge/<unit>-verdicts.jsonl`: `id`, `verdict`, `issue` (`-` on a reject), `why` in one sentence; the majority goes to `judge/<unit>-v.tsv` (`id`, `verdict`, `issue`).

## Scores

A sample's score is its distinct accepted issues across the six units; a model's is the union over its reps. The bar a candidate clears is issues the incumbent's rows in `../ledger.jsonl` did not find, per machine-hour of walking.

The samples judged on 2026-12-19 had one judge a unit, not three: their ledger rows carry `"judges": 1`.
