// End-to-end checks on the runner against a scratch HOME: fake.ts stands in for `claude` and a pass-through stub for
// `run-loaded`, both on a scratch PATH, and each edit task works in a repository laid out bare, as grove's are. The
// runner runs in-process through `run`, its argv and io, so coverage reaches it; ab.ts, its entry, runs as `run-loaded`
// re-runs it.
import { expect, onTestFinished, test } from 'bun:test';
import { list, parse, string } from 'verax';
import { rowShape, specShape } from './rows';
import { run } from './run';
import { summarize } from './summary';

const ENTRY = `${import.meta.dir}/ab.ts`;
const FAKE = `${import.meta.dir}/fake.ts`;
const RUNS = 8;
const PROBES = 2;
// fake.ts's tokens: 10 input, 100 cache creation, 50 output, and 1000 cache read, 600 under the change
const TOTAL_A = 1160;
const TOTAL_B = 760;
const CUT = 0.15;
const LOOSER_CUT = 0.05;
const RISE = 0.1;
const QUALITY = { kind: 'quality', rise: RISE };
const OVER_LOAD_LIMIT = 31;
// a time limit in seconds, which binds the probes too, and a cap that the runs reaching it fill
const LIMIT = 3;
const CAP = 4;
// every fraction to a thousandth, and what makes its percentage of the thousandths
const THOUSAND = 1000;
const TENTH = 10;
// run-loaded's exit code when it runs nothing
const NOTHING_RAN = 75;
// the scratch repository's own worktrees: the bare root and main
const WORKTREES = 2;
const argvShape = list(string());
// arm B: today plus the change
const CHANGED = {
  args: ['--settings', '{dir}/MARK.json'],
  probe: { marker: 'MARK-SEEN', prompt: 'probe', tools: [] },
};

/**
the whole environment of the runner and of the rig's Git, so neither reads the machine's Git config: `root` as HOME, its
bin/ on PATH
*/
const isolated = (root: string): Record<string, string> => ({
  GIT_CONFIG_NOSYSTEM: '1',
  HOME: root,
  PATH: `${root}/bin:/usr/bin:/bin`,
});
/**
a scratch HOME with the stubs on its bin/ and a bare-layout repository at repo/main, removed as its test ends
*/
const rig = async (): Promise<string> => {
  const made = await Bun.$`mktemp -d`.text();
  const home = await Bun.$`realpath ${made.trim()}`.text();
  const root = home.trim();
  onTestFinished(async () => {
    await Bun.$`rm -rf ${root}`;
  });
  await Bun.write(`${root}/bin/claude`, `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" "$@"\n`);
  await Bun.write(
    `${root}/bin/run-loaded`,
    '#!/bin/sh\nwhile [ "$1" != -- ]; do shift; done\nshift\nexec "$@"\n',
  );
  await Bun.$`chmod 755 ${root}/bin/claude ${root}/bin/run-loaded`;
  await Bun.$`git init -q --bare ${root}/repo/bare && git -C ${root}/repo/bare worktree add -q --orphan ${root}/repo/main`.env(
    isolated(root),
  );
  await Bun.$`git -C ${root}/repo/main -c user.name=ab -c user.email=ab@example.invalid commit -q --allow-empty -m seed`.env(
    isolated(root),
  );
  return root;
};

const spec = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  arms: [{ args: [] }, CHANGED],
  name: 't',
  repeats: 1,
  rule: { cut: CUT, kind: 'tokens' },
  tasks: [
    { check: { jq: '.n == 3' }, id: 'q', prompt: 'answer {"n": 3}', tools: ['Read'] },
    {
      check: { run: ['test', '-s', '{wt}/edited'] },
      id: 'e',
      prompt: 'write {wt}/edited',
      repo: 'repo/main',
      tools: ['Read', 'Edit', 'Bash(git diff:*)'],
    },
  ],
  ...overrides,
});

