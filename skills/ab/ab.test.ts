// End-to-end checks on ab.ts against a scratch HOME: fake.ts stands in for `claude` and a pass-through stub for
// `run-loaded`, both on a scratch PATH, and each edit task works in a repository laid out bare, as grove's are.
import { expect, test } from 'bun:test';
import { boolean, int, list, parse, record, string } from 'verax';
import { loose } from '#loose';

const SCRIPT = `${import.meta.dir}/ab.ts`;
const FAKE = `${import.meta.dir}/fake.ts`;
const RUNS = 8;
const PROBES = 2;
// fake.ts's tokens: 10 input, 100 cache creation, 50 output, and 1000 cache read, 600 under the change
const TOTAL_A = 1160;
const TOTAL_B = 760;
const CUT = 0.15;
const LOOSER_CUT = 0.05;
const RISE = 0.1;
const OVER_LOAD_LIMIT = 31;
// the scratch repository's own worktrees: the bare root and main
const WORKTREES = 2;
const rowShape = loose('row', {
  arm: string(),
  stray: int(),
  success: boolean(),
  task: string(),
  toolErrors: int(),
  tools: record(int()),
  total: int(),
});
const argvShape = list(string());

/**
a scratch HOME with the stubs on its bin/ and a bare-layout repository at repo/main
*/
const rig = async (): Promise<string> => {
  const made = await Bun.$`mktemp -d`.text();
  const home = await Bun.$`realpath ${made.trim()}`.text();
  const root = home.trim();
  const loaded =
    'echo "$*" >>"$HOME/loaded"\nwhile [ "$1" != -- ]; do shift; done\nshift\nexec "$@"';
  await Bun.write(`${root}/bin/claude`, `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" "$@"\n`);
  await Bun.write(`${root}/bin/run-loaded`, `#!/bin/sh\n${loaded}\n`);
  await Bun.$`chmod 755 ${root}/bin/claude ${root}/bin/run-loaded`;
  const git = ['git', '-c', 'user.name=ab', '-c', 'user.email=ab@example.invalid'];
  await Bun.$`${git} init -q ${root}/seed && ${git} -C ${root}/seed commit -q --allow-empty -m seed`;
  await Bun.$`git clone -q --bare ${root}/seed ${root}/repo/bare && git -C ${root}/repo/bare worktree add -q ${root}/repo/main`;
  return root;
};

const spec = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  arms: [
    { args: [] },
    {
      args: ['--settings', '{"MARK":1}'],
      probe: { marker: 'MARK-SEEN', prompt: 'probe', tools: [] },
    },
  ],
  name: 't',
  repeats: 2,
  rule: { cut: CUT, kind: 'tokens' },
  tasks: [
    { check: { jq: '.n == 3' }, id: 'q', prompt: 'answer {"n": 3}', tools: ['Read'] },
    {
      check: { run: ['test', '-s', '{wt}/edited'] },
      id: 'e',
      prompt: 'write {wt}/edited',
      repo: 'repo/main',
      tools: ['Read', 'Edit'],
    },
  ],
  ...overrides,
});

/**
ab.ts on `body`, written as the spec `<out>.json` in `root`, into `out`: exit code, stdout and stderr
*/
const ab = async (
  root: string,
  body: Record<string, unknown>,
  out = 'out',
): Promise<[number, string, string]> => {
  await Bun.write(`${root}/${out}.json`, JSON.stringify(body));
  const environment = { HOME: root, PATH: `${root}/bin:/usr/bin:/bin` };
  const done = Bun.spawnSync([process.execPath, SCRIPT, `${root}/${out}.json`, `${root}/${out}`], {
    env: environment,
  });
  return [done.exitCode, done.stdout.toString(), done.stderr.toString()];
};
const calls = async (root: string): Promise<string[][]> => {
  const text = await Bun.file(`${root}/calls`).text();
  return text
    .trim()
    .split('\n')
    .map((line) => parse(JSON.parse(line), argvShape));
};

