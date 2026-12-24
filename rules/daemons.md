---
paths:
  - '**/*.{ex,exs,rs,swift,ts}'
  - '**/*.plist'
---

# Daemons

Every long-running process of ours (`grove serve`, `sandman serve`) meets each line: new from its first release, old when next touched. ⁅since 2026-11-11 · "i want to make grove and sandman run the best deamon we can"⁆

- **Disk is the truth, memory a cache.** A kill loses nothing a cold boot cannot re-derive; restart is the tested recovery path.
- **Every stop signal drains.** SIGTERM, SIGINT and SIGHUP: stop accepting, reply, finish or abandon in-flight work within a budget under launchd's kill timeout, kill owned children, log one exit line, exit 0. launchd and upgrades stop with SIGTERM, so an unhandled one loses data.
- **launchd owns the process**, with KeepAlive and RunAtLoad, labelled `dev.gigantic.<project>[.<job>]`, never `io.jlg.*` ⁅since 2026-12-24 · docs-server: "don't use io.jlg - dev.gigantic.docs"⁆, but for the `claude` repo's own jobs, `io.jlg.<job>` ⁅since 2026-12-24 · "change dev.gigantic.claude-docs to io.jlg.claude-docs"⁆. A label change ships its migration (bootout the old label, remove its plist). A job whose `launchctl print` shows `managed LWCR` swaps by `bootout`, then `bootstrap` once `print` fails (launchd pushes no event for a finished bootout: a named break of **Push, never poll**): never `kickstart -k`, which keeps the launch constraint and can strand it in spawn failed, exit 78, nor a drain raced against KeepAlive's respawn.
- **The CLI works with the daemon down**, or says plainly it is down.
- **One instance, by lock**: an exclusive `flock` held for life. A pid file is a hint, checked against the process's identity before any signal.
- **Local transport is a unix socket** in a 0700 directory the daemon creates and owner-checks; loopback TCP only for a surface a browser must reach, with Host and Origin checks.
- **Health tells the truth**: it carries the version and reports booting until state is derived, degraded while a dependency fails, stopping during the drain. A client on another version says so in one line and names the fix.
- **Errors are typed codes**, never matched by message text. A client retries only what provably was not sent; any other non-read-only failure returns "outcome unknown".
- **Owned children run in their own process group** and die with the daemon.
- **The daemon owns its log**: size-capped rotation, a start line with version and pid, an exit line with its reason, a panic hook that logs first. A death that leaves no line is a bug.
- **The lifecycle is tested end to end** against the built binary: start, a second instance refused, SIGTERM drains, stale files after a kill recovered, a version mismatch reported.
