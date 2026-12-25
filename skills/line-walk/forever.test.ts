// End-to-end checks on --forever's turns, each called a round below where it has no number, the driver in-process through `run` on the rig's fake walkers: what a
// round woken by the watch reads, and how the run ends when its watch or a timer misbehaves. A test tells the run its
// file events itself (rig.ts's teller, or fs.watch replaced) and never waits on macOS for one: it loses and delays them
// machine-wide while its fseventsd is busy ⁅measured 2026-12-23 · beside a cargo-mutants run, four processes each writing
// a file every 10 ms for 80 s: 14 % of their events never heard, the same seconds in all four, and one 32 s late⁆.
import { expect, jest, onTestFinished, spyOn, test } from 'bun:test';
import { WAKE_MS, boundOf } from './bound';
import { COMBINING_ACUTE, E_ACUTE, NUL } from './characters';
import { DEBOUNCE_MS, HELD_RETRY_MS, REREAD_MS } from './forever';
import {
  type Finding,
  type UnitRecord,
  all,
  historyOf,
  identityOf,
  ledgerOf,
  load,
  recordName,
  save,
  sha256,
} from './ledger';
import {
  GIT,
  SKILL,
  banner,
  calls,
  count,
  holding,
  invoke,
  removed,
  rig,
  scratchDirectory,
  settled,
  shortSkill,
  stream,
  teller,
  toldOf,
} from './rig';
import { run } from './run';
import { dropListing, ledgerEvent, recordsIn, seenOf } from './seen';
import { escaped } from './shown';
import { type Unit, byCodeUnit, unitsOf } from './units';

const ENTRY = `${SKILL}/walk.ts`;
const JOBS = '4';
// what a record's file starts with, as save writes it
const RECORD = '{\n  "digest"';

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
a rig on `files` whose every unit is recorded fresh (rig.ts's settled), so a --forever run over it idles at once and
walks only what an event reaches
*/
const rested = async (files: Record<string, string>): ReturnType<typeof rig> => {
  const world = await rig(files);
  await settled(world);
  return world;
};
/**
each focus of `world`'s tree as it now stands recorded fresh but `unit`'s file rung, its record gone, so a round an edit
wakes deepens that one and rests again; the records' paths, to tell
*/
const deepenedBut = async (
  world: Awaited<ReturnType<typeof rig>>,
  unit: string,
  scopes?: readonly string[],
): Promise<string[]> => {
  await settled(world, { only: 'foci', scopes });
  const fs = process.getBuiltinModule('node:fs/promises');
  const units = `${world.repository}/.git/line-walk/units`;
  const gone = `${units}/${recordName({ focus: 'file', unit })}`;
  await fs.rm(gone);
  const names = await fs.readdir(units);
  return [gone, ...names.map((name) => `${units}/${name}`)];
};
/**
whether the run came to rest again: idle is said once a rest, so a second one follows a round an event woke
*/
const isIdleAgain = (text: string): boolean => count(text, 'idle') > 1;
/**
whether a pass an event woke has walked all it had to, told before its deepening, where a test of that ends the run
*/
const isWalkedAgain = (text: string): boolean => count(text, ' errors\n') > 1;
/**
`world`'s stack walk answering no finding, so no proposal holds its round open and a change is walked at once
*/
const quieted = async ({ root }: Pick<Awaited<ReturnType<typeof rig>>, 'root'>): Promise<void> => {
  const kept = JSON.stringify({ findings: [], unit: 'stack:.' });
  const answers = { 'stack:.': kept, 'stack:. [stack]': kept };
  await Bun.write(`${root}/answers.json`, JSON.stringify(answers));
};

const MINUTE_MS = 60_000;
const OWNED = 0o755;
const READ_ONLY = 0o555;
const TEN_MINUTES_MS = 600_000;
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
  await Bun.write(`${world.repository}/new.ts`, 'n\n');
  await Bun.$`git -C ${world.repository} add new.ts`;
  // the edit named, the index's change by a gap alone, as the OS tells one
  for (const [at, name] of ['a.ts', undefined].entries()) {
    const hear = made[at]?.at(-1);
    if (typeof hear === 'function') {
      Reflect.apply(hear, undefined, ['change', name]);
    }
  }
  await stdout.until(isWalkedAgain);
  expect(count(stdout.text(), 'file a.ts 0 findings\n')).toBe(1);
  expect(count(stdout.text(), 'file new.ts 0 findings\n')).toBe(1);
  watcher.emit('error', new Error('deaf'));
  expect(await running).toBe(1);
  expect(stderr.text()).toBe('line-walk: its watch failed: Error: deaf\n');
  expect(stdout.text()).toEndWith('ended: its watch failed\n');
  expect(closes.count).toBe(WATCHES);
});

/**
a gap told by --forever's own timer, `wait` from now, and its burst's wait run out
*/
const reread = (wait = TEN_MINUTES_MS): void => {
  jest.advanceTimersByTime(wait);
  jest.advanceTimersByTime(DEBOUNCE_MS);
};

const SETTLED = '0 walked, 0 errors\nsettled at round 1 · . · 0 files changed since\n';
const AT_REST = `${SETTLED}idle: nothing left to deepen\n`;

