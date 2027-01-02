---
paths:
  - '**/*.{ex,exs}'
---

# Elixir

- **A helper sits right after its caller's last clause**, never with every other `defp` at the bottom.
- **A watcher over a large tree reads only the event's paths**, and rescans at boot, after a restart, and on a lost-events flag: `mustscansubdirs`, `userdropped`, `kerneldropped`, or `rootchanged` (sent only with `watch_root: true`).
- **Work due at a set time checks the wall clock against a saved next-run time, on a short tick.** One long `Process.send_after` stands still while the Mac sleeps.
- **`mix hex.publish` needs the owner**: `mix hex.user auth` opens a browser, and the account's one-time code goes in as `HEX_OTP=<code> mix hex.publish --yes`.
