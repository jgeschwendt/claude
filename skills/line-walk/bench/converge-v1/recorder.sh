#!/bin/sh
# `claude` for every call of every run: recorder.ts links it into a directory a name, beside that name's `terms`. One file, as macOS scans a script the first time it runs ⁅measured 2026-12-25 · a new one's first call 130 ms, each after it 38⁆
set -u
. "${0%/*}/terms"
out=$(mktemp "$calls/$name-XXXXXX") || exit 1
# each call's file is read once: in flight or answered, it is counted
(cd "$calls" && LC_ALL=C exec awk '
BEGIN {
  for (at = 5; at < ARGC; at++) {
    walk = ARGV[at] ~ /-walk-/
    cost = walk ? ARGV[1] : ARGV[2]
    while ((getline line < ARGV[at]) > 0)
      if (match(line, /"total_cost_usd": *[0-9.eE+-]+/)) {
        cost = substr(line, RSTART, RLENGTH)
        sub(/.*:/, "", cost)
      }
    close(ARGV[at])
    walked += walk
    spent += cost
  }
  exit walked > ARGV[3] + 0 || spent > ARGV[4] + 0
}' "$walkLimit" "$askLimit" "$walks" "$dollars" *) || {
  rm "$out"
  [ -z "$refused" ] || : >"$refused"
  echo "the run's caps have no room for this call" >&2
  exit 75
}
"$claude" --max-budget-usd "$limit" "$@" >"$out"
code=$?
cat "$out"
exit $code
