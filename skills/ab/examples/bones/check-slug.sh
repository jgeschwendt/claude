#!/bin/sh
# usage: check-slug.sh <hyperdrive worktree>; exit 0 iff fn slug, on the sample below, lowercases letters, keeps digits and '_', and dashes the rest
set -eu
t=$(mktemp -d)
awk '/^fn slug\(/{p=1} p{print} p&&/^}/{exit}' "$1/src/lib.rs" > "$t/slug.rs"
cat >> "$t/slug.rs" <<'R'
fn main() {
    let got = slug("Ab_C d-É.9");
    println!("{got}");
    assert_eq!(got, "ab_c-d-é-9");
}
R
rustc --edition 2021 -o "$t/slug" "$t/slug.rs" 2>&1 | tail -5
"$t/slug"
