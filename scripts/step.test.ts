// The gate's own step over scratch suites under the real bun, load and limits handed in: no test waits out a limit or reads this machine's load.
import { afterAll, expect, test } from 'bun:test';
import type { Machine } from './slow.ts';
import { run } from './step.ts';

const fs = process.getBuiltinModule('node:fs');
const os = process.getBuiltinModule('node:os');
const { dirname } = process.getBuiltinModule('node:path');

const BUSY = 4.1;
const CORES = 4;
const EXECUTABLE = 0o755;
const SLOW_MS = 20;
/**
no scratch test comes near it
*/
const FAR_MS = 30_000;
const PAST = { hardMs: FAR_MS, recordBytes: FAR_MS, sampleMs: FAR_MS, softMs: SLOW_MS / CORES };
const WITHIN = { ...PAST, softMs: FAR_MS };
const PATH = `${dirname(process.execPath)}:/usr/bin:/bin`;
const SLEEPS = `await Bun.sleep(${SLOW_MS});`;

const root = fs.mkdtempSync(`${os.tmpdir()}/gate-test-`);
afterAll(() => {
  fs.rmSync(root, { recursive: true });
});

/**
a suite whose one test runs `body`, under a home of its own
*/
const suite = (body: string): { argv: string[]; home: string } => {
  const home = fs.mkdtempSync(`${root}/`);
  fs.mkdirSync(`${home}/suite`);
  fs.writeFileSync(
    `${home}/suite/a.test.ts`,
    `import { test } from 'bun:test';\ntest('a "<b>"', async () => { ${body} });\n`,
  );
  return { argv: ['bun', 'test', '--cwd', `${home}/suite`], home };
};
const machine = (
  load: number,
  home: string,
  { state, ...limits }: Partial<Machine['limits']> & { state?: string } = {},
): Machine => ({
  cores: CORES,
  env: { HOME: home, PATH, XDG_STATE_HOME: state },
  limits: { ...PAST, ...limits },
  load: () => load,
  ownLimit: [],
});
const linesOf = (path: string): unknown[] => Bun.JSONL.parse(fs.readFileSync(path, 'utf8'));
const shell = (code: number): string[] => ['sh', '-c', `echo out; echo err >&2; exit ${code}`];

test('a slow test on a quiet machine, its load at the cores: red, named, not recorded', async () => {
  const { argv, home } = suite(SLEEPS);
  const { isOk, text } = await run(['unit', argv], machine(CORES, home));
  expect(isOk).toBe(false);
  expect(text).toStartWith('✘ unit\n');
  expect(text).toMatch(
    /\n {2}slow on a quiet machine: a\.test\.ts › a "<b>": \d+ ms, limit 5 ms, load 4\.0 on 4 cores$/u,
  );
  expect(fs.existsSync(`${home}/.local`)).toBe(false);
});

test('a slow test on a busy machine: green, named, its line recorded after those already there', async () => {
  const { argv, home } = suite(SLEEPS);
  const busy = machine(BUSY, home, { state: `${home}/state` });
  const { isOk, text } = await run(['unit', argv], busy);
  expect(isOk).toBe(true);
  expect(text).toMatch(
    /^✔ unit\n {2}slow on a busy machine, passed: a\.test\.ts › a "<b>": \d+ ms, limit 5 ms, load 4\.1 on 4 cores$/u,
  );
  await run(['again', argv], busy);
  const line = { cores: CORES, file: 'a.test.ts', load: BUSY, test: 'a "<b>"' };
  const lines = linesOf(`${home}/state/claude-gate/slow.jsonl`);
  expect(lines).toMatchObject([
    { ...line, step: 'unit' },
    { ...line, step: 'again' },
  ]);
  expect(JSON.stringify(lines[0])).toMatch(/"ms":\d+,.*"time":"\d{4}-\d\d-\d\dT[\d:.]+Z"/u);
});

