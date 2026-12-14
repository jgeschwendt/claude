#!/bin/sh
# usage: check-verax.sh <typescript worktree>; exit 0 iff literal() equates 0 and -0, still matches NaN and still
# refuses other values, under the typescript repo's pinned bun
set -u
mise x -C "$1" -- bun -e '
const { literal, parse } = await import(`${process.argv[1]}/packages/verax/src/index.ts`);
const ok = (f) => { try { f(); return true; } catch { return false; } };
const r = {
  negZero: ok(() => parse(-0, literal(0))),
  nan: ok(() => parse(NaN, literal(NaN))),
  two: !ok(() => parse(2, literal(1))),
  str: ok(() => parse("a", literal("a"))),
};
console.log(JSON.stringify(r));
process.exit(Object.values(r).every(Boolean) ? 0 : 1);
' "$1"
