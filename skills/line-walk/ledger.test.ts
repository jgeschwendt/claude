// The ledger's records (ledger.ts) where no walk brings the case about: names that could meet, the order a record reaches
// the drive in, and the write count a later run goes on from.
import { expect, spyOn, test } from 'bun:test';
import { ledgerOf, load, save } from './ledger';
import { invoke, recordOf, rig, scratchDirectory } from './rig';
import { isFresh } from './stale';
import type { Unit } from './units';

const fs = process.getBuiltinModule('node:fs/promises');

test("a focus's record never meets that of a unit named as the two run together", async () => {
  const state = await ledgerOf(scratchDirectory());
  await save(state, { digest: 'd', findings: [], focus: 'line', unit: 'a' });
  expect(await load(state, 'aline')).toBeUndefined();
  expect(await load(state, 'a', 'line')).toMatchObject({ focus: 'line', unit: 'a' });
});

const unitOf = (unit: string): Unit => ({
  digest: 'd',
  kind: 'file',
  marked: [],
  rungs: ['line'],
  unit,
});
test("nor is a unit read as errored for another's focus", () => {
  const errored = new Set(['a\0line\0d', 'b\0\0d']);
  expect([
    isFresh(undefined, unitOf('a'), { errored, focus: 'line', number: 1 }),
    isFresh(undefined, unitOf('b'), { errored, number: 1 }),
    isFresh(undefined, unitOf('aline'), { errored, number: 1 }),
  ]).toEqual([true, true, false]);
});

test('a record saved is written, flushed whole, renamed in, then its directory synced, so a power loss keeps the old record or the new', async () => {
  const state = await ledgerOf(scratchDirectory());
  const { open, rename } = fs;
  const done: string[] = [];
  const libc = await import('./libc');
  const { fullSync } = libc;
  // whether the part file is whole as it is flushed
  using flushed = spyOn(libc, 'fullSync').mockImplementation((descriptor, path) => {
    const isWhole = process.getBuiltinModule('node:fs').readFileSync(path, 'utf8').endsWith('}\n');
    done.push(`flush ${isWhole ? 'whole' : 'part'}`);
    fullSync(descriptor, path);
  });
  using opened = spyOn(fs, 'open').mockImplementation(async (...asked) => {
    const handle = await open(...asked);
    const sync = handle.sync.bind(handle);
    handle.sync = async (): Promise<void> => {
      done.push(`sync ${String(asked[0])}`);
      await sync();
    };
    return handle;
  });
  using renamed = spyOn(fs, 'rename').mockImplementation(async (...asked) => {
    done.push('rename');
    await rename(...asked);
  });
  await save(state, { digest: 'd', findings: [], unit: 'a' });
  expect(done).toEqual(['flush whole', 'rename', `sync ${state}/units`]);
  // the part file and the directory, the one flush, the one rename
  const calls = [opened, flushed, renamed].map(({ mock }) => mock.calls.length);
  expect(calls).toEqual([2, 1, 1]);
});

test('a run counts its writes on from the highest its ledger holds, so a later walk always reads as the newer', async () => {
  const { env, repository } = await rig({ 'a.ts': 'a\n' });
  const state = await ledgerOf(`${repository}/.git`);
  const HIGHEST = 7;
  const record = { digest: 'older', findings: [], unit: 'a.ts' };
  await Promise.all([
    save(state, { ...record, written: 2 }),
    save(state, { ...record, focus: 'line', written: HIGHEST }),
    save(state, { ...record, focus: 'file' }),
  ]);
  await invoke(env, [repository, 'a.ts', '--jobs', '1']);
  expect(await recordOf(repository, 'a.ts')).toMatchObject({ written: HIGHEST + 1 });
});
