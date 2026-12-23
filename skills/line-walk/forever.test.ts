// End-to-end checks on --forever's rounds, the driver in-process through `run` on the rig's fake walkers: what a
// round woken by the watch reads, and how the run ends when its watch or a timer misbehaves. A test tells the run its
// file events itself (rig.ts's teller, or fs.watch replaced) and never waits on macOS for one: it loses and delays them
// machine-wide while its fseventsd is busy ⁅measured 2026-12-23 · beside a cargo-mutants run, four processes each writing
// a file every 10 ms for 80 s: 14 % of their events never heard, the same seconds in all four, and one 32 s late⁆.
import { expect, jest, spyOn, test } from 'bun:test';
import { WAKE_MS } from './bound';
import { COMBINING_ACUTE, E_ACUTE } from './characters';
import { DEBOUNCE_MS, HELD_RETRY_MS, REREAD_MS } from './forever';
import {
  type Finding,
  type UnitRecord,
  historyOf,
  identityOf,
  ledgerOf,
  load,
  recordName,
  save,
  sha256,
} from './ledger';
import {
  SKILL,
  banner,
  calls,
  count,
  holding,
  invoke,
  rig,
  scratchDirectory,
  shortSkill,
  stream,
  teller,
  toldOf,
} from './rig';
import { run } from './run';
import { ledgerEvent, recordsIn, seenOf } from './seen';
import { byCodeUnit, fociOf, unitsOf } from './units';

const ENTRY = `${SKILL}/walk.ts`;
const JOBS = '4';
// what a record's file starts with, as save writes it
const RECORD = '{\n  "digest"';
// the seconds `rested`'s listing gives Git, far past the test's own timeout
const GIT_TIMEOUT = 60;

/**
a --forever run on the short skill over `repository`, its run clock `now`, `flags` after its own; its streams, a stop,
and `tell`, by which alone it hears the disk unless `isOnOs`, which leaves it its own default, the OS's watch;
`onWatched` called once its watches are made, before its first round
*/
const started = async (
  { env, repository, root }: Awaited<ReturnType<typeof rig>>,
  {
    flags = [],
    isOnOs = false,
    now = Date.now,
    onWatched,
  }: {
    flags?: readonly string[];
    isOnOs?: boolean;
    now?: () => number;
    onWatched?: () => void;
  } = {},
): Promise<{
  running: Promise<number>;
  stderr: ReturnType<typeof stream>;
  stop: AbortController;
  stdout: ReturnType<typeof stream>;
  tell: ReturnType<typeof teller>['tell'];
}> => {
  const skill = await shortSkill(root);
  const [stdout, stderr] = [stream(), stream()];
  const { tell, watch } = teller();
  const stop = new AbortController();
  // the run makes its watches and their timers in one go, so a microtask queued by the last comes before its first round
  const watching: typeof watch = (directory, on) => {
    const close = watch(directory, on);
    if (onWatched !== undefined && directory.endsWith('/units')) {
      queueMicrotask(onWatched);
    }
    return close;
  };
  const running = run([repository, '--forever', '--walker', 'pi', '--jobs', JOBS, ...flags], {
    env,
    now,
    signal: stop.signal,
    skill,
    stderr: banner(stderr),
    stdout: stdout.write,
    watch: isOnOs ? undefined : watching,
  });
  return { running, stderr, stdout, stop, tell };
};

/**
a rig on `files` whose every unit is recorded fresh under every focus of the short skill, so a --forever run over it
idles at once and walks only what an event reaches. A run walking the tree to its first idle, then again after an edit,
is dozens of processes a loaded machine stretches past bun's 5 s ⁅measured 2026-12-23 · three files: 38 walks, 5.1 s at
load 20⁆
*/
const rested = async (files: Record<string, string>): ReturnType<typeof rig> => {
  const world = await rig(files);
  const { env, repository } = world;
  const said = stream().write;
  const { units } = await unitsOf({
    io: { env, now: Date.now, skill: SKILL, stderr: said, stdout: said },
    ladder: { files: ['line', 'file'], ranks: [], text: '', walks: ['stack'] },
    repository,
    scopes: ['.'],
    timeout: GIT_TIMEOUT,
  });
  const state = await ledgerOf(`${repository}/.git`);
  await Promise.all(
    units.flatMap((unit) =>
      [undefined, ...fociOf(unit)].map(async (focus) =>
        save(state, { digest: unit.digest, findings: [], focus, unit: unit.unit, written: 1 }),
      ),
    ),
  );
  return world;
};
/**
whether the run came to rest again: idle is said once a rest, so a second one follows a round an event woke
*/
const isIdleAgain = (text: string): boolean => count(text, 'idle') > 1;

// a --forever run's watches: the repository, the Git directory, the ledger's units
const WATCHES = 3;

