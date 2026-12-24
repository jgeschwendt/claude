#!/usr/bin/env bun
// The gate: the chart data against the source, fmt check, lint, tsc at the root, in the mod and in show, the unit
// tests, ab's, line-walk's and show's tests each under its bunfig.toml's 100 % coverage threshold, validate and the mod's tests, run at once, one a core;
// each step's output is printed only when it fails, and the exit code is 1 when any did. A `bun test` step's test past
// 5 s fails it on a quiet machine, and past 30 s on any (slow.ts). The mod's tsc needs the
// declarations the engine writes into the mod's `.claude-plugin/types/` when an interactive session loads it (no command
// writes them), so a checkout no session has loaded, CI's among them, skips it and says so. validate is not `--strict`:
// its warnings (no icon) do not fail the gate.
import type { Machine } from './slow';
import { run } from './step';

// a gate inside a gate is a step that resolved to the `test` script: it froze the machine twice
const { GATE } = Bun.env;
if (GATE !== undefined && GATE !== '') {
  console.error('gate: refusing to run inside itself: `bun --cwd <dir> test` is `bun run test`');
  process.exit(1);
}

// its test files shared by two processes, no more: CI has three cores ⁅measured 2026-12-23 · 55 s in one process, 36 s in two⁆
const LINE_WALK = ['bun', 'test', '--coverage', '--parallel=2', '--cwd', 'skills/line-walk'];
const STEPS: Record<string, string[]> = {
  // `test` leads in ab, line-walk and show: `bun --cwd <dir> test` runs the `test` script, this gate, forking without
  // end
  'ab': ['bun', 'test', '--coverage', '--cwd', 'skills/ab'],
  'docs': ['bun', 'scripts/charts.ts'],
  'fmt': ['bun', 'fmt', '--check'],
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
  cores: navigator.hardwareConcurrency,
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
const queue = steps.values();
const areRestGreen = async (): Promise<boolean> => {
  const { done, value } = queue.next();
  if (done === true) {
    return true;
  }
  const isOk = await isGreen(value);
  return (await areRestGreen()) && isOk;
};
// line-walk's two processes hold two of the cores from the start, which take the next steps once it ends
const isPairGreen = async (): Promise<boolean> => {
  const isOk = await isGreen(['line-walk', LINE_WALK]);
  const rest = await Promise.all([areRestGreen(), areRestGreen()]);
  return rest.every(Boolean) && isOk;
};
const others = Math.max(1, navigator.hardwareConcurrency - 2);
const results = await Promise.all([isPairGreen(), ...Array.from({ length: others }, areRestGreen)]);
process.exitCode = results.every(Boolean) ? 0 : 1;
