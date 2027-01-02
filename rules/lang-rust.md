---
paths:
  - '**/*.rs'
  - '**/Cargo.toml'
  - '**/clippy.toml'
---

# Rust

- **A new repo starts from the lint tables in `gigantic-code/tools`' root `Cargo.toml` and its `clippy.toml`**, and owns its copy from then on. A hit is fixed in the code, never by a helper that only feeds the lint; an opt-out is one lint with its reason.
- **Unsafe code lives in one file named for the system it calls** (`src/macos.rs`), behind safe wrappers, under one `#![expect(unsafe_code, reason = "…")]`; the crate's `forbid` becomes `deny`, with its reason.
- **A declaration's comment is a `///` docblock**, a private one's too.
- **Two or more integration test files are one binary**: `tests/main.rs` with a `mod` per file, and `autotests = false`, so helpers compile once and the lints see every caller.
- **A test of closed output writes to a socket shut for writing, never a pipe with its reader dropped**: on macOS another test's child can inherit the reader, and the write succeeds.
- **Elixir runs our Rust as a separate program**, never loaded into its own process (a NIF).
- **A scratch `CARGO_HOME` or `RUSTUP_HOME` under mise needs a scratch `HOME` and `MISE_DATA_DIR` too**, or mise re-points the toolchain for every session on the machine.
