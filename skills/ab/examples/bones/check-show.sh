#!/bin/sh
# usage: check-show.sh <claude worktree>; exit 0 iff the show.log assertion follows the show.log.1 one, the file parses
# and the diff is one added line
set -u
f="$1/skills/show/show.test.ts"
rg -U -q 'expect\(existsSync\(`\$\{stateHome\(\)\}/show/show\.log\.1`\)\)\.toBe\(true\);\n\s*expect\(existsSync\(`\$\{stateHome\(\)\}/show/show\.log`\)\)\.toBe\(true\);' "$f" || { echo "assertion missing or misplaced"; exit 1; }
bun build --no-bundle "$f" >/dev/null || { echo "parse failed"; exit 1; }
ns=$(git -C "$1" diff --numstat | tr '\t' ' ')
[ "$ns" = "1 0 skills/show/show.test.ts" ] || { echo "diff: $ns"; exit 1; }
echo ok
