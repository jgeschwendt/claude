// End-to-end checks on a run's pooled fan-outs: its file descriptors stay bounded, walk.ts as a process under
// launchd's default `maxfiles` soft limit, 256, over a ledger and a tree wider than it; and a failure stops the pool,
// every failure in flight reported.
import { expect, test } from 'bun:test';
import { ledgerOf } from './ledger';
import { SKILL, count, invoke, recordFile, rejectionOf, rig } from './rig';

const ENTRY = `${SKILL}/walk.ts`;
// launchd's soft maxfiles, what a job it starts inherits ⁅verified 2026-12-21 · launchctl limit maxfiles: 256⁆
const MAXFILES = 256;
// past the limit, so a fan-out of one descriptor each exhausts it
const WIDE = 400;

test("a run under launchd's 256 descriptors sweeps 400 leftover claims, forgets 400 gone units, reads their records and sniffs 400 files, each fan-out pooled, never EMFILE", async () => {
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
  // ⁅measured 2026-12-21 · 400 saves 1.67 s of the test's 2.59 s, quiet⁆
  await Promise.all(
    Array.from({ length: WIDE }, async (_unused, at) => {
      const unit = `gone/g${at}.ts`;
      const findings = [{ proposal: 'p', rung: 'file', what: 'w', why: 'y' }];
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
  expect(stdout.split('\n').filter((line) => line.startsWith('forgot gone/'))).toHaveLength(WIDE);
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
      const findings = [{ proposal: 'p', rung: 'file', what: 'w', why: 'y' }];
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
    expect(why).toStartWith('AggregateError: ');
  } finally {
    await Bun.$`chmod 755 ${`${state}/units`}`;
  }
});
