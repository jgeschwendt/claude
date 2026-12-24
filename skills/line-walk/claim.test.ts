// The claim's lock (claim.ts) where no run brings the instant about: a file replaced between its open and its lock, and
// a lock refused for another reason than a holder. Who holds a claim, and that contenders never overlap, are
// walk.test.ts's.
import { expect, spyOn, test } from 'bun:test';
import { held } from './claim';
import { ledgerOf } from './ledger';
import { rejectionOf, scratchDirectory } from './rig';

const fs = process.getBuiltinModule('node:fs');
const PRIVATE = 0o600;
const PERMISSIONS = 0o777;

test('two runs opening one ledger at once each sweep what a killed run left, neither failing on a file the other removed', async () => {
  const directory = scratchDirectory();
  const state = await ledgerOf(directory);
  const left = Bun.spawnSync(['/usr/bin/true']).pid;
  const LEFT = 20;
  await Promise.all(
    Array.from({ length: LEFT }, async (_unused, at) =>
      Bun.write(`${state}/units/${at}.json.${left}.part`, '{'),
    ),
  );
  await Promise.all([ledgerOf(directory), ledgerOf(directory)]);
  expect(fs.readdirSync(`${state}/units`)).toEqual([]);
});

test("a run opening the ledger never takes a claim's file from the taker about to lock it, which holds no pid yet; one a killed holder left goes", async () => {
  const directory = scratchDirectory();
  const claims = `${await ledgerOf(directory)}/claims`;
  await Promise.all([Bun.write(`${claims}/left`, '1'), Bun.write(`${claims}/opened`, '')]);
  await ledgerOf(directory);
  expect(fs.readdirSync(claims)).toEqual(['opened']);
});

test('a claim holds its pid in a file the owner alone reads; one whose file its holder unlinked, or another replaced, as it was opened reads as held; neither leaves a file open, nor one refused a lock', async () => {
  const directory = scratchDirectory();
  const target = `${directory}/claim`;
  await Bun.write(target, 'a longer text than a pid, left by the holder before');
  fs.chmodSync(target, PRIVATE);
  const read = async (): Promise<unknown> => [
    await Bun.file(target).text(),
    fs.statSync(target).mode % (PERMISSIONS + 1),
  ];
  expect(await held(target, read)).toEqual({ value: [String(process.pid), PRIVATE] });
  // made anew, the last one unlinked as it was let go
  expect(await held(target, read)).toEqual({ value: [String(process.pid), PRIVATE] });

  const open = fs.openSync;
  // what a rival does the instant after each open, the last first
  const swaps = [
    (): void => {
      fs.renameSync(target, `${target}-before`);
      fs.writeFileSync(target, '7');
    },
    (): void => {
      fs.unlinkSync(target);
    },
  ];
  using opened = spyOn(fs, 'openSync').mockImplementation((...asked) => {
    const descriptor = open(...asked);
    swaps.pop()?.();
    return descriptor;
  });
  using closed = spyOn(fs, 'closeSync');
  expect(await held(target, read)).toEqual({ holder: '' });
  expect(await held(target, read)).toEqual({ holder: '' });
  // the holder unlinking it only as the lock is asked, so the file is looked for after the lock, never before
  const libc = await import('./libc');
  const { flock } = libc;
  using locked = spyOn(libc, 'flock').mockImplementationOnce((descriptor, operation) => {
    fs.unlinkSync(target);
    return flock(descriptor, operation);
  });
  expect(await held(target, read)).toEqual({ holder: '7' });
  expect(locked).toHaveBeenCalledTimes(1);

  // a FIFO takes no lock
  await Bun.$`mkfifo ${`${directory}/fifo`}`;
  expect(await rejectionOf(held(`${directory}/fifo`, read))).toContain('failed with errno 45');
  const shut: unknown[] = closed.mock.calls.flat();
  expect(shut).toEqual(opened.mock.results.map(({ value }) => value));
});
