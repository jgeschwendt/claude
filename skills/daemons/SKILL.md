---
name: daemons
description: How a long-running process of ours is built, launched, stopped and tested. Load before designing, writing, reviewing or debugging a daemon, server, watcher or launchd job - its plist, lock, socket, signals, health, log or restart - and before swapping or relabelling one.
---

# Daemons

- **launchd owns it**: KeepAlive and RunAtLoad, labelled `dev.gigantic.<project>[.<job>]`. A new label removes the old job.
- **Swap it by `bootout`, then `bootstrap` once `launchctl print` fails**, never `kickstart -k`, which can strand a `managed LWCR` job in spawn failed.
- **Every stop signal drains**: on SIGTERM, SIGINT or SIGHUP it takes no more work, finishes or abandons what it has before launchd's kill, stops its children and exits 0.
- **One instance, by an exclusive `flock` held for life**; a pid file is only a hint.
- **It listens on a unix socket** in a 0700 directory it owns; on loopback TCP only for a browser, with Host and Origin checked.
- **Health tells the truth**: its version, and whether it is booting, degraded or stopping. Its CLI says plainly when it is down or on another version, and names the fix.
- **Errors are typed codes.** A client retries only what provably was not sent; anything else is "outcome unknown".
- **Its log explains every death**: a start line with version and pid, an exit line with the reason, a panic included.
- **Its lifecycle is tested against the built binary**: a second instance refused, a drain, recovery after a kill, a version mismatch.