test('--forever at rest reads everything again within ten minutes, and says nothing when it finds nothing', async () => {
  const world = await rested({ 'a.ts': 'a\n' });
  const git = `${world.root}/bin/git`;
  await Bun.write(git, `#!/bin/sh\necho "$3" >> "$HOME/git-calls.told"\nexec ${GIT[0]} "$@"\n`);
  await Bun.$`chmod 755 ${git}`;
  const listings = await toldOf(`${world.root}/git-calls`);
  jest.useFakeTimers();
  try {
    const { running, stderr, stdout, stop } = await started(world);
    await stdout.until((text) => text.includes('idle'));
    const before = count(listings.text(), 'ls-files');
    reread();
    await listings.until((text) => count(text, 'ls-files') > before);
    // the run ends once the round reading again has
    stop.abort();
    expect([await running, stderr.text(), stdout.text()]).toEqual([0, '', AT_REST]);
  } finally {
    jest.useRealTimers();
  }
});

test('--forever at rest finds within ten minutes what no event told: an edit, a file newly tracked, a record gone', async () => {
  const world = await rested({ 'a.ts': 'a\n', 'b.ts': 'b\n' });
  const fs = process.getBuiltinModule('node:fs/promises');
  const record = recordName({ focus: 'line', unit: 'b.ts' });
  jest.useFakeTimers();
  try {
    const { running, stderr, stdout, stop } = await started(world);
    // at rest, no round in flight: one would read the edits half made, and its walks outlive no ten minutes told at once
    await stdout.until((text) => text.includes('idle'));
    await Bun.write(`${world.repository}/a.ts`, 'changed\n');
    await Bun.write(`${world.repository}/new.ts`, 'n\n');
    await Bun.$`git -C ${world.repository} add new.ts`;
    // the foci of the tree as edited walked, as by a rival no event told of, but the one whose record goes: five walks here, not fourteen
    await settled(world, { only: 'foci' });
    await fs.rm(`${world.repository}/.git/line-walk/units/${record}`);
    reread();
    await stdout.until(isIdleAgain);
    stop.abort();
    expect([await running, stderr.text()]).toEqual([0, '']);
    const said = stdout.text();
    expect(said).toStartWith(AT_REST);
    expect(count(said, 'file a.ts 0 findings\n')).toBe(1);
    expect(count(said, 'file b.ts [line] 0 findings\n')).toBe(1);
    expect(count(said, 'file new.ts 0 findings\n')).toBe(1);
  } finally {
    jest.useRealTimers();
  }
});

