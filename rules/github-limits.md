---
paths:
  - '**/.github/**'
  - '**/hk.pkl'
  - '**/mise.toml'
---

# GitHub limits

- **A private repo spends no Actions minutes**: its workflows run on `workflow_dispatch` only, and its gate and release builds run on this machine. A public repo, or a private one in an org that pays for minutes, keeps its CI and required checks. A repo's own exception is in its AGENTS.md.
- **A private repo's PR lands through `floodgate add <owner>/<repo>#<n>`**, once reviewed. A red gate comes back as a comment on the PR: fix it, then add it again.
- **A private tool installs from a local build**, `mise run install`, never a release. A release is for a tool that another machine installs without building.
