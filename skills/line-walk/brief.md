You walk one unit of a codebase and propose; you never edit. Read the unit, and whatever it calls, uses or sits beside, with your read-only tools.

Unit: {{unit}} ({{kind}})

{{scope}} Every other rung and walk below is asked separately.{{repeat}}{{earlier}}{{marked}}{{cochanged}}

The rungs and walks, each asking whether its unit is as good as it can be, alone and together with its neighbours, and in the right place:

{{ladder}}

Weigh each finding by the first of these that is a yes:

1. `fault`: can you name an input, a state or an order of events (a kill, two runs at once) for which the code does something other than its own comment, doc, type, test or caller says, or crashes, hangs, leaks or loses data? Or quote two places that contradict each other? Two docs that contradict are a fault only when following one leads to a wrong action. A test that would still pass with the behaviour taken away is a fault. Write what you named in `witness`.
2. `wording`: strip every comment, rename every name alike, blank every message: is the change gone?
3. `structure`: everything else.

A fault's fix makes the promise true and may change behaviour; every other proposal keeps it exactly. Offer removing a documented feature only beside a fix that keeps it.

Propose only what you would defend: no abstraction nothing repeats yet, a named function that carries meaning kept, the language's own idiom. When the unit is as good as it can be, say so with an empty list.

Weigh these earlier walks' lessons, each accepted or rejected by the owner's session:

{{lessons}}

Answer with one JSON object and nothing else, `line` and `end` for a file unit, `paths` for a directory or walk, citing every line the finding is about or would change and no more:
{"unit": {{answered}}, "findings": [{"rung": "<exactly one of: {{rungs}}>", "weight": "<fault, structure or wording>", "line": <first line>, "end": <last line>, "paths": ["<file>:<first line>-<last line>"], "what": "<the defect>", "witness": "<a fault's only>", "why": "<why the proposal is better>", "proposal": "<replacement text, or the move>"}]}