test('--forever going on round after round finds what no event told too, without coming to rest first', async () => {
  const world = await rig({ 'a.ts': 'a\n' });
  await quieted(world);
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
  // the file alone and its walk, not the top's too, each a process
  const scopes = ['a.ts'];
  const world = await rig({ 'a.ts': 'a\n' });
  await settled(world, { scopes });
  // Git on the PATH logging each call's subcommand (after `-C <repo>`) before it runs the rig's, never /usr/bin's, a launcher that finds Git again each call
  await Bun.write(
    `${world.root}/bin/git`,
    `#!/bin/sh\necho "$3" >> "$HOME/git-calls"\nexec ${GIT[0]} "$@"\n`,
  );
  await Bun.$`chmod 755 ${`${world.root}/bin/git`}`;
  const { running, stderr, stdout, stop, tell } = await started(world, { flags: scopes });
  try {
    await stdout.until((text) => text.includes('idle'));
    await Bun.write(`${world.repository}/a.ts`, 'changed\n');
    // one focus left to deepen, its fixture's own calls logged before the run is told
    const records = await deepenedBut(world, 'a.ts', scopes);
    const before = await Bun.file(`${world.root}/git-calls`).text();
    expect(before).toContain('ls-files\ncheck-attr\n');
    tell(`${world.repository}/a.ts`, ...records);
    await stdout.until(isIdleAgain);
    const after = await Bun.file(`${world.root}/git-calls`).text();
    expect(after.slice(before.length)).toBe('');
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
});

test('--forever re-derives only what an event reached: a turn woken by a record gone reads no record of a unit it did not reach', async () => {
  const world = await rested({ 'a.ts': 'a\n', 'other/b.ts': 'b\n' });
  const parses = spyOn(JSON, 'parse');
  const { running, stderr, stdout, stop, tell } = await started(world);
  try {
    await stdout.until((text) => text.includes('idle'));
    parses.mockClear();
    const gone = `${world.repository}/.git/line-walk/units/${recordName({ focus: 'line', unit: 'a.ts' })}`;
    await Bun.file(gone).delete();
    tell(gone);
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
the units of a tree of `paths`, those `marked` vendored, listed and digested already as a --forever run keeps them
*/
const unitsIn = async (paths: readonly string[], marked: readonly string[]): Promise<Unit[]> => {
  const said = stream().write;
  const seen = Object.assign(seenOf(), {
    digests: new Map(paths.map((path) => [path, 'd'])),
    listing: { marked: new Set(marked), paths },
  });
  const { units } = await unitsOf({
    io: { env: {}, now: Date.now, skill: SKILL, stderr: said, stdout: said },
    ladder: { files: ['line'], ranks: [], text: '', walks: [] },
    repository: '/',
    scopes: ['.'],
    seen,
    timeout: 1,
  });
  return units;
};

/**
a run's clock in this process's zone, started at `time` and running, its reads after the first `boot` ms on, as an oMLX
boot that long would leave them
*/
const clockAt = (time: string, boot = 0): (() => number) => {
  const zone = Temporal.Now.timeZoneId();
  const [start, origin] = [
    Temporal.PlainDateTime.from(`2026-01-01T${time}`).toZonedDateTime(zone).epochMilliseconds,
    Date.now(),
  ];
  const reads = { count: 0 };
  return () => {
    reads.count += 1;
    return start + Date.now() - origin + (reads.count > 1 ? boot : 0);
  };
};

const endedOf = (left: string, round: string): string =>
  `0 walked, ${left} left unwalked: the run ended, 0 errors\nround ${round} · 0 files changed since\nended: --until 10:00\n`;
test('--forever ends by itself, cleanly, at --until, local time from the run clock, read before oMLX boots and before each walk, its walks in flight ended unwalked', async () => {
  const { env, repository, root } = await rig({ 'fail.ts': 'f\n', 'hang.ts': 'h\n' });
  const until = [repository, '--forever', '--walker', 'pi', '--jobs', '1', '--until', '10:00'];
  // a second before 10:00 and a two-second boot: the deadline passed while oMLX booted, so nothing is walked
  const BOOT_MS = 2000;
  expect(await invoke(env, until, { now: clockAt('09:59:59', BOOT_MS) })).toEqual({
    code: 0,
    stderr: '',
    // the two files, the top and the walk
    stdout: endedOf('4', '1 not settled: 4 to walk · .'),
  });
  expect(await Bun.file(`${root}/calls`).exists()).toBe(false);
  // the deadline comes mid-walk, its timer advanced once hang.ts's walker runs: the walk is ended, its unit left
  // unwalked, not erred
  // from 09:59:59.700 to 10:00
  const TO_DEADLINE_MS = 300;
  jest.useFakeTimers();
  try {
    const walking = await toldOf(`${root}/calls`);
    const running = invoke(env, [...until, 'hang.ts', '--timeout', '60'], {
      now: clockAt('09:59:59.700'),
    });
    await walking.until((text) => text !== '');
    jest.advanceTimersByTime(TO_DEADLINE_MS);
    const stdout = endedOf('2', '2 not settled: 2 to walk · hang.ts');
    expect(await running).toEqual({ code: 0, stderr: '', stdout });
  } finally {
    jest.useRealTimers();
  }
  expect(await load(`${repository}/.git/line-walk`, 'hang.ts')).toBeUndefined();
  // at 10:00 itself, the next 10:00 is tomorrow's, so the cap ends it
  const tomorrow = await invoke(env, [...until, '--walks', '1'], { now: clockAt('10:00') });
  expect(tomorrow.stdout).toBe(
    'file fail.ts error\n1 walked, 3 left unwalked: the run ended, 1 errors\nround 1 not settled: 4 to walk · . · 0 files changed since\nended: the walk cap, 1 walks\n',
  );
});

test("a round's units cost what the tree holds, never its files again for each directory or each file of one", async () => {
  // scanned or copied so, either tree takes a minute
  const DIRECTORIES = 20_000;
  const FILES = 200_000;
  const deep = Array.from({ length: DIRECTORIES }, (_unused, at) => `d${at}/v`);
  const flat = Array.from({ length: FILES }, (_unused, at) => `f${at}`);
  const vendored = await unitsIn([...deep, 'a.ts'], deep);
  expect(vendored.map(({ marked, unit }) => [unit, marked.length])).toEqual([
    ['a.ts', 0],
    ['.', DIRECTORIES],
  ]);
  expect(vendored.at(-1)?.marked).toEqual(deep);
  expect(await unitsIn(flat, [])).toHaveLength(FILES + 1);
});

const GIT_TIMEOUT = 60;
test('a listing an event drops while Git makes it is not kept, so the next round lists again', async () => {
  const { env, repository } = await rig({ 'a.ts': 'a\n' });
  const [said, seen] = [stream().write, seenOf()];
  const listing = unitsOf({
    io: { env, now: Date.now, skill: SKILL, stderr: said, stdout: said },
    ladder: { files: ['line'], ranks: [], text: '', walks: [] },
    repository,
    scopes: ['.'],
    seen,
    timeout: GIT_TIMEOUT,
  });
  dropListing(seen);
  const { units } = await listing;
  expect([units.length, seen.listing]).toEqual([2, undefined]);
});

/**
a record of `unit`, empty
*/
const recordOf = (unit: string): UnitRecord => ({ digest: 'd', findings: [], unit });

// a gap, an event naming no file, comes from the OS, which raises none on demand, or from the ten-minute re-read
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
  // a record half written, as its rename waits: no whole one to read
  const part = `${recordName(recordOf('c'))}.1.part`;
  await Bun.write(`${state}/units/${part}`, '{');
  ledgerEvent(seen, part);
  ledgerEvent(seen, recordName(recordOf('b')));
  const named = await units();
  ledgerEvent(seen);
  expect([named, await units()]).toEqual([
    ['a', 'b'],
    ['a', 'b', 'c'],
  ]);
  // nor does the whole read leave a name told before it to read again, which a held round takes for a change
  ledgerEvent(seen, recordName(recordOf('a')));
  ledgerEvent(seen);
  await units();
  expect(seen.touched.size).toBe(0);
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
      // a burst's wait is its own, from its first event, and past the cap none at all
      using armed = spyOn(globalThis, 'setTimeout');
      tell(`${world.repository}/a.ts`);
      clock.now += BURST_MS * BURST_EVENTS;
      tell(`${world.repository}/a.ts`);
      expect(armed.mock.calls.map(([, wait]) => wait)).toEqual([DEBOUNCE_MS, 0]);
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
  for (const focus of ['line', 'file']) {
    expect(count(said, `file shallow.ts [${focus}]`)).toBe(1);
    expect(said).toContain(`file shallow.ts [${focus}] error\n`);
  }
  expect(stderr.text()).toContain('line-walk: shallow.ts [line]: pi exited 3: fake: too deep\n');
  const made = await calls(world.root);
  const brief = made
    .map(({ argv }) => argv.at(-1) ?? '')
    .find((prompt) => prompt.includes('Unit: shallow.ts (file)\n\nWalk only this: line.'));
  expect(brief).toContain('whose fix failed or was reverted:\n\n- none\n');
});

test('walk.ts --forever whose watch is refused at its start (the ledger removed while oMLX boots) closes the watches it made and exits 1', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const base = `${root}/state/line-walk/base`;
  // oMLX listens only once told through the FIFO, after the ledger is removed, however slow the removal
  await Bun.write(`${base}/mode`, 'gated\n');
  await Bun.$`mkfifo ${`${base}/listen`}`;
  const fs = process.getBuiltinModule('node:fs/promises');
  const booting = await toldOf(`${base}/calls`);
  const argv = [ENTRY, repository, '--forever', '--walker', 'pi', '--jobs', JOBS];
  const child = Bun.spawn([process.execPath, ...argv], { env, stderr: 'pipe', stdout: 'pipe' });
  await booting.until((text) => text !== '');
  await fs.rm(`${repository}/.git/line-walk/units`, { force: true, recursive: true });
  await fs.writeFile(`${base}/listen`, 'now\n');
  // a watch left open would hold the process past the test's timeout
  const [code, stderr] = await Promise.all([child.exited, child.stderr.text()]);
  expect(code).toBe(1);
  // the refusal alone: no round began, to fail on the ledger gone
  expect(stderr).toMatch(/^line-walk: Error: ENOENT[^\n]+\n$/u);
});

test.each(['', '/.git', '/.git/line-walk/units'])(
  '--forever whose repository%s is removed mid-run says its watch failed and ends, its rounds drained, its code 1',
  async (watched) => {
    const world = await rested({ 'a.ts': 'a\n' });
    const { running, stderr, stdout, tell } = await started(world);
    await stdout.until((text) => text.includes('idle'));
    const fs = process.getBuiltinModule('node:fs/promises');
    const gone = `${world.repository}${watched}`;
    await fs.rm(gone, { force: true, recursive: true });
    tell(`${world.repository}/.git`);
    expect(await running).toBe(1);
    expect(stderr.text()).toBe(`line-walk: its watch failed: ${gone} is gone\n`);
    expect(stdout.text()).toEndWith('ended: its watch failed\n');
  },
);

test("--forever sees an edit to a file whose name macOS's watch reports decomposed (NFD) while Git lists it composed (NFC)", async () => {
  const [composed, decomposed] = [`caf${E_ACUTE}.ts`, `cafe${COMBINING_ACUTE}.ts`];
  // written by its decomposed name, as a tool that decomposes leaves it on disk; Git lists it composed
  const world = await rested({ [decomposed]: 'c\n' });
  const { running, stderr, stdout, stop, tell } = await started(world);
  try {
    await stdout.until((text) => text.includes('idle'));
    await Bun.write(`${world.repository}/${decomposed}`, 'changed\n');
    tell(`${world.repository}/${decomposed}`);
    await stdout.until(isWalkedAgain);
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
    await stdout.until(isWalkedAgain);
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
        '\n2 walked, 1 claimed elsewhere, 0 errors\nround 1 not settled: 1 to walk · . · 0 files changed since\n',
      );
      expect(stdout.text()).toEndWith(
        'held: 1 claimed elsewhere, retried at the next ledger change or within a minute\n',
      );
      // killed, as a rival stopped mid-walk: its claim let go, no record written, nothing a watch hears
      holder.kill('SIGKILL');
      await holder.exited;
      jest.advanceTimersByTime(MINUTE_MS);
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

// a file's foci on the short skill: its two rungs
const FOCI = 2;
/**
a rested world of a.ts alone (rested), its `foci` unwalked and its claim held by `holder`, so a round of --forever is
held on it; `finish` writes the holder's records of them, at once, and gives their paths
*/
const heldOn = async (
  foci: readonly string[] = ['line', 'file'],
): Promise<
  Awaited<ReturnType<typeof rig>> & {
    finish: () => string[];
    holder: Awaited<ReturnType<typeof holding>>;
  }
> => {
  const world = await rested({ 'a.ts': 'a\n' });
  const fs = process.getBuiltinModule('node:fs');
  const ledger = `${world.repository}/.git/line-walk`;
  const records = foci.map((focus) => {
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

test("--forever held goes on at once when the ledger changed during the round: the holder's one record in, it idles with no wait for the retry", async () => {
  const world = await heldOn(['line']);
  const { holder } = world;
  // the clock stands still, so neither the retry nor a wake can bring the next round
  jest.useFakeTimers();
  using armed = spyOn(globalThis, 'setTimeout');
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
    // a record written while the run goes on wakes no round of its own
    expect(armed.mock.calls.map(([, wait]) => wait)).not.toContain(DEBOUNCE_MS);
  } finally {
    jest.useRealTimers();
    holder.kill();
  }
});

/**
each held round's retry told as it is armed, a line, and whether each timer of a wait armed was let go, till disposed
*/
const armings = (): Disposable &
  ReturnType<typeof stream> & { letGo: (wait: number) => boolean[] } => {
  const retries = stream();
  const arm = setTimeout;
  const made: { timer: unknown; wait: unknown }[] = [];
  const armed = spyOn(globalThis, 'setTimeout').mockImplementation(
    Object.assign((...asked: Parameters<typeof arm>) => {
      const timer = arm(...asked);
      made.push({ timer, wait: asked[1] });
      if (asked[1] === HELD_RETRY_MS) {
        retries.write('retry\n');
      }
      return timer;
    }, arm),
  );
  const cleared = spyOn(globalThis, 'clearTimeout');
  return {
    ...retries,
    letGo: (asked) =>
      made
        .filter(({ wait }) => wait === asked)
        .map(({ timer }) => cleared.mock.calls.some(([gone]) => gone === timer)),
    [Symbol.dispose]: (): void => {
      armed.mockRestore();
      cleared.mockRestore();
    },
  };
};

test('--forever woken during a round that goes on runs one round after it, never two at once', async () => {
  const world = await heldOn();
  world.holder.kill();
  await world.holder.exited;
  jest.useFakeTimers();
  using retries = armings();
  try {
    const { running, stderr, stdout, stop, tell } = await started(world);
    const woken = { isTold: false };
    await stdout.until((text) => {
      // within the write that tells the first deepening, so within its round, and the burst's wait run out there
      if (!woken.isTold && text.includes('[line]')) {
        woken.isTold = true;
        tell(`${world.repository}/a.ts`);
        jest.advanceTimersByTime(DEBOUNCE_MS);
      }
      return text.includes('idle');
    });
    // a turn of the event loop, by which the round that said so is over
    await Bun.file(`${world.repository}/a.ts`).stat();
    stop.abort();
    expect([await running, stderr.text()]).toEqual([0, '']);
    // two rounds at once pick one focus, and the second finds its unit claimed
    expect(stdout.text()).not.toContain('held');
    expect(count(stdout.text(), 'file a.ts [')).toBe(FOCI);
    // nor is a round that goes on, or one at rest with nothing held, retried
    expect(retries.text()).toBe('');
  } finally {
    jest.useRealTimers();
  }
});

test('--forever stopped while a held round is in flight hears nothing more and arms no retry after it, so no round follows the end', async () => {
  const world = await rig({ 'a.ts': 'a\n' });
  await ledgerOf(`${world.repository}/.git`);
  const holder = await holding(`${world.repository}/.git/line-walk/claims/${sha256('a.ts')}`);
  jest.useFakeTimers();
  using retries = armings();
  try {
    const { running, stderr, stop, tell } = await started(world);
    await retries.until((text) => text !== '');
    jest.advanceTimersByTime(HELD_RETRY_MS);
    // a wake pending as the run ends, let go at once, not once the round is over
    tell(`${world.repository}/a.ts`);
    stop.abort();
    // a microtask, so the end is read and the round's Git still running
    await Promise.resolve();
    expect(retries.letGo(DEBOUNCE_MS)).toEqual([true]);
    expect(() => {
      tell(`${world.repository}/a.ts`);
    }).toThrow('no watch hears ');
    expect([await running, stderr.text(), retries.text()]).toEqual([0, '', 'retry\n']);
  } finally {
    jest.useRealTimers();
    holder.kill();
  }
});

test('--forever stays held while the records a rival wrote are not told: its picks found fresh under their claim are retried, never taken for idle', async () => {
  const world = await heldOn();
  const { holder } = world;
  jest.useFakeTimers();
  using retries = armings();
  try {
    const { running, stderr, stdout, stop, tell } = await started(world);
    await retries.until((text) => count(text, 'retry') === 1);
    world.finish();
    holder.kill();
    await holder.exited;
    jest.advanceTimersByTime(HELD_RETRY_MS);
    await retries.until((text) => count(text, 'retry') === 2);
    // an event that changed nothing, its round held too
    tell(`${world.repository}/a.ts`);
    jest.advanceTimersByTime(DEBOUNCE_MS);
    await retries.until((text) => text === 'retry\nretry\nretry\n');
    stop.abort();
    expect([await running, stderr.text()]).toEqual([0, '']);
    // neither round said a thing: held already said, nothing walked
    expect(stdout.text()).toBe(
      `${SETTLED}held: 1 claimed elsewhere, retried at the next ledger change or within a minute\n`,
    );
    // the pending one let go at the end
    expect(retries.letGo(HELD_RETRY_MS)).toEqual([true, true, true]);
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
  using timers = armings();
  const { letGo } = timers;
  try {
    const { running, stderr, stdout, stop, tell } = await started(world);
    await stdout.until((text) => text.includes('held: 1 '));
    // a turn of the event loop, by which the round that said so has armed its retry
    await fs.stat(world.root);
    expect(letGo(HELD_RETRY_MS)).toEqual([false]);
    tell(...world.finish());
    // one wake a burst: each event lets the last one's go
    expect(letGo(DEBOUNCE_MS)).toEqual([true, false]);
    jest.advanceTimersByTime(DEBOUNCE_MS);
    // a microtask, so the round has begun and still reads the ledger
    await Promise.resolve();
    expect(letGo(HELD_RETRY_MS)).toEqual([true]);
    await stdout.until((text) => text.includes('idle'));
    // a wake pending as the run ends is let go too
    tell(`${world.repository}/a.ts`);
    stop.abort();
    expect([await running, stderr.text()]).toEqual([0, '']);
    expect(letGo(DEBOUNCE_MS).at(-1)).toBe(true);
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

test('--forever walks again a file it forgot once it is back, its record gone though no event said so; a deepening that cannot write its record is tried once', async () => {
  const world = await rig({ 'a.ts': 'a\n', 'b.ts': 'b\n' });
  await settled(world, { scopes: ['b.ts'] });
  const { repository } = world;
  const state = `${repository}/.git/line-walk`;
  const units = `${state}/units`;
  const findings: Finding[] = [
    { proposal: 'p', rung: 'file', weight: 'structure', what: 'w', why: 'y' },
  ];
  await save(state, { digest: sha256('b\n'), findings, unit: 'b.ts', written: 1 });
  const { running, stderr, stdout, stop, tell } = await started(world, { flags: ['b.ts'] });
  const fs = process.getBuiltinModule('node:fs/promises');
  try {
    await stdout.until((text) => text.includes('idle'));
    await removed(repository, 'b.ts');
    tell(`${repository}/.git/index`);
    await stdout.until((text) => text.includes('forgot b.ts: 1 open'));
    await Bun.write(`${repository}/b.ts`, 'b\n');
    await Bun.$`git -C ${repository} add b.ts`;
    tell(`${repository}/.git/index`, ...(await deepenedBut(world, 'b.ts', ['b.ts'])));
    await stdout.until((text) => text.includes('file b.ts 0 findings\n'));
    await stdout.until((text) => text.endsWith('idle: nothing left to deepen\n'));
    const line = recordName({ focus: 'line', unit: 'b.ts' });
    await fs.rm(`${units}/${line}`);
    await fs.chmod(units, READ_ONLY);
    tell(`${units}/${line}`);
    await stderr.until((text) => text !== '');
    const said = stdout.text();
    await stdout.until((text) => text.length > said.length && text.endsWith('deepen\n'));
  } finally {
    await fs.chmod(units, OWNED);
    stop.abort();
  }
  expect(await running).toBe(1);
  expect(count(stderr.text(), 'EACCES')).toBe(1);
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
// finding.ts's walks after its change: the plain re-walk, then its two rungs
const WALKS_AFTER = 1 + FOCI;

/**
a finding marked `mark` at `rung`, judged by `verdict` for `reason`
*/
const judgedOf = (
  rung: string,
  mark: string,
  [verdict, reason]: readonly ['accept' | 'reject', string],
): Finding => ({ proposal: `p${mark}`, reason, rung, verdict, what: `w${mark}`, why: `y${mark}` });

test('--forever deepens past a focus left for its open proposal, and no unit whose plain walk erred', async () => {
  const world = await rested({ 'a.ts': 'a\n', 'fail.ts': 'f\n' });
  const state = `${world.repository}/.git/line-walk`;
  const open: Finding = { proposal: 'p', rung: 'line', what: 'w', why: 'y' };
  const older = { digest: 'older', written: 1 };
  await save(state, { ...older, findings: [open], focus: 'line', unit: 'a.ts' });
  await save(state, { ...older, findings: [], focus: 'file', unit: 'a.ts' });
  await save(state, { ...older, findings: [], unit: 'fail.ts' });
  await save(state, { ...older, findings: [], focus: 'line', unit: 'fail.ts' });
  const { running, stdout, stop } = await started(world);
  await stdout.until((text) => text.includes('idle'));
  stop.abort();
  expect(await running).toBe(1);
  expect(stdout.text().match(/^file .+$/gmu)).toEqual([
    'file fail.ts error',
    'file a.ts [file] 0 findings',
  ]);
});

test('--forever whose round throws reports it once and rests, its code 1 for good, and goes on at the next event', async () => {
  const world = await rested({ 'a.ts': 'a\n' });
  const index = `${world.repository}/.git/index`;
  const whole = await Bun.file(index).bytes();
  const { running, stderr, stdout, stop, tell } = await started(world, {
    onWatched: () => {
      process.getBuiltinModule('node:fs').writeFileSync(index, 'corrupt');
    },
  });
  await stderr.until((text) => text.includes('\n'));
  // Git refused the index three times over, longer than a round begun at once would take to say so again
  const refused = `for at in 1 2 3; do git -C ${world.repository} ls-files 2>/dev/null; done; true`;
  await Bun.$`sh -c ${refused}`;
  await Bun.write(index, whole);
  await Bun.write(`${world.repository}/a.ts`, 'changed\n');
  tell(index, `${world.repository}/a.ts`);
  await stdout.until((text) => text.includes('idle'));
  stop.abort();
  expect(await running).toBe(1);
  expect(stderr.text()).toMatch(/^line-walk: Error: git ls-files: [^\n]+\n$/u);
  expect(stdout.text()).toContain('file a.ts 0 findings\n');
});

test('--forever deepens past the round, open proposals or not, oldest unit first, one focus at a time, no directory, then idles once', async () => {
  const world = await rig({ 'finding.ts': FINDING });
  await invoke(world.env, [world.repository, '--jobs', '1']);
  // a record written before the write count, the walk's as an older ledger holds it, reads as the oldest
  const state = `${world.repository}/.git/line-walk`;
  const plain = await load(state, 'stack:.');
  await save(state, { ...(plain ?? recordOf('stack:.')), written: undefined });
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
      '0 walked, 0 errors',
      'round 1 not settled: 4 to judge · . · 0 files changed since',
      'walk stack:. [stack] 1 findings',
      'file finding.ts [line] 1 findings',
      'file finding.ts [file] 1 findings',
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
  // finding.ts and the stack walk, one at a time, then their three foci
  const made = await calls(world.root);
  const thought = made.map(({ argv }) => argv[argv.indexOf('--thinking') + 1]);
  expect(thought).toEqual(['low', 'low', 'high', 'high', 'high']);
});

test("--forever briefs a deepening with every earlier finding of its unit, open or judged, a verdict's reason beside it", async () => {
  const world = await rig({ 'finding.ts': FINDING });
  await invoke(world.env, [world.repository, '--jobs', '1']);
  const line = identityOf({ line: LINE, proposal: 'p1', rung: 'line', what: 'w1' });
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
  const deepened = made
    .map(({ argv }) => argv.at(-1) ?? '')
    .find((prompt) => prompt.includes('Unit: finding.ts (file)\n\nWalk only this: file.'));
  expect(deepened).toContain(
    [
      'whose fix failed or was reverted:',
      '',
      '- [line] 3 w1 → p1 (accept fault: fewer tokens)',
      '- [file] w2 → p2 (open)',
      '- [line] 6 w4 → p4 (open)',
      '- [line] wline → pline (open)',
      '',
    ].join('\n'),
  );
  expect(count(deepened ?? '', 'w2 → p2')).toBe(1);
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
  await fs.rm(`${state}/units/${recordName({ focus: 'file', unit: 'finding.ts' })}`);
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
    'x… (reject: moot)\n- [line] wagain → pagain (accept fault: kept)\n- [file] wnow → pnow (open)\n\n',
  );
  expect([count(prompt, 'wagain'), count(prompt, 'wold0-')]).toEqual([1, 0]);
});

test("a deepening over a judged finding of an earlier digest carries the verdict into the unit's clean plain record first, so it outlives its own record's rewrite", async () => {
  const world = await rested({ 'finding.ts': FINDING });
  const state = `${world.repository}/.git/line-walk`;
  const focused = { focus: 'file', unit: 'finding.ts' };
  const judged = judgedOf('file', 's', ['reject', 'moot']);
  await save(state, { ...focused, digest: 'older', findings: [judged], written: 1 });
  const { running, stderr, stdout, stop } = await started(world, { flags: ['--walks', '4'] });
  try {
    await stdout.until((text) => text.includes('idle'));
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
  expect(count(stdout.text(), 'file finding.ts [file] 1 findings\n')).toBe(1);
  expect(await load(state, 'finding.ts')).toMatchObject({
    digest: sha256(FINDING),
    findings: [],
    history: [{ ...judged, written: 1 }],
  });
  // there alone, so it is carried once
  const deepened = await load(state, 'finding.ts', 'file');
  expect(deepened?.history).toBeUndefined();
});

test("a deepening ended between its two writes loses no verdict: the history is in the unit's plain record before the deepening's own is written over", async () => {
  const world = await rested({ 'finding.ts': FINDING });
  const state = `${world.repository}/.git/line-walk`;
  const judged = judgedOf('file', 's', ['reject', 'moot']);
  const focused = { focus: 'file', unit: 'finding.ts' };
  await save(state, { ...focused, digest: 'older', findings: [judged], written: 1 });
  const fs = process.getBuiltinModule('node:fs/promises');
  const { rename } = fs;
  using renames = spyOn(fs, 'rename')
    .mockImplementationOnce(rename)
    .mockRejectedValueOnce(new Error('EIO'));
  const { running, stderr } = await started(world, { flags: ['--walks', '1'] });
  expect([await running, stderr.text()]).toEqual([1, 'line-walk: finding.ts: Error: EIO\n']);
  expect(renames).toHaveBeenCalledTimes(2);
  expect(historyOf(await all(state))).toMatchObject([judged]);
});

test('a deepening is briefed with an earlier finding holding a NUL, escaped, so it walks', async () => {
  const world = await rested({ 'finding.ts': FINDING });
  const state = `${world.repository}/.git/line-walk`;
  const plain = (await load(state, 'finding.ts')) ?? recordOf('finding.ts');
  const open = { proposal: `p${NUL}`, rung: 'file', what: 'w', why: 'y' };
  await save(state, { ...plain, findings: [open] });
  const fs = process.getBuiltinModule('node:fs/promises');
  await fs.rm(`${state}/units/${recordName({ focus: 'file', unit: 'finding.ts' })}`);
  const { running, stderr } = await started(world, { flags: ['--walks', '1'] });
  expect([await running, stderr.text()]).toEqual([0, '']);
  const [made] = await calls(world.root);
  expect(made?.argv.at(-1)).toContain(`- [file] w → p${escaped(NUL)} (open)`);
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
  // one from before the count began is older than the first counted
  const counted = { ...plain, findings: [newest], written: 1 };
  const uncounted = { ...plain, findings: old.slice(0, 1), written: undefined };
  expect(historyOf([counted, uncounted])).toMatchObject([{ ...dropped }, newest]);
  // the same proposal judged otherwise since is one memory, its newest verdict's: by when it was judged, though the older stands in the later walk
  const rejudged = { ...newest, judged: HISTORY, reason: 'r', verdict: 'accept' as const };
  expect(historyOf([plain, { ...focused, findings: [rejudged] }])).toEqual([
    { ...rejudged, written: 1 },
  ]);
});

test("a deepening whose unit's plain record went after the round read it keeps the verdict it walks over, in its own record's history", async () => {
  const world = await rested({ 'finding.ts': FINDING });
  const state = `${world.repository}/.git/line-walk`;
  const units = `${state}/units`;
  const focused = { focus: 'file', unit: 'finding.ts' };
  const judged = judgedOf('file', 's', ['reject', 'moot']);
  const { running, stderr, stdout, stop, tell } = await started(world);
  try {
    await stdout.until((text) => text.includes('idle'));
    // as a rival's pass on another listing forgets it, its event not heard yet
    const fs = process.getBuiltinModule('node:fs/promises');
    await fs.rm(`${units}/${recordName({ unit: 'finding.ts' })}`);
    await save(state, { ...focused, digest: 'older', findings: [judged] });
    tell(`${units}/${recordName(focused)}`);
    await stdout.until((text) => text.includes('file finding.ts [file] 1 findings\n'));
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
  expect(await load(state, 'finding.ts', 'file')).toMatchObject({
    digest: sha256(FINDING),
    history: [judged],
  });
});

test('--forever keeps the record of a file tracked since its last listing, whose index event was lost', async () => {
  const world = await rested({ 'a.ts': 'a\n' });
  const { repository } = world;
  const state = `${repository}/.git/line-walk`;
  const { running, stderr, stdout, stop, tell } = await started(world);
  // held back, so it keeps no round waiting, and no fault, so its record would go with its unit
  const open: Finding = {
    held: true,
    proposal: 'p',
    rung: 'file',
    weight: 'structure',
    what: 'w',
    why: 'y',
  };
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
  const world = await rested({ 'finding.ts': FINDING });
  const state = `${world.repository}/.git/line-walk`;
  // every (unit, focus) fresh, so the run idles at once: finding.ts's plain finding accepted, its file rung's rejected
  const seeds = [
    { findings: [judgedOf('line', '1', ['accept', 'fewer tokens'])] },
    { findings: [judgedOf('file', 's', ['reject', 'moot'])], focus: 'file' },
  ];
  await Promise.all(
    seeds.map(async ({ findings, focus }) => {
      const plain = (await load(state, 'finding.ts', focus)) ?? recordOf('finding.ts');
      await save(state, { ...plain, findings });
    }),
  );
  const { running, stderr, stdout, stop, tell } = await started(world);
  try {
    await stdout.until((text) => text.includes('idle'));
    expect(stdout.text()).toBe(AT_REST);
    await Bun.write(`${world.repository}/finding.ts`, 'changed\n');
    tell(`${world.repository}/finding.ts`);
    await stdout.until(isIdleAgain);
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
  expect(count(stdout.text(), 'file finding.ts [file] 1 findings\n')).toBe(1);
  expect(count(stdout.text(), 'walk stack:. [stack] 1 findings\n')).toBe(1);
  const made = await calls(world.root);
  const rewalks = made
    .map(({ argv }) => argv.at(-1) ?? '')
    .filter((prompt) => prompt.includes('Unit: finding.ts (file)'));
  expect(rewalks).toHaveLength(WALKS_AFTER);
  for (const prompt of rewalks) {
    expect(prompt).toContain('- [line] w1 → p1 (accept fault: fewer tokens)');
    expect(prompt).toContain('- [file] ws → ps (reject: moot)');
  }
});

const DAY_MS = 86_400_000;
const HALF_MINUTE_MS = 30_000;
const NOON = Temporal.PlainTime.from('12:00');
/**
whether `timer` would hold the process open
*/
const isHolding = (timer: unknown): boolean =>
  typeof timer === 'object' &&
  timer !== null &&
  'hasRef' in timer &&
  typeof timer.hasRef === 'function' &&
  Reflect.apply(timer.hasRef, timer, []) !== false;

test("--until's end comes at the next such time strictly after the start, its timer armed at once, then a minute ahead at most, never holding the process open", () => {
  const zone = Temporal.Now.timeZoneId();
  const day = Temporal.PlainDate.from('2026-01-01');
  const { epochMilliseconds: noon } = day.toZonedDateTime({ plainTime: NOON, timeZone: zone });
  const { signal: stopped } = new AbortController();
  const boundAt = (start: number): ReturnType<typeof boundOf> =>
    boundOf({ until: NOON, walks: 1 }, { now: Date.now, started: start, stopped });
  jest.useFakeTimers({ now: noon - MINUTE_MS - HALF_MINUTE_MS });
  onTestFinished(() => {
    jest.useRealTimers();
  });
  using armed = spyOn(globalThis, 'setTimeout');
  const { signal, timed, why } = boundAt(Date.now());
  // the last armed, still to fire
  const isLastHolding = (): boolean => isHolding(armed.mock.results.at(-1)?.value);
  expect(isLastHolding()).toBe(false);
  jest.advanceTimersByTime(MINUTE_MS + HALF_MINUTE_MS - 1);
  expect(isLastHolding()).toBe(false);
  expect([signal.aborted, timed.aborted]).toEqual([false, false]);
  jest.advanceTimersByTime(1);
  expect([signal.aborted, timed.aborted, why()]).toEqual([true, true, '--until 12:00']);
  jest.advanceTimersByTime(MINUTE_MS);
  expect(armed.mock.calls.map(([, delay]) => delay)).toEqual([0, MINUTE_MS, HALF_MINUTE_MS]);
  // started at noon itself, the next noon is tomorrow's
  jest.setSystemTime(noon + DAY_MS - 1);
  const tomorrow = boundAt(noon);
  expect(tomorrow.isEnded()).toBe(false);
  jest.setSystemTime(noon + DAY_MS);
  expect(tomorrow.isEnded()).toBe(true);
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
