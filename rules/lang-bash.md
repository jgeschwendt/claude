---
paths:
  - '**/*.{bash,sh}'
  - '**/{.mise,mise}/tasks/**'
---

# Shell

- **macOS's `sh` and `bash` are 3.2**: no associative arrays, `mapfile`, `${v,,}`, `wait -n`, `&>>` or `$EPOCHSECONDS`, and a `case` inside `$( )` needs `(pattern)`. Run the script under `/bin/bash` and read its stderr.
- **`set -eu`, plus `-o pipefail` under a bash shebang** (Linux's `sh` refuses it), each expected failure guarded (`|| true`). A script that must outlive a partial failure, such as a hook, drops `-e`.
- **An empty array under `set -u` is an error in 3.2**: `${a[@]+"${a[@]}"}`.
- **`LC_ALL=C` wherever a glob or `case` has a range**: in UTF-8, `[a-z]` also matches capitals.