/**
the runner on `argv` in-process, in `root`'s environment: exit code, stdout and stderr
*/
const invoke = async (root: string, argv: readonly string[]): Promise<[number, string, string]> => {
  const streams = { stderr: '', stdout: '' };
  const code = await run(argv, {
    env: isolated(root),
    stderr: {
      write: (text) => {
        streams.stderr += text;
      },
    },
    stdout: {
      write: (text) => {
        streams.stdout += text;
      },
    },
  });
  return [code, streams.stdout, streams.stderr];
};
/**
the runner on `spec` with `overrides`, written as `<out>.json` in `root`, into `out`, as `run-loaded` re-runs it
*/
const ab = async (
  root: string,
  overrides: Record<string, unknown> = {},
  out = 'out',
): Promise<[number, string, string]> => {
  const outPath = `${root}/${out}`;
  const specPath = `${outPath}.json`;
  await Bun.write(specPath, JSON.stringify(spec(overrides)));
  return invoke(root, [specPath, outPath, '--loaded']);
};
const jsonLines = async (path: string): Promise<unknown[]> => {
  const text = await Bun.file(path).text();
  return text
    .trim()
    .split('\n')
    .map((line): unknown => JSON.parse(line));
};
const calls = async (root: string): Promise<string[][]> => {
  const lines = await jsonLines(`${root}/calls`);
  return lines.map((line) => parse(line, argvShape));
};

test('measures both arms end to end, passes a real cut, isolates and cleans up', async () => {
  const root = await rig();
  const [code, stdout] = await ab(root, { repeats: 2 });
  expect(code).toBe(0);
  const lines = await jsonLines(`${root}/out/runs.jsonl`);
  const rows = lines.map((line) => parse(line, rowShape));
  expect(rows).toHaveLength(RUNS);
  const seen = rows.map((row) => [row.task, row.arm, row.total, row.success]);
  expect(seen).toContainEqual(['q', 'A', TOTAL_A, true]);
  expect(seen).toContainEqual(['e', 'B', TOTAL_B, true]);
  // tools as text: the fake uses Read before Bash, and toEqual on objects would not see that they are sorted
  const tallies = rows.map((row) => [row.toolErrors, JSON.stringify(row.tools)]);
  expect(tallies).toEqual(rows.map(() => [1, '{"Bash":1,"Read":1}']));
  // e's Bash is granted by a scoped rule, so only q's is stray
  expect(rows.map((row) => row.stray)).toEqual(rows.map((row) => Number(row.task === 'q')));
  expect(stdout).toContain('B vs A: total -34.5 %, turns -33.3 %');
  expect(stdout).toContain('verdict: PASS');
  expect(stdout).toContain('\nisolation: 4 tool uses outside --allowedTools, run or denied\n');
  const argvs = await calls(root);
  expect(argvs).toHaveLength(RUNS + PROBES);
  expect(argvs.some((argv) => argv.includes('--safe-mode'))).toBe(false);
  expect(argvs.every((argv) => argv.includes('opus'))).toBe(true);
  // the prompt is the one word after `--`
  expect(argvs.every((argv) => argv.slice(argv.indexOf('--') + 1).length === 1)).toBe(true);
  // no tools also drops the owner's MCP servers
  const toolless = argvs.filter((argv) => argv.includes('--tools'));
  expect(toolless.length).toBeGreaterThan(0);
  expect(toolless.every((argv) => argv.includes('--strict-mcp-config'))).toBe(true);
  // an arm's file argument resolves against the spec's directory, not the run's scratch cwd
  expect(argvs.some((argv) => argv.includes(`${root}/MARK.json`))).toBe(true);
  const sessions = new Set(argvs.map((argv) => argv[argv.indexOf('--session-id') + 1]));
  expect(sessions.size).toBe(RUNS + PROBES);
  // a file the run created is in its diff, not only edits to tracked ones
  expect(await Bun.file(`${root}/out/raw/e-B-1.diff`).text()).toContain('+++ b/edited');
  const worktrees = await Bun.$`git -C ${root}/repo/main worktree list`.env(isolated(root)).text();
  expect(worktrees.trim().split('\n')).toHaveLength(WORKTREES);
});

