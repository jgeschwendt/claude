---
paths:
  - '**/*.rs'
  - '**/Cargo.toml'
  - '**/clippy.toml'
---

# Rust

## Lints

- **Every crate carries `jgeschwendt/rust`'s `lints.toml` verbatim in its `Cargo.toml`, and its `clippy.toml` keys**; the `lints` binary there checks and syncs them. Everything is on: a drift hit is fixed in code, and an opt-out is one rule with its reason, never a blanket one.
- **Unsafe code is denied with a reason**; a crate that needs FFI gathers every unsafe block into one file named for the system it calls (`src/macos.rs`) behind safe wrappers, under one `#![expect(unsafe_code, reason = "…")]`. ⁅since 2026-12-26 · "should we shift to macos.rs"; was `src/sys.rs`⁆
- **Integration tests are one binary**: `tests/main.rs` with one `mod` per file, and `autotests = false`, so shared helpers compile once and `dead_code` and `single_call_fn` see every caller. Never add a helper just to give a lint a second caller.

## Shape

- **Rust meets another runtime at a CLI boundary, never a NIF.**
- **A declaration's comment is a `///` docblock.**
- **A Rust choice left to the owner is taught on a hud page**, with real before/after code from the repo in plain terms, then the choice.

## Async

- **Await an aborted tokio task before notifying its `Notify`**: `abort()` leaves its parked `notified()` waiter in place until the task is next polled, so an immediate `notify_one` wakes the dead waiter instead of storing a permit.
