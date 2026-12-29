#!/usr/bin/env bun
// The gate: the chart data against the source, fmt check, lint, tsc at the root, in the mod and in show, the unit
// tests, ab's, gigawalk's, kanon's, line-walk's and show's tests each under its bunfig.toml's 100 % coverage threshold, validate and the mod's tests, run at once, one a core;
// each step's output is printed only when it fails, and the exit code is 1 when any did. A `bun test` step's test past
// 5 s fails it on a quiet machine, and past 30 s on any (slow.ts). The mod's tsc needs the
// declarations the engine writes into the mod's `.claude-plugin/types/` when an interactive session loads it (no command
// writes them), so a checkout no session has loaded, CI's among them, skips it and says so. validate is not `--strict`:
// its warnings (no icon) do not fail the gate.
import { pick } from './pick';
import type { Machine } from './slow';
import { run } from './step';

// a gate inside a gate is a step that resolved to the `test` script: it froze the machine twice
const { GATE } = Bun.env;
if (GATE !== undefined && GATE !== '') {
  console.error('gate: refusing to run inside itself: `bun --cwd <dir> test` is `bun run test`');
  process.exit(1);
}

// `--quick <path>...`, the loop between edits: the steps pick.ts takes for the folders those paths are or lie in
const fs = process.getBuiltinModule('node:fs');
const paths = process.getBuiltinModule('node:path');
const [mode, ...given] = Bun.argv.slice(2);
const isQuick = mode === '--quick';
const bad = given.find((path) => {
  const inside = paths.relative('.', path);
  return inside === '' || inside.startsWith('..') || !fs.existsSync(path);
});
if (bad !== undefined || (!isQuick && mode !== undefined)) {
  console.error(
    `gate: ${bad ?? mode} is not a path inside this repo: mise run quick [path]..., or mise run check for all of it`,
  );
  process.exit(2);
}
const folders = given.map((path) =>
  // a file at the root is in `.`
  paths.normalize(
    paths.relative('.', fs.statSync(path).isDirectory() ? path : paths.dirname(path)),
  ),
);
const TESTS = new Bun.Glob('**/*.test.ts');
const hasTests = (folder: string): boolean =>
  /^(?:\.mise\/tasks|scripts|skills)(?:\/|$)/u.test(folder) &&
  [...TESTS.scanSync({ cwd: folder })].length > 0;

const cores = navigator.hardwareConcurrency;
// line-walk's test files are shared by a quarter of the cores, two at least, as on CI's three, and four at most: more gain nothing, since every core waits on macOS starting the tests' processes ⁅measured 2026-12-25 · 16 cores: 86 s in two, 47 s in four, 46 s in eight⁆
const PAIR = 2;
const FOUR = 4;
const shared = Math.max(PAIR, Math.min(FOUR, Math.floor(cores / FOUR)));
const LINE_WALK = [
  'bun',
  'test',
  '--coverage',
  `--parallel=${shared}`,
  // proofs.test.ts's ten at once starve the tests beside them, 4.6 s of their 5, and end no sooner ⁅measured 2026-12-25⁆
  '--max-concurrency=2',
  '--cwd',
  'skills/line-walk',
];
const STEPS: Record<string, string[]> = {
  // `test` leads in ab, gigawalk, kanon, line-walk and show: `bun --cwd <dir> test` runs the `test` script, this gate,
  // forking without end
  'ab': ['bun', 'test', '--coverage', '--cwd', 'skills/ab'],
  'docs': ['bun', 'scripts/charts.ts'],
  'fmt': ['bun', 'fmt', '--check'],
  'gigawalk': ['bun', 'test', '--coverage', '--cwd', 'skills/gigawalk'],
  'kanon': ['bun', 'test', '--coverage', '--cwd', 'skills/kanon'],
  'lint': ['bun', '--bun', 'oxlint'],
  'show': ['bun', 'test', '--coverage', '--cwd', 'skills/show'],
  // every commit is a day's `sync: MM/DD/YY`: a merged PR's own subjects fail the gate, so floodgate bounces it. grep,
  // not rg: a missing command reads as no bad subject under the `!`, and CI's image has no rg
  'subjects': [
    'sh',
    '-c',
    `! git log --format=%s HEAD | grep -Evx 'sync: [0-9]{2}/[0-9]{2}/[0-9]{2}'`,
  ],
  'test': ['claude', 'plugin', 'test', 'plugins/subether'],
  'tsc': ['bunx', 'tsc', '-p', '.'],
  'tsc:mod': ['bunx', 'tsc', '-p', 'plugins/subether'],
  'tsc:show': ['bunx', 'tsc', '-p', 'skills/show'],
  'unit': [
    'bun',
    'test',
    '--path-ignore-patterns=skills/ab/**',
    '--path-ignore-patterns=skills/gigawalk/**',
    '--path-ignore-patterns=skills/kanon/**',
    '--path-ignore-patterns=skills/line-walk/**',
    '--path-ignore-patterns=skills/show/**',
    './.mise/tasks',
    './scripts',
    './skills',
  ],
  'validate': ['claude', 'plugin', 'validate', 'plugins/subether'],
};