test('a rerun on the same out runs only its probes and the missing runs, and refuses a rule changed since', async () => {
  const root = await rig();
  const [first] = await ab(root);
  expect(first).toBe(0);
  const before = await calls(root);
  // as its owner starts it, without --loaded: the runner re-runs its entry under run-loaded
  const [again] = await invoke(root, [`${root}/out.json`, `${root}/out`]);
  expect(again).toBe(0);
  expect(await calls(root)).toHaveLength(before.length + PROBES);

  // a run without its row is missing, and the rerun fills it, from an empty scratch
  await Bun.file(`${root}/out/raw/q-B-1.row.json`).delete();
  // what a claude left by a killed batch still writes to is not the rerun's file
  await Bun.write(`${root}/out/raw/q-B-1.json`, 'orphan');
  await Bun.$`ln ${root}/out/raw/q-B-1.json ${root}/orphan`;
  const leftover = Bun.file(`${root}/out/scratch/q-B-1/leftover`);
  await leftover.write('of the run that failed');
  const [, filled] = await ab(root);
  expect(await leftover.exists()).toBe(false);
  expect(await calls(root)).toHaveLength(before.length + PROBES + PROBES + 1);
  expect(await jsonLines(`${root}/out/runs.jsonl`)).toHaveLength(before.length - PROBES);
  expect(filled).toContain('verdict: PASS');
  expect(await Bun.file(`${root}/orphan`).text()).toBe('orphan');

  // the rule is pinned before data
  const [edited, , error] = await ab(root, { rule: { cut: LOOSER_CUT, kind: 'tokens' } });
  expect(edited).toBe(1);
  expect(error).toContain('differs from the spec pinned');
});

test('a batch is declared to run-loaded, whose own exit code comes through when it runs nothing', async () => {
  const root = await rig();
  const stub = `#!/bin/sh\necho "$*" >"$HOME/loaded"\nexit ${NOTHING_RAN}\n`;
  await Bun.write(`${root}/bin/run-loaded`, stub);
  await Bun.write(`${root}/out.json`, JSON.stringify(spec()));
  const [code] = await invoke(root, [`${root}/out.json`, `${root}/out`]);
  expect(code).toBe(NOTHING_RAN);
  expect(await Bun.file(`${root}/loaded`).text()).toBe(
    '--reason ab: t --for 30 -- ' +
      `${process.execPath} ${ENTRY} ${root}/out.json ${root}/out --loaded\n`,
  );
  expect(await Bun.file(`${root}/calls`).exists()).toBe(false);
});

test('a quality rule fails when B does not raise success, and B runs on its own model', async () => {
  const root = await rig();
  const arms = [{ args: [] }, { ...CHANGED, model: 'sonnet' }];
  const [code, stdout] = await ab(root, { arms, rule: QUALITY });
  expect(code).toBe(0);
  expect(stdout).toContain(
    'rule: B raises success with mean total tokens per task at most 10 % higher',
  );
  expect(stdout).toContain('verdict: FAIL');
  const argvs = await calls(root);
  expect(argvs.map((argv) => argv[argv.indexOf('--model') + 1])).toEqual(
    argvs.map((argv) => (argv.some((word) => word.includes('MARK')) ? 'sonnet' : 'opus')),
  );
});

/**
one task whose check passes only in a worktree of arm `side`'s runs, so it fails in the unedited one
*/
const passesUnder = (side: string): Record<string, unknown>[] => [
  {
    check: { run: ['expr', '{wt}', ':', `.*-${side}-`] },
    id: 's',
    prompt: 'p',
    repo: 'repo/main',
    tools: ['Read'],
  },
];
test('success decides both rules: a token cut that loses it fails, a rise in it passes', async () => {
  const root = await rig();
  const [, lost] = await ab(root, { tasks: passesUnder('A') }, 'lost');
  expect(lost).toContain('B vs A: total -34.5 %');
  expect(lost).toContain('success 100 % → 0 %');
  expect(lost).toContain('verdict: FAIL');
  const [, raised] = await ab(root, { rule: QUALITY, tasks: passesUnder('B') }, 'raised');
  expect(raised).toContain('success 0 % → 100 %');
  expect(raised).toContain('verdict: PASS');
});

