#!/bin/sh
# Reference, as v1's samples were taken: one walk, `one.sh <variant: low|medium|high|unbounded|wide> <unit> <rep>`.
# BENCH is a scratch directory holding `repo/` (a checkout of the tag bench/line-walk-v1), and one pi agent directory
# per variant (`budget/`, `unbounded/`, `wide/`: settings.json and models.json, whose maxTokens is manifest.json's
# cap in `wide/`, 32000 in the others); PI is pi's CLI. The agent directories hold the oMLX key: they live only in BENCH, never here.
: "${BENCH:?a scratch directory}" "${PI:?the pi cli}"
V=$(dirname "$0")
v=$1 u=$2 r=$3
p=$V/prompts/$(jq -r --arg u "$u" '.units[$u].prompt' "$V/manifest.json")
case $v in unbounded | wide) dir=$BENCH/$v extra="" ;; *) dir=$BENCH/budget extra="--thinking $v" ;; esac
out=$BENCH/out/$v-$u-$r.jsonl
mkdir -p "$BENCH/out"
# cortex loads the model only on its warm: `cortex code` sends it, then runs pi's harmless --version
cortex code --version >/dev/null || exit 1
start=$(perl -MTime::HiRes=time -e 'printf "%.1f", time')
# shellcheck disable=SC2086 # $extra is a flag and its value, or nothing
(cd "$BENCH/repo" && PI_CODING_AGENT_DIR=$dir PI_OFFLINE=1 $PI --model omlx/Qwen4-35B-A3B-MLX-4bit -p --no-session --no-mcp --tools read,grep,find,ls --mode json $extra "$(cat "$p")" >"$out" 2>"$out.err")
code=$?
end=$(perl -MTime::HiRes=time -e 'printf "%.1f", time')
printf '%s\t%s\t%s\t%s\t%s\n' "$v" "$u" "$r" "$code" "$(echo "$end - $start" | bc)" >>"$BENCH/results.tsv"