const os = process.getBuiltinModule('node:os');
const HARD_MS = 30_000;
const RECORD_BYTES = 1_048_576;
const SAMPLE_MS = 1000;
const SOFT_MS = 5000;
const machine: Machine = {
  cores,
  env: Bun.env,
  limits: { hardMs: HARD_MS, recordBytes: RECORD_BYTES, sampleMs: SAMPLE_MS, softMs: SOFT_MS },
  // the gate alone does not push it past 16 cores: a run's 136 s of CPU are some 3 threads running over a minute ⁅measured 2026-12-24 · `mise run check` under `time`, on a busy machine⁆
  load: () => os.loadavg()[0] ?? 0,
  // every test in them sets a longer limit of its own, which bun holds it to: pty's waits out its script's own deadlines, 12 s on 0.5 s of CPU, and show's boots two daemons and a browser ⁅measured 2026-12-24⁆
  ownLimit: ['browser.test.ts', 'skills/dispatch/pty.test.ts'],
};
const isGreen = async (step: [string, string[]]): Promise<boolean> => {
  const { isOk, text } = await run(step, machine);
  console.log(text);
  return isOk;
};

const hasTypes = await Bun.file(
  'plugins/subether/.claude-plugin/types/claude-code/index.d.ts',
).exists();
if (!hasTypes) {
  console.log('– tsc:mod skipped: no engine-written types in this checkout');
}
const steps = Object.entries(STEPS).filter(([name]) => hasTypes || name !== 'tsc:mod');
// as many steps at once as the machine has cores, each core taking the next step as it frees: CI's three, given every step at once, starved tests that take a second here past their 5 s ⁅measured 2026-12-23⁆
const queue = (
  isQuick ? pick([...steps, ['line-walk', LINE_WALK]], folders, hasTests) : steps
).values();
const areRestGreen = async (): Promise<boolean> => {
  const { done, value } = queue.next();
  if (done === true) {
    return true;
  }
  const isOk = await isGreen(value);
  return (await areRestGreen()) && isOk;
};
// line-walk's processes hold a core each from the start, which take the next steps once it ends
const isLineWalkGreen = async (): Promise<boolean> => {
  const isOk = await isGreen(['line-walk', LINE_WALK]);
  const rest = await Promise.all(Array.from({ length: shared }, areRestGreen));
  return rest.every(Boolean) && isOk;
};
const others = Math.max(1, cores - shared);
const first = isQuick ? areRestGreen : isLineWalkGreen;
const results = await Promise.all([first(), ...Array.from({ length: others }, areRestGreen)]);
process.exitCode = results.every(Boolean) ? 0 : 1;