test('a run that fails, or whose claude or check outlasts the time limit, has no result and leaves the verdict incomplete, and one past the cap waits', async () => {
  const root = await rig();
  const tasks = [
    { check: { jq: 'true' }, id: 'h', prompt: 'hang', tools: ['Read'] },
    { check: { run: ['sh', '-c', 'exec sleep 15'] }, id: 'c', prompt: 'p', tools: ['Read'] },
    { check: { jq: 'true' }, id: 'x', prompt: 'fail', tools: ['Read'] },
  ];
  const [code, stdout, stderr] = await ab(root, { concurrency: CAP, tasks, timeout: LIMIT });
  expect(code).toBe(1);
  expect(stderr).toContain('x-A-1: claude exited 1 with no result: fake: asked to fail');
  expect(stderr).toContain('h-A-1: claude was ended by the time limit of 3 s, exit 143');
  expect(stderr).toContain('c-A-1: its check was ended by the time limit of 3 s, exit 143');
  // the hangs and the checks fill the cap, so an x starts, and fails, only once one of them has timed out
  expect(stderr).toMatch(/^✘ Error: [ch]-/u);
  expect(stdout).toContain('verdict: INCOMPLETE: 6 of 6 runs have no result');
});

test('a child claude leaves holding its output open does not keep the run waiting', async () => {
  const root = await rig();
  const released = `${root}/released`;
  const tasks = [
    { check: { jq: 'true' }, id: 'd', prompt: `leave ${released}`, tools: ['Read'] },
    { check: { run: ['sh', '-c', 'sleep 6 &'] }, id: 'group/k', prompt: 'p', tools: ['Read'] },
  ];
  await ab(root, { tasks });
  expect(await jsonLines(`${root}/out/runs.jsonl`)).toHaveLength(tasks.length * 2);
  expect(await Bun.file(released).exists()).toBe(false);
});

test('a run whose diff cannot be kept leaves no row, so a rerun does not skip it', async () => {
  const root = await rig();
  await Bun.write(`${root}/out/raw/q-A-1.diff/in-the-way`, '');
  const [code, stdout] = await ab(root);
  expect(code).toBe(1);
  expect(stdout).toContain('verdict: INCOMPLETE: 1 of 4 runs have no result');
  expect(await Bun.file(`${root}/out/raw/q-A-1.row.json`).exists()).toBe(false);
});

/**
the summary of a batch under `rule` with no runs
*/
const summaryOf = (rule: Record<string, unknown>): string =>
  summarize({ planned: 0, rows: [], spec: parse(spec({ rule }), specShape) });
test("the rule's fraction prints exactly, without float noise", () => {
  for (let thousandths = 0; thousandths <= THOUSAND; thousandths += 1) {
    const fraction = thousandths / THOUSAND;
    const shown = `${thousandths / TENTH} %`;
    expect(summaryOf({ cut: fraction, kind: 'tokens' })).toContain(`by at least ${shown} with`);
    expect(summaryOf({ kind: 'quality', rise: fraction })).toContain(`at most ${shown} higher`);
  }
});

test('a run claude reports as an error is a failed result, its check not run', async () => {
  const root = await rig();
  // the answer would pass the check
  const tasks = [{ check: { jq: '.n == 3' }, id: 'r', prompt: 'error {"n": 3}', tools: ['Read'] }];
  const [code, stdout] = await ab(root, { rule: QUALITY, tasks });
  expect(code).toBe(0);
  const failed = { isError: true, success: false };
  expect(await jsonLines(`${root}/out/runs.jsonl`)).toMatchObject([failed, failed]);
  expect(await Bun.file(`${root}/out/raw/r-A-1.check`).exists()).toBe(false);
  expect(stdout).toContain('verdict: FAIL');
});

