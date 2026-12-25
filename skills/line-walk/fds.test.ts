// End-to-end checks on a run's pooled fan-outs: its file descriptors stay bounded, walk.ts as a process under
// half of launchd's default `maxfiles` soft limit, over a ledger and a tree wider than it; and a failure stops the pool,
// every failure in flight reported. And on the suite's own: the rig leaves no scratch behind.
import { expect, test } from 'bun:test';
import { ledgerOf } from './ledger';
import { SKILL, count, invoke, recordFile, rejectionOf, rig, scratchDirectory } from './rig';

const ENTRY = `${SKILL}/walk.ts`;
// half of launchd's soft maxfiles, what a job it starts inherits ⁅verified 2026-12-21 · launchctl limit maxfiles: 256⁆:
// a run within it is within launchd's, over a ledger and a tree so much smaller to make and walk
const MAXFILES = 128;
// past the limit, so a fan-out of one descriptor each exhausts it
const WIDE = 160;
// a unit gone from the tree, which has a run with nothing to walk go on
const GONE_UNIT = 'gone/g.ts';

test("a run under half of launchd's 256 descriptors sweeps 160 leftover claims, reads 160 records and sniffs 160 files, each fan-out pooled, never EMFILE", async () => {
  // binary, so each is read and none walked
  const files = Object.fromEntries(
    Array.from({ length: WIDE }, (_unused, at) => [`bin/f${at}.png`, `PNG\0${at}`]),
  );
  const { env, repository } = await rig(files);
  const state = await ledgerOf(`${repository}/.git`);
  // and as many claims a killed fleet left, which the run's sweep takes and lets go
  await Promise.all(
    Array.from({ length: WIDE }, async (_unused, at) => Bun.write(`${state}/claims/c${at}`, '1')),
  );
  // written plainly: save's F_FULLFSYNC, a few ms each, made the seeding most of the test's time
  // ⁅measured 2026-12-21 · 400 saves 1.67 s of the test's 2.59 s, quiet⁆; all but one of files still tracked, so kept:
  // a forget costs 1.3 ms of a run's CPU, and the test below holds that fan-out ⁅measured 2026-12-24 · 160 forgets⁆
  await Promise.all(
    [...Object.keys(files), GONE_UNIT].map(async (unit) => {
      const findings = [{ proposal: 'p', rung: 'file', weight: 'structure', what: 'w', why: 'y' }];
      return Bun.write(
        recordFile(repository, unit),
        JSON.stringify({ digest: 'gone', findings, unit }),
      );
    }),
  );
  const child = Bun.spawn(
    [
      '/bin/sh',
      '-c',
      `ulimit -n ${MAXFILES} && exec "$0" "$@"`,
      process.execPath,
      ENTRY,
      repository,
    ],
    { env, stderr: 'pipe', stdout: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    child.stdout.text(),
    child.stderr.text(),
  ]);
  expect([code, stderr]).toEqual([0, '']);
  expect(stdout).toContain(`forgot ${GONE_UNIT}`);
});

// the gone units, and the claims forgetting them at once
const GONE = 4;
const AT_ONCE = 2;

test('a pooled fan-out that fails takes no item after it, lets those in flight finish, and reports every failure: forgetting gone units from a ledger that refuses each removal', async () => {
  const { env, repository } = await rig({ 'a.ts': 'a\n' });
  const state = await ledgerOf(`${repository}/.git`);
  await Promise.all(
    Array.from({ length: GONE }, async (_unused, at) => {
      const unit = `gone/g${at}.ts`;
      const findings = [{ proposal: 'p', rung: 'file', weight: 'structure', what: 'w', why: 'y' }];
      return Bun.write(
        recordFile(repository, unit),
        JSON.stringify({ digest: 'gone', findings, unit }),
      );
    }),
  );
  // read-only, so each removal is refused
  await Bun.$`chmod 555 ${`${state}/units`}`;
  try {
    const why = await rejectionOf(invoke(env, [repository, '--jobs', String(AT_ONCE)]));
    // the two in flight at the first failure, each reported; the two after it never taken
    expect(count(why, 'EACCES')).toBe(AT_ONCE);
    expect(why).toMatch(/^AggregateError: Error: EACCES: [^;]+; Error: EACCES: [^;]+$/u);
  } finally {
    await Bun.$`chmod 755 ${`${state}/units`}`;
  }
});

// two tests of a suite of its own: a rig stands through its test, a directory it left read-only in it, and is gone by the next
const SUITE = `import { expect, test } from 'bun:test';
import { rig } from ${JSON.stringify(`${SKILL}/rig.ts`)};
const { chmodSync, existsSync } = process.getBuiltinModule('node:fs');
const made = { root: '' };
test('stands', async () => {
  const { repository, root } = await rig({ 'a.ts': '' });
  made.root = root;
  chmodSync(repository, 0o555);
});
test('gone', () => {
  expect([made.root === '', existsSync(made.root)]).toEqual([false, false]);
});
`;

test("a rig's scratch is removed as its test ends, and what a suite shares as the suite's process does: nothing stays in the temporary directory", async () => {
  const directory = scratchDirectory();
  const fs = process.getBuiltinModule('node:fs/promises');
  await fs.mkdir(`${directory}/tmp`);
  await Bun.write(`${directory}/suite.test.ts`, SUITE);
  const suite = Bun.spawn([process.execPath, 'test', '--cwd', directory], {
    env: { ...Bun.env, TMPDIR: `${directory}/tmp` },
    stderr: 'pipe',
    stdout: 'pipe',
  });
  // each read to its end, which the suite's reaper holds until it is done
  const [code, stderr] = await Promise.all([
    suite.exited,
    suite.stderr.text(),
    suite.stdout.text(),
  ]);
  expect(stderr).toContain(' 0 fail\n');
  expect([code, await fs.readdir(`${directory}/tmp`)]).toEqual([0, []]);
});
