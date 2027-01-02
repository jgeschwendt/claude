#!/bin/sh
# usage: check-verax.sh <typescript worktree>; exit 0 iff literal(), on the samples below, equates 0 and -0, still
# matches NaN and still refuses other values, under the typescript repo's pinned bun
set -u
mise x -C "$1" -- bun -e '
import { is, literal } from "./packages/verax/src/index.ts";
const r = {
  negZero: is(-0, literal(0)),
  nan: is(NaN, literal(NaN)),
  two: !is(2, literal(1)),
  str: is("a", literal("a")),
};
console.log(JSON.stringify(r));
process.exit(Object.values(r).every(Boolean) ? 0 : 1);
'