test('--forever by default watches with fs.watch: its event wakes a round, its error ends the run, said once, its code 1, each watch closed', async () => {
  const world = await rested({ 'a.ts': 'a\n' });
  const events = process.getBuiltinModule('node:events');
  const closes = { count: 0 };
  const watcher = Object.assign(new events.EventEmitter(), {
    close: () => {
      closes.count += 1;
    },
    ref: () => watcher,
    unref: () => watcher,
  });
  using watched = spyOn(process.getBuiltinModule('node:fs'), 'watch').mockReturnValue(watcher);
  const { running, stderr, stdout } = await started(world, { isOnOs: true });
  await stdout.until((text) => text.includes('idle'));
  const made: (readonly unknown[])[] = watched.mock.calls;
  expect(made).toEqual([
    [world.repository, { recursive: true }, expect.any(Function)],
    [`${world.repository}/.git`, { recursive: true }, expect.any(Function)],
    [`${world.repository}/.git/line-walk/units`, { recursive: false }, expect.any(Function)],
  ]);
  await Bun.write(`${world.repository}/a.ts`, 'changed\n');
  const hear = made[0]?.at(-1);
  if (typeof hear === 'function') {
    Reflect.apply(hear, undefined, ['change', 'a.ts']);
  }
  await stdout.until(isIdleAgain);
  expect(count(stdout.text(), 'file a.ts 0 findings\n')).toBe(1);
  watcher.emit('error', new Error('deaf'));
  expect(await running).toBe(1);
  expect(stderr.text()).toBe('line-walk: its watch failed: Error: deaf\n');
  expect(stdout.text()).toEndWith('ended: its watch failed\n');
  expect(closes.count).toBe(WATCHES);
});

/**
a gap told by --forever's own timer, `wait` from now, and its burst's wait run out
*/
const reread = (wait = REREAD_MS): void => {
  jest.advanceTimersByTime(wait);
  jest.advanceTimersByTime(DEBOUNCE_MS);
};

test('--forever at rest finds within ten minutes what no event told: an edit, a file newly tracked, a record gone; a re-read that finds nothing says nothing', async () => {
  const world = await rested({ 'a.ts': 'a\n', 'b.ts': 'b\n' });
  const git = `${world.root}/bin/git`;
  await Bun.write(git, '#!/bin/sh\necho "$3" >> "$HOME/git-calls.told"\nexec /usr/bin/git "$@"\n');
  await Bun.$`chmod 755 ${git}`;
  const listings = await toldOf(`${world.root}/git-calls`);
  const fs = process.getBuiltinModule('node:fs/promises');
  const record = recordName({ focus: 'line', unit: 'b.ts' });
  jest.useFakeTimers();
  try {
    const { running, stderr, stdout, stop } = await started(world);
    await stdout.until((text) => text.includes('idle'));
    const before = count(listings.text(), 'ls-files');
    reread();
    await listings.until((text) => count(text, 'ls-files') > before);
    await fs.rm(`${world.repository}/.git/line-walk/units/${record}`);
    await Bun.write(`${world.repository}/a.ts`, 'changed\n');
    await Bun.write(`${world.repository}/new.ts`, 'n\n');
    await Bun.$`git -C ${world.repository} add new.ts`;
    reread();
    await stdout.until(isIdleAgain);
    stop.abort();
    expect([await running, stderr.text()]).toEqual([0, '']);
    const said = stdout.text();
    // the walks follow the first rest at once: the first re-read printed nothing
    expect(said).toMatch(
      /^fixed point after 1 pass: 0 walked, 0 errors\nidle: nothing left to deepen\n(?:directory|file|walk) /u,
    );
    expect(count(said, 'file a.ts 0 findings\n')).toBe(1);
    expect(count(said, 'file b.ts [line] 0 findings\n')).toBe(1);
    expect(count(said, 'file new.ts 0 findings\n')).toBe(1);
  } finally {
    jest.useRealTimers();
  }
});

test('--forever going on round after round finds what no event told too, without coming to rest first', async () => {
  const world = await rig({ 'a.ts': 'a\n' });
  jest.useFakeTimers();
  try {
    // the clock brought to 1 ms from the re-read before any walk starts: brought there at once with a walk in flight, it would pass that walk's own timeout, as long as the wait, and kill it
    const { running, stderr, stdout, stop } = await started(world, {
      onWatched: () => {
        jest.advanceTimersByTime(REREAD_MS - 1);
      },
    });
    try {
      await stdout.until((text) => text.includes(' ['));
      await Bun.write(`${world.repository}/a.ts`, 'changed\n');
      reread(1);
      await stdout.until((text) => count(text, 'file a.ts 0 findings\n') === 2);
      expect(stdout.text()).not.toContain('idle');
    } finally {
      stop.abort();
    }
    expect([await running, stderr.text()]).toEqual([0, '']);
  } finally {
    jest.useRealTimers();
  }
});

