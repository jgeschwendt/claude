---
name: taxonomy
description: Information architecture — where things live and what they are called. Load before deciding how anything is grouped, named or laid out for others to find things in — a directory or repo layout, a database or content schema, API resource shapes, docs or knowledge-base structure, navigation and menus, a taxonomy or tag set, an agent's memory or skill layout — and whenever a layout "feels wrong" or a thing needs a name. A playbook with a problem → structure guide. Not for how work moves, ends or is judged (kanōn), nor for visual layout or CSS.
---

# Taxonomy

$ARGUMENTS

`references/playbook.md` holds the structures, in 18 sections. Never read it whole: read its decision guide, §17, then only the sections that names.

```sh
rg -n '^## §' "${CLAUDE_SKILL_DIR}/references/playbook.md"   # every section and its line; Read from there
```

When you propose a layout, name the structure and its section, so the choice can be argued with.

These hold even when the playbook stays closed:

- **One organizing principle per level.** A list that mixes "by topic" with "by audience" is the commonest defect; a hybrid works only when its layers are visibly separate.
- **Meaning before arrangement**: agree what the terms mean, and label with the words users type, not the internal ones.
- **Partition by lifecycle first**: immutable from derived, config from cache from state. What one consumer takes whole, as a process handed one directory, stays one subtree; lifecycle sorts only the levels above it. ⁅since 2026-12-16 · bifrost state dir: "do you agree with the skill? or do we need to ammend there?" → amend⁆
- **Unsure of the model, use metadata and facets, not a tree**: a hierarchy is the expensive commitment.
- **Scale decides the way in**: in a project people navigate, so the tree is the interface; over thousands of items they search, so metadata is.
- **A layout others have built on is costly to reverse**: decide the migration before starting it, and call the new one a guess until someone who did not make it has found things in it.