test('measures both arms end to end, passes a real cut, isolates and cleans up', async () => {
  const root = await rig();
  const [code, stdout] = await ab(root, spec());
  expect(code).toBe(0);
  const text = await Bun.file(`${root}/out/runs.jsonl`).text();
  const rows = text
    .trim()
    .split('\n')
    .map((line) => parse(JSON.parse(line), rowShape));
  expect(rows).toHaveLength(RUNS);
  const seen = rows.map((row) => [row.task, row.arm, row.total, row.success]);
  expect(seen).toContainEqual(['q', 'A', TOTAL_A, true]);
  expect(seen).toContainEqual(['e', 'B', TOTAL_B, true]);
  const tallies = rows.map((row) => [row.stray, row.toolErrors, JSON.stringify(row.tools)]);
  expect(tallies).toEqual(rows.map(() => [1, 1, '{"Bash":1,"Read":1}']));
  expect(stdout).toContain('B vs A: total -34.5 %, turns -33.3 %');
  expect(stdout).toContain('verdict: PASS');
  expect(stdout).toContain('isolation: 8 tool uses outside --allowedTools');
  expect(await Bun.file(`${root}/loaded`).text()).toBe(
    '--reason ab: t --for 30 -- ' +
      `${process.execPath} ${SCRIPT} ${root}/out.json ${root}/out --loaded\n`,
  );
  const argvs = await calls(root);
  expect(argvs).toHaveLength(RUNS + PROBES);
  const isShaped = (argv: readonly string[]): boolean =>
    !argv.includes('--safe-mode') &&
    argv.includes('opus') &&
    argv.indexOf('--') === argv.length - PROBES;
  expect(argvs.every((argv) => isShaped(argv))).toBe(true);
  const sessions = new Set(argvs.map((argv) => argv[argv.indexOf('--session-id') + 1]));
  expect(sessions.size).toBe(RUNS + PROBES);
  const worktrees = await Bun.$`git -C ${root}/repo/main worktree list`.text();
  expect(worktrees.trim().split('\n')).toHaveLength(WORKTREES);

  // a rerun on the same out resumes: only the probes run again
  const [again] = await ab(root, spec());
  expect(again).toBe(0);
  expect(await calls(root)).toHaveLength(RUNS + PROBES + PROBES);

  // the rule is pinned before data
  const [edited, , error] = await ab(root, spec({ rule: { cut: LOOSER_CUT, kind: 'tokens' } }));
  expect(edited).toBe(1);
  expect(error).toContain('differs from the spec pinned');
});

test('a quality rule fails when B does not raise success', async () => {
  const root = await rig();
  const [code, stdout] = await ab(
    root,
    spec({ repeats: 1, rule: { kind: 'quality', rise: RISE } }),
  );
  expect(code).toBe(0);
  expect(stdout).toContain(
    'rule: B raises success with mean total tokens per task at most 10 % higher',
  );
  expect(stdout).toContain('verdict: FAIL');
});

test('a run with no result leaves the verdict incomplete', async () => {
  const root = await rig();
  const tasks = [{ check: { jq: 'true' }, id: 'x', prompt: 'fail', tools: ['Read'] }];
  const [code, stdout, stderr] = await ab(root, spec({ repeats: 1, tasks }));
  expect(code).toBe(1);
  expect(stderr).toContain('x-A-1: claude exited 1 with no result: fake: asked to fail');
  expect(stdout).toContain('verdict: INCOMPLETE: 2 of 2 runs have no result');
});

test('refuses a batch whose change or checks prove nothing', async () => {
  const root = await rig();
  const plain = { args: [], probe: { marker: 'MARK-SEEN', prompt: 'probe', tools: ['Read'] } };
  const marked = { args: ['--settings', '{"MARK":1}'] };
  const cases: [Record<string, unknown>, string][] = [
    [{ arms: [{ args: [] }, plain] }, 'marker "MARK-SEEN" missing under B'],
    [{ arms: [marked, { ...marked, probe: plain.probe }] }, 'marker "MARK-SEEN" shows under A'],
    [
      { tasks: [{ check: { run: ['true'] }, id: 'e', prompt: 'p', repo: 'repo/main', tools: [] }] },
      'task e: its check passes on unedited code',
    ],
    [{ arms: [{ args: ['--safe-mode'] }, marked] }, '--safe-mode drops --settings hooks'],
    [{ arms: [{ args: [] }, marked] }, 'arm B needs a probe'],
  ];
  const results = await Promise.all(
    cases.map(async ([overrides], index) => ab(root, spec(overrides), `out${index}`)),
  );
  expect(
    results.map(([code, , stderr], index) => [code, stderr.includes(cases[index]?.[1] ?? '')]),
  ).toEqual(cases.map(() => [1, true]));
  expect(await Bun.$`ls ${root}/out0/raw`.text()).not.toContain('row.json');
  const [over, , error] = await ab(root, spec({ minutes: OVER_LOAD_LIMIT }), 'over');
  expect(over).toBe(1);
  expect(error).toContain('run-loaded refuses more');
  const bare = Bun.spawnSync([process.execPath, SCRIPT]);
  expect([bare.exitCode, bare.stderr.toString()]).toEqual([
    1,
    'ab: usage: ab.ts <spec.json> <out>\n',
  ]);
});
