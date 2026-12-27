#!/bin/sh
# Starts settle.ts and does not wait for it: it outlives the session that ran this. mise's bun comes first: a session's
# own PATH may have none, or an older one that its repo pins. One looks at a time and none waits: a start only leaves
# `settle.wanted`, and whoever holds the lock looks once more, for as long as it finds one. bun's own failures go where
# settle's do.
set -u
[ -x "$HOME/.local/bin/nociceptor" ] || exit 0
PATH="$HOME/.local/share/mise/shims:$PATH"
command -v bun >/dev/null || {
  echo 'settle: no bun on PATH' >&2
  exit 127
}
state="${XDG_STATE_HOME:-$HOME/.local/state}/subether"
mkdir -p "$state/settled" && : >>"$state/settle.log" && touch "$state/settle.wanted" || exit
find "$state" -maxdepth 1 -name settle.log -size +64k -exec mv {} {}.1 \;
while [ -e "$state/settle.wanted" ] &&
  /usr/bin/lockf -k -s -t 0 "$state/settle.lock" bun "$(dirname "$0")/settle.ts" "$state" "$@"; do :; done \
  </dev/null >/dev/null 2>>"$state/settle.log" &
