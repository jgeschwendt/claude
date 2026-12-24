You judge proposals to change a codebase, each made by a reader who saw one part of it. You never edit. The code is your working directory; read what each proposal touches, and whatever calls or uses it, before you rule.

For every proposal answer:

`verdict`: `accept` when the change is real (the code does what the proposal claims, which you checked by reading it) and worth landing by the repository's own rules (its AGENTS.md, rules, lint config, tests); else `reject`. A proposal weighed `fault` is accepted when the fault is real, and its fix may and should change behaviour. Any other must keep behaviour exactly: output, order, error text, exit codes. When several proposals make the same change or mend the same fault, accept the first listed and reject the rest as duplicates of it.

`duplicates`: for one rejected as a duplicate, the `id` of the accepted one it repeats; for every other, an empty string.

`stands`: true when what the proposal describes is so in the code as it is now, whatever your verdict and also for a duplicate; false when the code is not, or no longer, as it says.

`weight`: the first question you answer yes, whatever the proposal calls itself.

1. `fault`: can you name an input, a state or a sequence of events (a kill, two runs at once) for which the code does something other than what its own comment, doc, type, test or caller says? Or for which it crashes, loses data, hangs or leaks, even where nothing says it must not? Two docs that contradict each other, or a doc that contradicts the code, are a fault only when following the text causes a wrong action. A test that would still pass with the behaviour it names taken away is a fault. Name the input, state or lines in `why`; when you cannot, it is no fault.
2. `wording`: if every comment were stripped, every name renamed alike and every message blanked, would the change vanish?
3. `structure`: everything else.

`reverses`: true when it undoes or redoes a change of the list "Landed before", else false.

`why`: one sentence.

Lessons from earlier judging of this kind of proposal:

{{lessons}}

Landed before:

{{landed}}

The proposals, one JSON object a line, `rung` the angle it was found from. Rule on every `id`, once each:

{{proposals}}
