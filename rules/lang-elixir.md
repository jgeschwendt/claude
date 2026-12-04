---
paths:
  - '**/*.{ex,exs}'
---

# Elixir

## Layout

- **A helper lives near the family it serves**, after its caller's whole clause group (splitting the group draws the compiler's warning), never every `defp` at the bottom.
- **A wrap-only function delegates to `do_<name>`**: when it only adds setup or teardown (a tmp file, a telemetry span, `after` cleanup), the logic lives in the private.

## Runtime

- **A reader a filesystem watcher wakes costs O(what changed), never O(the tree).** It reads only the event's paths; a full scan is for boot, a restarted stream and the dropped-event flags (`mustscansubdirs`, `userdropped`, `kerneldropped`, `rootchanged` on macOS), and an age sweep runs on its own slow timer. bifrost's `Usage` rescan grew to a 0.7–1.2 s CPU burst per transcript write at 2,507 transcripts. ⁅since 2026-11-27 · "why didn't we build efficient like this to start?"⁆
- **Scheduled work on a laptop runs off a wall-clock heartbeat, never one long `Process.send_after`.** macOS sleep stalls the monotonic clock, so the timer never advances and one overdue tick fires on wake: a 13-minute cadence ran once a day for two weeks. Compare UTC now with a persisted next-run time on a short heartbeat; `caffeinate -i` does not stop lid sleep, so work that must tick belongs on an always-on host.
- **Swoosh SMTP with `verify_peer` needs `customize_hostname_check`**: `tls_options: [verify: :verify_peer, customize_hostname_check: [match_fun: :public_key.pkix_verify_hostname_match_fun(:https)]]`. Without it the send returns in ~100 ms and no mail arrives; a real send takes ~0.5 s. Port 465 is implicit SSL, else STARTTLS; disabling verification is never the fix.
- **`mix hex.publish` runs in a real terminal**, never a background shell: auth is an OAuth device flow (`mix hex.user auth`), `api:write` needs account 2FA (without it the token is silently read-only), and every write prompts for a TOTP. ⁅verified 2026-08-02 · pty publish⁆