test('--forever re-derives only what an event reached: a round woken by an edit lists nothing from Git', async () => {
  const world = await rested({ 'a.ts': 'a\n' });
  // Git on the PATH logging each call's subcommand (after `-C <repo>`) before it runs the real one
  await Bun.write(
    `${world.root}/bin/git`,
    '#!/bin/sh\necho "$3" >> "$HOME/git-calls"\nexec /usr/bin/git "$@"\n',
  );
  await Bun.$`chmod 755 ${`${world.root}/bin/git`}`;
  const { running, stderr, stdout, stop, tell } = await started(world);
  try {
    await stdout.until((text) => text.includes('idle'));
    const before = await Bun.file(`${world.root}/git-calls`).text();
    expect(before).toContain('ls-files\ncheck-attr\n');
    await Bun.write(`${world.repository}/a.ts`, 'changed\n');
    tell(`${world.repository}/a.ts`);
    await stdout.until(isIdleAgain);
    const after = await Bun.file(`${world.root}/git-calls`).text();
    expect(after.slice(before.length)).toBe('');
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
});

test('--forever re-derives only what an event reached: a round woken by an edit reads no record of a unit it did not reach', async () => {
  const world = await rested({ 'a.ts': 'a\n', 'other/b.ts': 'b\n' });
  const parses = spyOn(JSON, 'parse');
  const { running, stderr, stdout, stop, tell } = await started(world);
  try {
    await stdout.until((text) => text.includes('idle'));
    parses.mockClear();
    await Bun.write(`${world.repository}/a.ts`, 'changed\n');
    tell(`${world.repository}/a.ts`);
    await stdout.until(isIdleAgain);
    const read = parses.mock.calls
      .map(([text]) => text)
      .filter((text) => text.startsWith(RECORD))
      .map((text) => /^ {2}"unit": (?<unit>".*"),?$/mu.exec(text)?.groups?.['unit'] ?? text);
    expect(read.filter((unit) => unit.startsWith('"other'))).toEqual([]);
    expect(read).toContain('"a.ts"');
  } finally {
    stop.abort();
    parses.mockRestore();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
});

/**
a record of `unit`, empty
*/
const recordOf = (unit: string): UnitRecord => ({ digest: 'd', findings: [], unit });

// a gap, an event naming no file, comes from the OS alone, which raises none on demand
test("--forever's kept ledger reads again only the records an event names, a part file's ignored, and the whole after a gap naming none", async () => {
  const state = await ledgerOf(scratchDirectory());
  await save(state, recordOf('a'));
  const seen = seenOf();
  const units = async (): Promise<string[]> => {
    const records = await recordsIn(state, seen);
    return records.map(({ unit }) => unit).toSorted(byCodeUnit);
  };
  expect(await units()).toEqual(['a']);
  // written beside the watch: unseen until an event names it, or a gap
  await Promise.all([save(state, recordOf('b')), save(state, recordOf('c'))]);
  ledgerEvent(seen, `${recordName(recordOf('c'))}.1.part`);
  ledgerEvent(seen, recordName(recordOf('b')));
  const named = await units();
  ledgerEvent(seen);
  expect([named, await units()]).toEqual([
    ['a', 'b'],
    ['a', 'b', 'c'],
  ]);
});

test("--forever's whole-ledger read that a gap overtook is not kept: the next round reads the ledger whole again", async () => {
  const state = await ledgerOf(scratchDirectory());
  await save(state, recordOf('a'));
  const seen = seenOf();
  // the gap comes while the first read is in flight
  const reading = recordsIn(state, seen);
  ledgerEvent(seen);
  await reading;
  // unseen but by a whole read: no event names it
  await save(state, recordOf('b'));
  const records = await recordsIn(state, seen);
  expect(records.map(({ unit }) => unit).toSorted(byCodeUnit)).toEqual(['a', 'b']);
});

// a burst's events, each this long after the one before, under the 200 ms debounce, and so many that they run just past
// --forever's 5 s cap on its wait
const BURST_MS = 100;
const BURST_EVENTS = 51;
/**
the burst, `tellOne` telling each event, the run's `clock` and the fake timers moved on after each
*/
const burst = (tellOne: () => void, clock: { now: number }): void => {
  for (let event = 0; event < BURST_EVENTS; event += 1) {
    tellOne();
    clock.now += BURST_MS;
    jest.advanceTimersByTime(BURST_MS);
  }
};

test('--forever wakes a round during a burst that never pauses, once the burst has run past its cap on the wait', async () => {
  const world = await rested({ 'a.ts': 'a\n' });
  const clock = { now: Date.now() };
  jest.useFakeTimers();
  try {
    const { running, stderr, stdout, stop, tell } = await started(world, { now: () => clock.now });
    try {
      await stdout.until((text) => text.includes('idle'));
      await Bun.write(`${world.repository}/a.ts`, 'changed\n');
      burst(() => {
        tell(`${world.repository}/a.ts`);
      }, clock);
      // the clock stands still from here, so only a round woken within the burst walks it
      await stdout.until((text) => text.includes('file a.ts 0 findings\n'));
    } finally {
      stop.abort();
    }
    expect([await running, stderr.text()]).toEqual([0, '']);
  } finally {
    jest.useRealTimers();
  }
});

test('--forever reports a deepening that errs per focus, walks it once, briefed with no earlier proposals, and ends 1', async () => {
  const world = await rig({ 'shallow.ts': 's\n' });
  const { running, stderr, stdout, stop } = await started(world);
  try {
    await stdout.until((text) => text.includes('idle'));
  } finally {
    stop.abort();
  }
  expect(await running).toBe(1);
  const said = stdout.text();
  for (const focus of ['line', 'file', 'structure']) {
    expect(count(said, `file shallow.ts [${focus}]`)).toBe(1);
    expect(said).toContain(`file shallow.ts [${focus}] error\n`);
  }
  expect(stderr.text()).toContain('line-walk: shallow.ts [line]: pi exited 3: fake: too deep\n');
  const made = await calls(world.root);
  const brief = made
    .map(({ argv }) => argv.at(-1) ?? '')
    .find((prompt) => prompt.includes('Unit: shallow.ts (file)\n\nWalk only this: line.'));
  expect(brief).toContain('propose none of them again:\n\n- none\n');
});

test('walk.ts --forever whose watch is refused at its start (the ledger removed while oMLX boots) closes the watches it made and exits 1', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const base = `${root}/state/line-walk/base`;
  // oMLX binds only once told through the FIFO, after the ledger is removed, however slow the removal
  await Bun.write(`${base}/mode`, 'gated\n');
  await Bun.$`mkfifo ${`${base}/bind`}`;
  const fs = process.getBuiltinModule('node:fs/promises');
  const booting = await toldOf(`${base}/calls`);
  const argv = [ENTRY, repository, '--forever', '--walker', 'pi', '--jobs', JOBS];
  const child = Bun.spawn([process.execPath, ...argv], { env, stderr: 'pipe', stdout: 'pipe' });
  await booting.until((text) => text !== '');
  await fs.rm(`${repository}/.git/line-walk/units`, { force: true, recursive: true });
  await fs.writeFile(`${base}/bind`, 'now\n');
  // a watch left open would hold the process past the test's timeout
  const [code, stderr] = await Promise.all([child.exited, child.stderr.text()]);
  expect(code).toBe(1);
  expect(stderr).toContain(`line-walk: Error: ENOENT`);
});

test('--forever whose Git directory is removed mid-run says its watch failed and ends, its rounds drained, its code 1', async () => {
  const world = await rested({ 'a.ts': 'a\n' });
  const { running, stderr, stdout, tell } = await started(world);
  await stdout.until((text) => text.includes('idle'));
  const fs = process.getBuiltinModule('node:fs/promises');
  await fs.rm(`${world.repository}/.git`, { force: true, recursive: true });
  tell(`${world.repository}/.git`);
  expect(await running).toBe(1);
  expect(stderr.text()).toBe(`line-walk: its watch failed: ${world.repository}/.git is gone\n`);
  expect(stdout.text()).toEndWith('ended: its watch failed\n');
});

test("--forever sees an edit to a file whose name macOS's watch reports decomposed (NFD) while Git lists it composed (NFC)", async () => {
  const [composed, decomposed] = [`caf${E_ACUTE}.ts`, `cafe${COMBINING_ACUTE}.ts`];
  // written by its decomposed name, as a tool that decomposes leaves it on disk; Git lists it composed
  const world = await rested({ [decomposed]: 'c\n' });
  const { running, stderr, stdout, stop, tell } = await started(world);
  try {
    await stdout.until((text) => text.includes('idle'));
    await Bun.write(`${world.repository}/${decomposed}`, 'changed\n');
    tell(`${world.repository}/${decomposed}`);
    await stdout.until(isIdleAgain);
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
  expect(count(stdout.text(), `file ${composed} 0 findings\n`)).toBe(1);
});

test("--forever sees an edit to a file renames of it and its directory left in another case, which macOS's watch reports in the disk's case while Git lists it as added", async () => {
  const world = await rested({ 'Lib/a.ts': 'a\n' });
  const fs = process.getBuiltinModule('node:fs/promises');
  await fs.rename(`${world.repository}/Lib/a.ts`, `${world.repository}/Lib/A.ts`);
  await fs.rename(`${world.repository}/Lib`, `${world.repository}/lib`);
  // Git still lists it as added, the volume ignoring case
  expect(await Bun.$`git -C ${world.repository} ls-files`.text()).toBe('Lib/a.ts\n');
  const { running, stderr, stdout, stop, tell } = await started(world);
  try {
    await stdout.until((text) => text.includes('idle'));
    await Bun.write(`${world.repository}/lib/A.ts`, 'changed\n');
    tell(`${world.repository}/lib/A.ts`);
    await stdout.until(isIdleAgain);
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
  expect(count(stdout.text(), 'file Lib/a.ts 0 findings\n')).toBe(1);
});

test("--forever whose deepening picks are claimed elsewhere is not idle: it says so, and the holder's record landing in the ledger wakes the retry", async () => {
  const world = await rig({ 'a.ts': 'a\n' });
  // a.ts walked plain, so the run's first round claims nothing of it until it deepens
  await invoke(world.env, [world.repository, '--jobs', '1']);
  const ledger = `${world.repository}/.git/line-walk`;
  const holder = await holding(`${ledger}/claims/${sha256('a.ts')}`);
  const { running, stderr, stdout, stop, tell } = await started(world);
  try {
    await stdout.until((text) => text.includes('held:') || text.includes('idle'));
    expect(stdout.text()).toContain(
      `held: 1 claimed elsewhere, retried at the next ledger change or within a minute\n`,
    );
    expect(stdout.text()).not.toContain('idle');
    // the holder finishes its focus and lets go, as a rival walker would
    holder.kill();
    await holder.exited;
    await save(ledger, {
      digest: sha256('a\n'),
      findings: [],
      focus: 'line',
      unit: 'a.ts',
      written: 1,
    });
    tell(`${ledger}/units/${recordName({ focus: 'line', unit: 'a.ts' })}`);
    await stdout.until((text) => text.includes('file a.ts [file] 0 findings\n'));
  } finally {
    holder.kill();
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
  expect(stdout.text()).not.toContain('file a.ts [line]');
});

test('--forever whose unit a rival holds is held, not idle, and walks it within a minute once the rival lets go without a record', async () => {
  const world = await rig({ 'a.ts': 'a\n' });
  await ledgerOf(`${world.repository}/.git`);
  const holder = await holding(`${world.repository}/.git/line-walk/claims/${sha256('a.ts')}`);
  jest.useFakeTimers();
  try {
    const { running, stderr, stdout, stop } = await started(world);
    try {
      await stdout.until((text) => text.includes('held:') || text.includes('idle'));
      // the rest deepened; a.ts, never walked plain, has no focus to deepen, so the batch holds none of it
      expect(stdout.text()).toContain(
        'fixed point after 2 passes: 2 walked, 1 claimed elsewhere, 0 errors\n',
      );
      expect(stdout.text()).toEndWith(
        'held: 1 claimed elsewhere, retried at the next ledger change or within a minute\n',
      );
      // killed, as a rival stopped mid-walk: its claim let go, no record written, nothing a watch hears
      holder.kill('SIGKILL');
      await holder.exited;
      jest.advanceTimersByTime(HELD_RETRY_MS);
      await stdout.until((text) => text.includes('file a.ts 0 findings\n'));
    } finally {
      stop.abort();
    }
    expect([await running, stderr.text()]).toEqual([0, '']);
  } finally {
    jest.useRealTimers();
    holder.kill();
  }
});

/**
a rested world of a.ts alone (rested), its foci unwalked and its claim held by `holder`, so a round of --forever is
held on it; `finish` writes the holder's records of them, at once, and gives their paths
*/
const heldOn = async (): Promise<
  Awaited<ReturnType<typeof rig>> & {
    finish: () => string[];
    holder: Awaited<ReturnType<typeof holding>>;
  }
> => {
  const world = await rested({ 'a.ts': 'a\n' });
  const fs = process.getBuiltinModule('node:fs');
  const ledger = `${world.repository}/.git/line-walk`;
  const records = ['line', 'file', 'structure'].map((focus) => {
    const path = `${ledger}/units/${recordName({ focus, unit: 'a.ts' })}`;
    const text = fs.readFileSync(path, 'utf8');
    fs.rmSync(path);
    return { path, text };
  });
  const finish = (): string[] =>
    records.map(({ path, text }) => {
      fs.writeFileSync(path, text);
      return path;
    });
  return { ...world, finish, holder: await holding(`${ledger}/claims/${sha256('a.ts')}`) };
};

test("--forever held goes on at once when the ledger changed during the round: the holder's records in, it idles with no wait for the retry", async () => {
  const world = await heldOn();
  const { holder } = world;
  // the clock stands still, so neither the retry nor a wake can bring the next round
  jest.useFakeTimers();
  try {
    const { running, stderr, stdout, stop, tell } = await started(world);
    const landed = { isTold: false };
    await stdout.until((text) => {
      // within the write that says it held, so within its round
      if (!landed.isTold && text.includes('held: 1 ')) {
        landed.isTold = true;
        tell(...world.finish());
      }
      return text.includes('idle');
    });
    stop.abort();
    expect([await running, stderr.text(), landed.isTold]).toEqual([0, '', true]);
    expect(stdout.text()).toEndWith('within a minute\nidle: nothing left to deepen\n');
  } finally {
    jest.useRealTimers();
    holder.kill();
  }
});

test('--forever held then woken by an event lets its retry go as the round begins, so no second round starts beside another', async () => {
  const world = await heldOn();
  const { holder } = world;
  const fs = process.getBuiltinModule('node:fs/promises');
  jest.useFakeTimers();
  using armed = spyOn(globalThis, 'setTimeout');
  using cleared = spyOn(globalThis, 'clearTimeout');
  // whether each retry armed so far was let go
  const retries = (): boolean[] =>
    armed.mock.results
      .filter((_made, at) => armed.mock.calls[at]?.[1] === HELD_RETRY_MS)
      .map(({ value }) => cleared.mock.calls.some(([timer]) => timer === value));
  try {
    const { running, stderr, stdout, stop, tell } = await started(world);
    await stdout.until((text) => text.includes('held: 1 '));
    // a turn of the event loop, by which the round that said so has armed its retry
    await fs.stat(world.root);
    expect(retries()).toEqual([false]);
    tell(...world.finish());
    jest.advanceTimersByTime(DEBOUNCE_MS);
    await stdout.until((text) => text.includes('idle'));
    expect(retries()).toEqual([true]);
    stop.abort();
    expect([await running, stderr.text()]).toEqual([0, '']);
  } finally {
    jest.useRealTimers();
    holder.kill();
  }
});

test('--forever whose every file goes walks nothing and says so once, keeping the records of what Git still tracks; it goes on when one is back or newly tracked', async () => {
  const world = await rested({ 'a.ts': 'a\n' });
  const { repository, root } = world;
  const fs = process.getBuiltinModule('node:fs/promises');
  const [file, index] = [`${repository}/a.ts`, `${repository}/.git/index`];
  const EMPTY = 'idle: no file is left under the scopes, nothing walked until one is\n';
  const IDLE = 'idle: nothing left to deepen\n';
  const { running, stderr, stdout, stop, tell } = await started(world);
  const untilSaid = async (line: string, times: number): Promise<void> =>
    stdout.until((text) => count(text, line) === times);
  try {
    await untilSaid(IDLE, 1);
    // gone from the worktree alone, mid-save, then back: every record stands, so nothing is walked again
    await fs.rm(file);
    tell(file);
    await untilSaid(EMPTY, 1);
    await Bun.write(file, 'a\n');
    tell(file);
    await untilSaid(IDLE, 2);
    await Bun.$`git -C ${repository} rm -q --cached a.ts`;
    tell(index);
    await untilSaid(EMPTY, 2);
    expect(await Bun.file(`${root}/calls`).exists()).toBe(false);
    await Bun.write(`${repository}/b.ts`, 'b\n');
    await Bun.$`git -C ${repository} add b.ts`;
    tell(index);
    await stdout.until((text) => text.includes('file b.ts 0 findings\n'));
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
});

test('--forever idle is woken by a ledger change: a focus record removed is deepened again', async () => {
  const world = await rested({ 'a.ts': 'a\n' });
  const { running, stderr, stdout, stop, tell } = await started(world);
  const fs = process.getBuiltinModule('node:fs/promises');
  try {
    await stdout.until((text) => text.includes('idle'));
    const units = `${world.repository}/.git/line-walk/units`;
    expect(stdout.text()).not.toContain('file a.ts [line]');
    await fs.rm(`${units}/${recordName({ focus: 'line', unit: 'a.ts' })}`);
    tell(`${units}/${recordName({ focus: 'line', unit: 'a.ts' })}`);
    await stdout.until((text) => text.includes('file a.ts [line] 0 findings\n'));
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
});

test('--forever lists again when an untracked .gitattributes changes what is marked: a file it unmarks is walked', async () => {
  const world = await rested({
    '.gitattributes': 'sub/gen.ts linguist-generated\n',
    'a.ts': 'a\n',
    'sub/gen.ts': 'g\n',
  });
  const { running, stderr, stdout, stop, tell } = await started(world);
  try {
    await stdout.until((text) => text.includes('idle'));
    expect(stdout.text()).not.toContain('file sub/gen.ts');
    // never added: Git reads a worktree .gitattributes whether or not it is tracked
    await Bun.write(`${world.repository}/sub/.gitattributes`, 'gen.ts -linguist-generated\n');
    tell(`${world.repository}/sub/.gitattributes`);
    await stdout.until((text) => text.includes('file sub/gen.ts 0 findings\n'));
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
});

test("--forever lists again when the Git directory's info/attributes changes what is marked: a file it unmarks is walked", async () => {
  const world = await rig({ 'a.ts': 'a\n', 'gen.ts': 'g\n' });
  const attributes = `${world.repository}/.git/info/attributes`;
  await Bun.write(attributes, 'gen.ts linguist-generated\n');
  const { running, stderr, stdout, stop, tell } = await started(world);
  try {
    await stdout.until((text) => text.includes('idle'));
    expect(stdout.text()).not.toContain('file gen.ts');
    await Bun.write(attributes, '');
    tell(attributes);
    await stdout.until((text) => text.includes('file gen.ts 0 findings\n'));
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
});

// a `finding` file's content, three lines; the line fake.ts's first finding of it names; the identity hex a report shows
const FINDING = 'a\nb\nc\n';
const LINE = 3;
const SHOWN = 8;
// finding.ts's walks after its change: the plain re-walk, then its two rungs and structure
const FOCI_AFTER = 4;

/**
a finding marked `mark` at `rung`, judged by `verdict` for `reason`
*/
const judgedOf = (
  rung: string,
  mark: string,
  [verdict, reason]: readonly ['accept' | 'reject', string],
): Finding => ({ proposal: `p${mark}`, reason, rung, verdict, what: `w${mark}`, why: `y${mark}` });

test('--forever deepens past the fixed point, oldest unit first, one focus at a time, then idles once', async () => {
  const world = await rig({ 'finding.ts': FINDING });
  await invoke(world.env, [world.repository, '--jobs', '1']);
  // a record written before the write count, finding.ts's as an older ledger holds it, reads as the oldest
  const state = `${world.repository}/.git/line-walk`;
  const plain = await load(state, 'finding.ts');
  await save(state, { ...(plain ?? recordOf('finding.ts')), written: undefined });
  const { running, stderr, stdout, stop } = await started(world, {
    flags: ['--jobs', '1'],
  });
  try {
    await stdout.until((text) => text.includes('idle'));
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
  expect(stdout.text()).toBe(
    [
      'fixed point after 1 pass: 0 walked, 0 errors',
      'file finding.ts [line] 1 findings',
      'file finding.ts [file] 1 findings',
      'file finding.ts [structure] 1 findings',
      'directory . [directory] 0 findings',
      'directory . [structure] 0 findings',
      'walk stack:. [stack] 1 findings',
      'idle: nothing left to deepen',
      '',
    ].join('\n'),
  );
});

test('--forever thinks at --breadth on its first pass and at --depth on every deepening', async () => {
  const world = await rig({ 'finding.ts': FINDING });
  const flags = ['finding.ts', '--jobs', '1', '--breadth', 'low', '--depth', 'high'];
  const { running, stderr, stdout, stop } = await started(world, { flags });
  try {
    await stdout.until((text) => text.includes('idle'));
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
  // finding.ts and the stack walk, one at a time, then their four foci
  const made = await calls(world.root);
  const thought = made.map(({ argv }) => argv[argv.indexOf('--thinking') + 1]);
  expect(thought).toEqual(['low', 'low', 'high', 'high', 'high', 'high']);
});

test("--forever briefs a deepening with every earlier finding of its unit, open or judged, a verdict's reason beside it", async () => {
  const world = await rig({ 'finding.ts': FINDING });
  await invoke(world.env, [world.repository, '--jobs', '1']);
  const line = identityOf({ line: LINE, proposal: 'p1', rung: 'line', what: 'w1', why: 'y1' });
  const accept = ['--verdict', 'finding.ts', `1@${line.slice(0, SHOWN)}`, 'accept', 'fewer tokens'];
  const judged = await invoke(world.env, [world.repository, ...accept]);
  expect(judged.code).toBe(0);
  const { running, stderr, stdout, stop } = await started(world, {
    flags: ['--jobs', '1'],
  });
  try {
    await stdout.until((text) => text.includes('idle'));
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
  const made = await calls(world.root);
  const structure = made
    .map(({ argv }) => argv.at(-1) ?? '')
    .find((prompt) => prompt.includes('Unit: finding.ts (file)\n\nWalk only this: structure.'));
  expect(structure).toContain(
    [
      "This unit's earlier proposals, open or judged; propose none of them again:",
      '',
      '- [line] 3 w1 → p1 (accept: fewer tokens)',
      '- [file] w2 → p2 (open)',
      '- [line] 6 w4 → p4 (open)',
      '- [line] wline → pline (open)',
      '- [file] wfile → pfile (open)',
      '',
    ].join('\n'),
  );
});

// a finding this long is cut to a brief's 1024 characters a line, and a history of thirty past the list's 16,384
const HUGE = 1024;
const HISTORY = 30;

test("--forever's brief too long for its bound is cut from the oldest history: each finding the unit's records hold now stays, open or judged, one the history holds too told once, among them", async () => {
  const world = await rested({ 'finding.ts': FINDING });
  const state = `${world.repository}/.git/line-walk`;
  const plain = (await load(state, 'finding.ts')) ?? recordOf('finding.ts');
  const again = judgedOf('line', 'again', ['accept', 'kept']);
  const old = Array.from({ length: HISTORY - 1 }, (_unused, at) =>
    judgedOf('line', `old${at}-${'x'.repeat(HUGE)}`, ['reject', 'moot']),
  );
  const open = { proposal: 'pnow', rung: 'file', what: 'wnow', why: 'ynow' };
  // the judged finding the oldest of the history as well, as a deepening killed between its two writes leaves it
  await save(state, { ...plain, findings: [again, open], history: [again, ...old] });
  const fs = process.getBuiltinModule('node:fs/promises');
  await fs.rm(`${state}/units/${recordName({ focus: 'structure', unit: 'finding.ts' })}`);
  const { running, stderr, stdout, stop } = await started(world);
  try {
    await stdout.until((text) => text.includes('idle'));
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
  const made = await calls(world.root);
  expect(made).toHaveLength(1);
  const prompt = made[0]?.argv.at(-1) ?? '';
  expect(prompt).toMatch(/\n\n- … \d+ older cut \(\d+ chars\)\n- \[line\] wold/u);
  expect(prompt).toContain(
    'x…\n- [line] wagain → pagain (accept: kept)\n- [file] wnow → pnow (open)\n\n',
  );
  expect([count(prompt, 'wagain'), count(prompt, 'wold0-')]).toEqual([1, 0]);
});

test("a deepening over a judged finding of an earlier digest carries the verdict into the unit's clean plain record first, so it outlives its own record's rewrite", async () => {
  const world = await rested({ 'finding.ts': FINDING });
  const state = `${world.repository}/.git/line-walk`;
  const structure = { focus: 'structure', unit: 'finding.ts' };
  const judged = judgedOf('structure', 's', ['reject', 'moot']);
  await save(state, { ...structure, digest: 'older', findings: [judged], written: 1 });
  const { running, stderr, stdout, stop } = await started(world, { flags: ['--walks', '4'] });
  try {
    await stdout.until((text) => text.includes('idle'));
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
  expect(count(stdout.text(), 'file finding.ts [structure] 1 findings\n')).toBe(1);
  expect(await load(state, 'finding.ts')).toMatchObject({
    digest: sha256(FINDING),
    findings: [],
    history: [{ ...judged, written: 1 }],
  });
});

test("a unit's judged history past its thirty drops the oldest walk's, whichever record holds it, and tells the newest last", () => {
  const unit = 'a.ts';
  const moot = ['reject', 'moot'] as const;
  const old = Array.from({ length: HISTORY }, (_unused, at) => judgedOf('file', `old${at}`, moot));
  const newest = judgedOf('file', 'new', moot);
  const [dropped, again, ...rest] = old;
  // the plain record, read first, is the last walked
  const plain = { digest: 'd', findings: [newest], unit, written: 2 };
  const focused = { digest: 'd', findings: old, focus: 'line', unit, written: 1 };
  const history = historyOf([plain, focused]);
  expect(history).toMatchObject([{ ...again }, ...rest, newest]);
  expect(history).not.toContainEqual({ ...dropped, written: 1 });
  // the same from the history that carried them, a finding told again counted once, at its newest
  const later = { ...plain, findings: old.slice(1, 2), history, written: HISTORY };
  expect(historyOf([later])).toMatchObject([...rest, newest, { ...again }]);
});

test("a deepening whose unit's plain record went after the round read it keeps the verdict it walks over, in its own record's history", async () => {
  const world = await rested({ 'finding.ts': FINDING });
  const state = `${world.repository}/.git/line-walk`;
  const units = `${state}/units`;
  const structure = { focus: 'structure', unit: 'finding.ts' };
  const judged = judgedOf('structure', 's', ['reject', 'moot']);
  const { running, stderr, stdout, stop, tell } = await started(world);
  try {
    await stdout.until((text) => text.includes('idle'));
    // as a rival's pass on another listing forgets it, its event not heard yet
    const fs = process.getBuiltinModule('node:fs/promises');
    await fs.rm(`${units}/${recordName({ unit: 'finding.ts' })}`);
    await save(state, { ...structure, digest: 'older', findings: [judged] });
    tell(`${units}/${recordName(structure)}`);
    await stdout.until((text) => text.includes('file finding.ts [structure] 1 findings\n'));
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
  expect(await load(state, 'finding.ts', 'structure')).toMatchObject({
    digest: sha256(FINDING),
    history: [judged],
  });
});

test('--forever keeps the record of a file tracked since its last listing, whose index event was lost', async () => {
  const world = await rested({ 'a.ts': 'a\n' });
  const { repository } = world;
  const state = `${repository}/.git/line-walk`;
  const { running, stderr, stdout, stop, tell } = await started(world);
  const open = { proposal: 'p', rung: 'file', what: 'w', why: 'y' };
  try {
    await stdout.until((text) => text.includes('idle'));
    // tracked, and walked by a rival, the index never told of; then a round, woken by the record and an edit
    await Bun.write(`${repository}/new.ts`, 'n\n');
    await Bun.$`git -C ${repository} add new.ts`;
    await save(state, { digest: 'd', findings: [open], unit: 'new.ts' });
    await Bun.write(`${repository}/a.ts`, 'changed\n');
    tell(`${state}/units/${recordName({ unit: 'new.ts' })}`, `${repository}/a.ts`);
    await stdout.until((text) => text.includes('file a.ts 0 findings\n'));
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
  expect(stdout.text()).not.toContain('forgot');
  expect(await load(state, 'new.ts')).toMatchObject({ findings: [open] });
});

test("--forever reopens a changed file's foci, its re-walk and each deepening briefed with the unit's judged history, a focus's verdict included", async () => {
  const world = await rig({ 'finding.ts': FINDING });
  const state = await ledgerOf(`${world.repository}/.git`);
  // every (unit, focus) fresh at its digest, so the run idles at once: finding.ts's plain finding accepted, its
  // structure finding rejected
  const file = sha256(FINDING);
  const top = sha256(`finding.ts\0${file}`);
  const seeds: UnitRecord[] = [
    {
      digest: file,
      findings: [judgedOf('file', '1', ['accept', 'fewer tokens'])],
      unit: 'finding.ts',
    },
    { digest: file, findings: [], focus: 'line', unit: 'finding.ts' },
    { digest: file, findings: [], focus: 'file', unit: 'finding.ts' },
    {
      digest: file,
      findings: [judgedOf('structure', 's', ['reject', 'moot'])],
      focus: 'structure',
      unit: 'finding.ts',
    },
    { digest: top, findings: [], unit: '.' },
    { digest: top, findings: [], focus: 'directory', unit: '.' },
    { digest: top, findings: [], focus: 'structure', unit: '.' },
    { digest: top, findings: [], unit: 'stack:.' },
    { digest: top, findings: [], focus: 'stack', unit: 'stack:.' },
  ];
  await Promise.all(seeds.map(async (record, at) => save(state, { ...record, written: at + 1 })));
  const { running, stderr, stdout, stop, tell } = await started(world);
  try {
    await stdout.until((text) => text.includes('idle'));
    expect(stdout.text()).toBe(
      'fixed point after 1 pass: 0 walked, 0 errors\nidle: nothing left to deepen\n',
    );
    await Bun.write(`${world.repository}/finding.ts`, 'changed\n');
    tell(`${world.repository}/finding.ts`);
    await stdout.until(isIdleAgain);
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
  expect(count(stdout.text(), 'file finding.ts [structure] 1 findings\n')).toBe(1);
  expect(count(stdout.text(), 'walk stack:. [stack] 1 findings\n')).toBe(1);
  const made = await calls(world.root);
  const rewalks = made
    .map(({ argv }) => argv.at(-1) ?? '')
    .filter((prompt) => prompt.includes('Unit: finding.ts (file)'));
  expect(rewalks).toHaveLength(FOCI_AFTER);
  for (const prompt of rewalks) {
    expect(prompt).toContain('- [file] w1 → p1 (accept: fewer tokens)');
    expect(prompt).toContain('- [structure] ws → ps (reject: moot)');
  }
});

// the timer's wakes a run stopped by its signal would still take, a minute apart
const WAKES_AFTER = 3;

test('--forever stopped by its signal before --until arms its timer toward --until no more: no wake reads the clock after the run', async () => {
  const world = await rig({ 'a.ts': 'a\n' });
  const reads = { count: 0 };
  jest.useFakeTimers();
  try {
    const { running, stdout, stop } = await started(world, {
      flags: ['--until', '23:59'],
      now: () => {
        reads.count += 1;
        return Date.now();
      },
    });
    await stdout.until((text) => text.includes('idle'));
    stop.abort();
    expect(await running).toBe(0);
    reads.count = 0;
    jest.advanceTimersByTime(WAKE_MS * WAKES_AFTER);
    expect(reads.count).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});