test('a run with no transcript fails, a failed check is still a result, and a worktree that outlives its run is reported', async () => {
  const root = await rig();
  const tasks = [
    { check: { jq: 'true' }, id: 'u', prompt: 'untraced', tools: ['Read'] },
    { check: { run: ['false'] }, id: 'l', prompt: 'lock {wt}', repo: 'repo/main', tools: [] },
  ];
  const [code, stdout, stderr] = await ab(root, { tasks });
  expect(code).toBe(1);
  expect(stderr).toContain('u-A-1: no transcript');
  expect(stderr).toContain(
    `ab: worktree ${root}/out/wt/l-B-1 of ${root}/repo/main was not removed`,
  );
  expect(stdout).toContain(`✘ l-A-1 ${TOTAL_A}`);
  expect(stdout).toContain('verdict: INCOMPLETE: 2 of 4 runs have no result');
});

test('the spec SKILL.md prints and the worked example are ones the runner accepts', async () => {
  const skill = await Bun.file(`${import.meta.dir}/SKILL.md`).text();
  const printed = /```json\n(?<json>.*?)```/su.exec(skill)?.groups?.['json'] ?? '';
  const example = await Bun.file(`${import.meta.dir}/examples/bones/spec.json`).text();
  expect(() => parse(JSON.parse(printed), specShape)).not.toThrow();
  expect(() => parse(JSON.parse(example), specShape)).not.toThrow();
});

test('refuses an invalid call or spec, and a batch whose change or checks prove nothing', async () => {
  const root = await rig();
  const refused = async (
    cases: [Record<string, unknown>, string][],
    out: string,
  ): Promise<void> => {
    await Promise.all(
      cases.map(async ([overrides, reason], index) => {
        const [code, , stderr] = await ab(root, overrides, `${out}${index}`);
        expect(stderr).toContain(reason);
        expect(code).toBe(1);
      }),
    );
  };
  // a call or a spec that is wrong as written is refused before any model call
  await expect(ab(root, { minutes: OVER_LOAD_LIMIT }, 'over')).rejects.toThrow(
    'run-loaded refuses more',
  );
  await expect(ab(root, { repeat: 2 }, 'typo')).rejects.toThrow('repeat: Unknown field');
  await expect(ab(root, { tasks: [] }, 'none')).rejects.toThrow('at least one task');
  // B's probe runs under both arms, so one on A would never run
  await expect(ab(root, { arms: [CHANGED, CHANGED] }, 'probed')).rejects.toThrow(
    'arms.0.probe: Unknown field',
  );
  const task = { check: { jq: 'true' }, id: 'twin', prompt: 'p', tools: ['Read'] };
  await refused(
    [
      [{ arms: [{ args: ['--safe-mode'] }, CHANGED] }, '--safe-mode drops --settings hooks'],
      [{ arms: [{ args: [] }, { args: CHANGED.args }] }, 'arm B needs a probe'],
      [{ tasks: [task, { ...task, id: 'Twin' }] }, 'two tasks have the id twin'],
    ],
    'written',
  );
  const usage: [number, string, string] = [1, '', 'ab: usage: ab.ts <spec.json> <out>\n'];
  expect(await invoke(root, [])).toEqual(usage);
  expect(await invoke(root, [`${root}/typo.json`, `${root}/typo`, '--load'])).toEqual(usage);
  expect(await Bun.file(`${root}/calls`).exists()).toBe(false);

  const failing = { marker: 'MARK-SEEN', prompt: 'error {}', tools: [] };
  const cases: [Record<string, unknown>, string][] = [
    [{ arms: [{ args: [] }, { ...CHANGED, args: [] }] }, 'marker "MARK-SEEN" missing under B'],
    [{ arms: [{ args: CHANGED.args }, CHANGED] }, 'marker "MARK-SEEN" shows under A'],
    [
      { arms: [{ args: [] }, { ...CHANGED, probe: failing }] },
      'probe-B: claude reported an error: ```json',
    ],
    [
      { tasks: [{ check: { run: ['true'] }, id: 'e', prompt: 'p', repo: 'repo/main', tools: [] }] },
      'task e: its check passes on unedited code',
    ],
    [
      { tasks: [{ check: { run: ['false'] }, id: 'n', prompt: 'p', repo: 'nope', tools: [] }] },
      'worktree add',
    ],
  ];
  await refused(cases, 'out');
  expect(await Bun.$`find ${root} -name '*.row.json'`.text()).toBe('');
});
