# Lessons

- A vocabulary spelled in two places (a union, a list, an enum, a message format, a key) → accept: one owner, the rest derive or import it.
- An export no file imports → accept: drop it from the export list, keep the declaration where it is used.
- A form the repo's lint forbids (an expression-bodied void callback, `await` inside a loop, `toSorted()` without a comparator, a boolean function without its `is`/`did` prefix) → reject: read the repo's lint config before proposing an idiom.
