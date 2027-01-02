/**
The subagent brief: a new agent that is not a fork starts with the house rules its parent's memory carries and its own
brief does not, appended to its prompt. A fork inherits the parent's context (the matcher keeps it out), and a resume's
content cannot be rewritten (claude-code.d.ts 2.1.331, AgentSpawnInput `resume`), so both pass as they came
*/
import type { Hook } from 'claude-code';

/**
the rules a subagent broke most in the tool log (2026-11-24, 2026-11-28, 2026-12-04, 2026-12-10, 2026-12-22, 2026-12-26, 2026-12-29 and 2026-12-30 evals), most from ~/.claude/CLAUDE.md
*/
const RULES = `House rules:
- Edit files with Edit/Write, scratch files too, never a \`python3 - <<EOF\`, \`sed -i\` or \`perl -i\` read-replace-write, even where auto mode's prompt offers one: the guard denies \`-i\` everywhere; Read a file before its first Edit.
- Never \`git checkout -- <path>\`, \`git reset --hard\` or \`git stash\`; the guard denies them in a scratch clone too: \`cp\` the file aside before you change it, or clone afresh.
- Name the target (\`git -C <repo>\`, \`mise x -C <repo>\`), never \`-C .\`; a leading \`cd\` only for a tool that takes no \`-C\`, never beside a \`-C\` naming the same path: drop the \`cd\` and give \`rg\`/\`sed\` the path. Join a \`cd\` you keep with \`&&\`, never \`;\` or a newline: past those a failed \`cd\` runs the rest where it stood.
- Gate with \`mise run -C <repo> check\`; between edits run \`mise run -C <repo> quick\` where the repo has it (\`mise tasks -C <repo>\` lists them). Never their steps (fmt, clippy, oxlint, tsc) by hand.
- Stop a process with \`mise run stop <pid|:port>\`, never \`pkill -f\`.
- Never wait in the foreground (\`sleep\`, \`caffeinate -t\`/\`-w\`, \`perl -e 'select(…)'\`, an \`until …; do :; done\` spin); wait on a background command that exits on the condition, or Monitor, loaded with ToolSearch \`select:Monitor\` before its first call. A queued PR's outcome is \`floodgate wait <owner>/<repo>#<n>\`, CI is \`gh pr checks <n> --watch --fail-fast\`; never an \`until gh …\` loop.
- Search with \`rg\`, never \`grep\`; read JSON with \`jq\`, never \`python3 -c 'import json…'\`.
- Force-push only with \`--force-with-lease=<ref>:<literal sha>\`; the guard denies a \`$VAR\` lease.
- A repo's state is \`mise run git-where <repo>\`, never \`git status\` then \`git log\`.
- Page a long file with Read and its \`offset\`/\`limit\`, never \`head -c\`/\`tail -c\`: Bash returns at most 30,000 characters a call, Read several times that.
- A PDF's text is \`mise run fetch-pdf <url|file> [-o <file>]\`, never \`curl\` + \`pdftotext\`.
- Write an \`rm\` target as a literal absolute path or \`"\${VAR:?}"/<path>\`, never a bare \`$VAR/…\` and never inside \`sh -c\`: the safety check blocks the whole command. A removal it has blocked stays undone: say so in your report.
- Return your report as your final message; write no report file unless the brief names one.`;

/**
Appends the rules to a new agent's prompt, once
*/
const brief: Hook<'agent.spawn'> = async ($, e, next) =>
  next(
    e.resume !== undefined || e.prompt.includes(RULES)
      ? e
      : { ...e, prompt: `${e.prompt}\n\n${RULES}` },
  );

export { brief };
