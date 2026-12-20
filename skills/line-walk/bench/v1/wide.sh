#!/bin/sh
# Reference, as v1's second sample was taken: 8k budget, unbounded at a 32k cap and at a 64k cap ("wide") on three
# units, twice each, then an opus reference per unit; one.sh's BENCH and PI.
: "${BENCH:?a scratch directory}"
V=$(dirname "$0")
for r in 0 1; do
  for u in ledger walker stack; do
    for v in high unbounded wide; do "$V/one.sh" "$v" "$u" "$r"; done
  done
done
for u in ledger walker stack; do
  p=$V/prompts/$(jq -r --arg u "$u" '.units[$u].prompt' "$V/manifest.json")
  (cd "$BENCH/repo" && claude -p --model opus --tools Read,Grep,Glob --output-format json "$(cat "$p")" >"$BENCH/out/opus-$u-0.json" 2>/dev/null)
done
