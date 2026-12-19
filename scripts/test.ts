#!/usr/bin/env bun
// The gate: the chart data against the source, fmt check, lint, tsc at the root, in the mod and in show, the unit
// tests, ab's, line-walk's and show's tests each under its bunfig.toml's 100 % coverage threshold, validate and the mod's tests, run at once;
// each step's output is printed only when it fails, and the exit code is 1 when any did. The mod's tsc needs the
// declarations the engine writes into the mod's `.claude-plugin/types/` when an interactive session loads it (no command
// writes them), so a checkout no session has loaded, CI's among them, skips it and says so. validate is not `--strict`:
// its warnings (no icon) do not fail the gate.
// a gate inside a gate is a step that resolved to the `test` script: it froze the machine twice
const { GATE } = Bun.env;
if (GATE !== undefined && GATE !== '') {
  console.error('gate: refusing to run inside itself: `bun --cwd <dir> test` is `bun run test`');
  process.exit(1);
}

const STEPS: Record<string, string[]> = {
  // `test` leads in ab, line-walk and show: `bun --cwd <dir> test` runs the `test` script, this gate, forking without
  // end
  'ab': ['bun', 'test', '--coverage', '--cwd', 'skills/ab'],
  'docs': ['bun', 'scripts/charts.ts'],
  'fmt': ['bun', 'fmt', '--check'],
  'line-walk': ['bun', 'test', '--coverage', '--cwd', 'skills/line-walk'],
  'lint': ['bun', '--bun', 'oxlint'],
  'show': ['bun', 'test', '--coverage', '--cwd', 'skills/show'],
  // every commit is a day's `sync: MM/DD/YY`: a merged PR's own subjects fail the gate, so floodgate bounces it
  'subjects': [
    'sh',
    '-c',
    `! git log --format=%s HEAD | rg -vx 'sync: [0-9]{2}/[0-9]{2}/[0-9]{2}'`,
  ],
  'test': ['claude', 'plugin', 'test', 'plugins/subether'],
  'tsc': ['bunx', 'tsc', '-p', '.'],
  'tsc:mod': ['bunx', 'tsc', '-p', 'plugins/subether'],
  'tsc:show': ['bunx', 'tsc', '-p', 'skills/show'],
  'unit': [
    'bun',
    'test',
    '--path-ignore-patterns=skills/ab/**',
    '--path-ignore-patterns=skills/line-walk/**',
    '--path-ignore-patterns=skills/show/**',
    './.mise/tasks',
    './skills',
  ],
  'validate': ['claude', 'plugin', 'validate', 'plugins/subether'],
  'validate:monitor': ['claude', 'plugin', 'validate', 'plugins/monitor'],
};

const isGreen = async ([name, argv]: [string, string[]]): Promise<boolean> => {
  const step = Bun.spawn(argv, { env: { ...Bun.env, GATE: '1' }, stderr: 'pipe', stdout: 'pipe' });
  const [stdout, stderr, code] = await Promise.all([
    step.stdout.text(),
    step.stderr.text(),
    step.exited,
  ]);
  const isOk = code === 0;
  console.log(isOk ? `✔ ${name}` : `✘ ${name}\n${`${stdout}${stderr}`.trimEnd()}`);
  return isOk;
};

const hasTypes = await Bun.file(
  'plugins/subether/.claude-plugin/types/claude-code/index.d.ts',
).exists();
if (!hasTypes) {
  console.log('– tsc:mod skipped: no engine-written types in this checkout');
}
const steps = Object.entries(STEPS).filter(([name]) => hasTypes || name !== 'tsc:mod');
const results = await Promise.all(steps.map(async (step) => isGreen(step)));
process.exitCode = results.every(Boolean) ? 0 : 1;
