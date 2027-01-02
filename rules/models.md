# Models

The top tier is `fable`, the everyday tier `opus`, the tier below it `sonnet`. Delegated work sets both `model` and `effort`; unset, either can come from the session.

**Model is how much it knows.**

- **`opus` by default**: code, tests, docs, design, research, review, judging, and every session that runs unattended.
- **`sonnet` when no judgement is left**: an edit specified to the line, or a read-only search where a miss costs nothing.
- **`haiku` for many small, alike jobs something else checks**: classify, extract, route, or summarize one item each.
- **`fable` only when he asks or you are stuck**: the same problem unsolved after two different attempts, each checked. Hand that one question to one agent, at `high`, with what was tried, and say so.
- **Local models run on oMLX, driven by pi**; LM Studio and ollama are for probes.

**Effort is how much it reads, runs and checks.**

- **`medium` by default**: work with a clear scope, a feature or a page.
- **`low` when something else checks the result**: a command run and reported, an edit specified to the line, a first sketch.
- **`high` when a mistake would pass unseen**: a bug in existing code, a review, a verdict, security, a migration.
- **`xhigh` only after `high` fell short; `max` only on his word**: it costs far more, often for nothing.

**When a result falls short**, change the first that is true, for that task only: it lacked context, give it; it skipped files or checks, raise effort one level; it read everything, tried and is still wrong, raise the model.

You cannot change your own effort: hand the hard part to an agent, or ask him for `/effort`. Fast mode and ultracode are his to turn on.