test('busy at one sample while the step ran is busy', async () => {
  const { argv, home } = suite(
    `const seen = process.env.HOME + '/seen'; await Bun.write(seen, ''); while (await Bun.file(seen).exists()) await Bun.sleep(1);`,
  );
  // the scratch test ends only once a sample has found it running: removed unseen, it would end with no sample busy
  const load = (): number => {
    if (!fs.existsSync(`${home}/seen`)) {
      return 0;
    }
    fs.rmSync(`${home}/seen`);
    return BUSY;
  };
  // a sample at once ends it within half a millisecond, 0 ms in the report: past a limit below that alone
  const { isOk, text } = await run(['unit', argv], {
    ...machine(0, home, { sampleMs: 1, softMs: -1 }),
    load,
  });
  expect(text).toContain('load 4.1 on 4 cores');
  expect(isOk).toBe(true);
  expect(linesOf(`${home}/.local/state/claude-gate/slow.jsonl`)).not.toBeEmpty();
});

test('tests within the limit pass in silence, busy or not', async () => {
  const { argv, home } = suite(SLEEPS);
  const quiet = await run(['unit', argv], machine(0, home, WITHIN));
  const busy = await run(['unit', argv], machine(BUSY, home, WITHIN));
  expect([quiet, busy]).toEqual([
    { isOk: true, text: '✔ unit' },
    { isOk: true, text: '✔ unit' },
  ]);
  expect(fs.existsSync(`${home}/.local`)).toBe(false);
});

test('a file whose tests set their own limit is not judged', async () => {
  const { argv, home } = suite(SLEEPS);
  const own = { ...machine(0, home), ownLimit: ['a.test.ts'] };
  expect(await run(['unit', argv], own)).toEqual({ isOk: true, text: '✔ unit' });
});

test('a test past the hard limit is red on a busy machine', async () => {
  const { argv, home } = suite('await new Promise(() => {});');
  const { isOk, text } = await run(['unit', argv], machine(BUSY, home, { hardMs: SLOW_MS }));
  expect(isOk).toBe(false);
  expect(text).toContain(`timed out after ${SLOW_MS}ms`);
  expect(fs.existsSync(`${home}/.local`)).toBe(false);
});

test('a suite that exits before its report is written is red, though it exits 0', async () => {
  const { argv, home } = suite('process.exit(0);');
  const { isOk, text } = await run(['unit', argv], machine(0, home, WITHIN));
  expect(isOk).toBe(false);
  expect(text).toContain('no whole test report: Error: ENOENT');
});

const CASE = '<testcase name="a" file="a.test.ts" time="0" />';
test.each([
  ['torn', `<testsuites tests="1">${CASE}`, 'Missing closing tag'],
  ['short of a test', `<testsuites tests="2">${CASE}</testsuites>`, 'holds 1 tests and counts 2'],
  [
    'without a time',
    '<testsuites tests="1"><testcase name="a" file="a.test.ts" /></testsuites>',
    'Expected testcase',
  ],
])('a report %s is red', async (_kind, report, why) => {
  const { home } = suite('');
  // a stand-in for bun, which cannot be made to write these
  const bun = `${home}/bun`;
  fs.writeFileSync(bun, `#!/bin/sh\nfor last; do :; done\nprintf %s '${report}' > "\${last#*=}"\n`);
  fs.chmodSync(bun, EXECUTABLE);
  const { isOk, text } = await run(['unit', [bun, 'test']], machine(0, home, WITHIN));
  expect(isOk).toBe(false);
  expect(text).toContain('no whole test report: ');
  expect(text).toContain(why);
});

test('a record that cannot be written, or is full, is said and changes nothing', async () => {
  const { argv, home } = suite(SLEEPS);
  const blocked = await run(
    ['unit', argv],
    machine(BUSY, home, { state: `${home}/suite/a.test.ts` }),
  );
  const full = await run(['unit', argv], machine(BUSY, home, { recordBytes: 1 }));
  expect([blocked.isOk, full.isOk]).toEqual([true, true]);
  expect(blocked.text).toContain('passed: a.test.ts');
  expect(blocked.text).toContain('\n  not recorded: Error: ENOTDIR');
  expect(full.text).toContain('slow.jsonl is full at 1 bytes');
  expect(fs.existsSync(`${home}/.local/state/claude-gate/slow.jsonl`)).toBe(false);
});

test('any other step is its exit code, its output shown only when red', async () => {
  const quiet = machine(0, root);
  expect([await run(['a', shell(0)], quiet), await run(['b', shell(1)], quiet)]).toEqual([
    { isOk: true, text: '✔ a' },
    { isOk: false, text: '✘ b\nout\nerr' },
  ]);
});
