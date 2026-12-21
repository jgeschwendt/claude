// End-to-end checks on --forever's rounds, the driver in-process through `run` on the rig's fake walkers: what a
// round woken by the watch reads, and how the run ends when its watch or a timer misbehaves.
import { expect, jest, spyOn, test } from 'bun:test';
import { WAKE_MS } from './bound';
import {
  type Finding,
  type UnitRecord,
  identityOf,
  ledgerOf,
  load,
  recordName,
  save,
  sha256,
} from './ledger';
import { SKILL, banner, calls, count, holding, invoke, rig, shortSkill, stream } from './rig';
import { run } from './run';
import { ledgerEvent, recordsIn, seenOf } from './seen';
import { byCodeUnit } from './units';

const ENTRY = `${SKILL}/walk.ts`;
const JOBS = '4';
// what a record's file starts with, as save writes it
const RECORD = '{\n  "digest"';

/**
a --forever run on `skill`, the short skill made unless given, over `repository`, its run clock `now`, `flags` after its
own; its streams, a stop and its skill
*/
const started = async (
  { env, repository, root, skill: given }: Awaited<ReturnType<typeof rig>> & { skill?: string },
  now: () => number = Date.now,
  flags: readonly string[] = [],
): Promise<{
  running: Promise<number>;
  skill: string;
  stderr: ReturnType<typeof stream>;
  stop: AbortController;
  stdout: ReturnType<typeof stream>;
}> => {
  const skill = given ?? (await shortSkill(root));
  const [stdout, stderr] = [stream(), stream()];
  const stop = new AbortController();
  const running = run([repository, '--forever', '--walker', 'pi', '--jobs', JOBS, ...flags], {
    env,
    now,
    signal: stop.signal,
    skill,
    stderr: banner(stderr),
    stdout: stdout.write,
  });
  return { running, skill, stderr, stdout, stop };
};

test('--forever re-derives only what an event reached: a round woken by an edit lists nothing from Git', async () => {
  const world = await rig({ 'a.ts': 'a\n' });
  // Git on the PATH logging each call's subcommand (after `-C <repo>`) before it runs the real one
  await Bun.write(
    `${world.root}/bin/git`,
    '#!/bin/sh\necho "$3" >> "$HOME/git-calls"\nexec /usr/bin/git "$@"\n',
  );
  await Bun.$`chmod 755 ${`${world.root}/bin/git`}`;
  const { running, stderr, stdout, stop } = await started(world);
  try {
    await stdout.until((text) => text.includes('idle'));
    const before = await Bun.file(`${world.root}/git-calls`).text();
    expect(before).toContain('ls-files\ncheck-attr\n');
    await Bun.write(`${world.repository}/a.ts`, 'changed\n');
    await stdout.until((text) => count(text, 'idle') === 2);
    const after = await Bun.file(`${world.root}/git-calls`).text();
    expect(after.slice(before.length)).toBe('');
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
});

test('--forever re-derives only what an event reached: a round woken by an edit reads no record of a unit it did not reach', async () => {
  const world = await rig({ 'a.ts': 'a\n', 'other/b.ts': 'b\n' });
  // deepened to idle by a run of its own first, so no event of its writes, which FSEvents can deliver late, names one of
  // other/'s records to the run below
  const deepening = await started(world);
  await deepening.stdout.until((text) => text.includes('idle'));
  deepening.stop.abort();
  expect(await deepening.running).toBe(0);
  const parses = spyOn(JSON, 'parse');
  const { running, stderr, stdout, stop } = await started({ ...world, skill: deepening.skill });
  try {
    await stdout.until((text) => text.includes('idle'));
    parses.mockClear();
    await Bun.write(`${world.repository}/a.ts`, 'changed\n');
    await stdout.until((text) => count(text, 'idle') === 2);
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

// a gap, an event naming no file, comes from the OS alone: no flow raises one on demand
test("--forever's kept ledger reads again only the records an event names, a part file's ignored, and the whole after a gap naming none", async () => {
  const made = await Bun.$`mktemp -d`.text();
  const state = await ledgerOf(made.trim());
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
  const made = await Bun.$`mktemp -d`.text();
  const state = await ledgerOf(made.trim());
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

// how far the run clock leaps at each write, so the burst runs past --forever's 5 s cap on its wait in 25 writes
const LEAP_MS = 200;
// the burst's writes: far apart enough for each to raise its event, far under the 200 ms debounce, and so many that a
// round waiting on the burst's end would not run within them
const BURST_MS = 20;
const BURST_WRITES = 120;

/**
`path` written with one change again every BURST_MS, `onWrite` told after each, until `isDone` or `writes` run out:
whether `isDone` came
*/
const wasDoneInBurst = async (
  path: string,
  { isDone, onWrite, writes }: { isDone: () => boolean; onWrite: () => void; writes: number },
): Promise<boolean> => {
  if (writes === 0) {
    return false;
  }
  await Bun.write(path, 'changed\n');
  onWrite();
  if (isDone()) {
    return true;
  }
  await Bun.sleep(BURST_MS);
  return wasDoneInBurst(path, { isDone, onWrite, writes: writes - 1 });
};

test('--forever wakes a round during a burst that never pauses, once the burst has run past its cap on the wait', async () => {
  const world = await rig({ 'a.ts': 'a\n' });
  const clock = { skew: 0 };
  const { running, stderr, stdout, stop } = await started(world, () => Date.now() + clock.skew);
  const during = { walked: false };
  try {
    await stdout.until((text) => text.includes('idle'));
    // one change, rewritten: each write an event, yet the round it wakes reaches its fixed point; its plain walk's
    // line is the round's, a deepening's carrying its focus
    during.walked = await wasDoneInBurst(`${world.repository}/a.ts`, {
      isDone: () => count(stdout.text(), 'file a.ts 0 findings\n') === 2,
      onWrite: () => {
        clock.skew += LEAP_MS;
      },
      writes: BURST_WRITES,
    });
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
  expect(during.walked).toBe(true);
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
  // oMLX binds half a second after its lifespan line: the ledger is removed within that boot
  await Bun.write(`${base}/mode`, 'late\n');
  const { watch } = process.getBuiltinModule('node:fs');
  const fs = process.getBuiltinModule('node:fs/promises');
  const booting = Promise.withResolvers<boolean>();
  using watching = new DisposableStack();
  const watcher = watch(base, (_event, name) => {
    if (name === 'calls') {
      booting.resolve(true);
    }
  });
  watching.defer(() => {
    watcher.close();
  });
  const argv = [ENTRY, repository, '--forever', '--walker', 'pi', '--jobs', JOBS];
  const child = Bun.spawn([process.execPath, ...argv], { env, stderr: 'pipe', stdout: 'pipe' });
  await booting.promise;
  await fs.rm(`${repository}/.git/line-walk/units`, { force: true, recursive: true });
  // a watch left open would hold the process past the test's timeout
  const [code, stderr] = await Promise.all([child.exited, child.stderr.text()]);
  expect(code).toBe(1);
  expect(stderr).toContain(`line-walk: Error: ENOENT`);
});

test('--forever whose Git directory is removed mid-run says its watch failed and ends, its rounds drained, its code 1', async () => {
  const world = await rig({ 'a.ts': 'a\n' });
  const { running, stderr, stdout } = await started(world);
  await stdout.until((text) => text.includes('idle'));
  const fs = process.getBuiltinModule('node:fs/promises');
  await fs.rm(`${world.repository}/.git`, { force: true, recursive: true });
  expect(await running).toBe(1);
  // the removal runs deepest first, so the event that finds it may come while the ledger is gone and the Git
  // directory not yet
  const failed = stderr
    .text()
    .split('\n')
    .filter((line) => line.startsWith('line-walk: its watch failed: '));
  expect(failed).toHaveLength(1);
  expect([
    `line-walk: its watch failed: ${world.repository}/.git is gone`,
    `line-walk: its watch failed: ${world.repository}/.git/line-walk/units is gone`,
  ]).toContain(failed[0] ?? '');
  expect(stdout.text()).toEndWith('ended: its watch failed\n');
});

test("--forever sees an edit to a file whose name macOS's watch reports decomposed (NFD) while Git lists it composed (NFC)", async () => {
  const [composed, decomposed] = ['caf\u{E9}.ts', 'cafe\u{301}.ts'];
  // written by its decomposed name, as a tool that decomposes leaves it on disk; Git lists it composed
  const world = await rig({ 'a.ts': 'a\n', [decomposed]: 'c\n' });
  const { running, stderr, stdout, stop } = await started(world);
  try {
    await stdout.until((text) => text.includes('idle'));
    await Bun.write(`${world.repository}/${decomposed}`, 'changed\n');
    // a.ts's edit after it wakes a round whatever the decomposed name's event does, so the check ends either way
    await Bun.write(`${world.repository}/a.ts`, 'changed\n');
    await stdout.until((text) => count(text, 'idle') === 2);
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
  expect(count(stdout.text(), `file ${composed} 0 findings\n`)).toBe(2);
});

test("--forever whose deepening picks are claimed elsewhere is not idle: it says so, and the holder's record landing in the ledger wakes the retry", async () => {
  const world = await rig({ 'a.ts': 'a\n' });
  // a.ts walked plain, so the run's first round claims nothing of it until it deepens
  await invoke(world.env, [world.repository, '--jobs', '1']);
  const ledger = `${world.repository}/.git/line-walk`;
  const holder = await holding(`${ledger}/claims/${sha256('a.ts')}`);
  const { running, stderr, stdout, stop } = await started(world);
  try {
    await stdout.until((text) => text.includes('held:') || text.includes('idle'));
    expect(stdout.text()).toContain(
      `held: 1 claimed elsewhere, retried at the next ledger change\n`,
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
    await stdout.until((text) => text.includes('file a.ts [file] 0 findings\n'));
  } finally {
    holder.kill();
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
  expect(stdout.text()).not.toContain('file a.ts [line]');
});

test('--forever idle is woken by a ledger change: a focus record removed is deepened again', async () => {
  const world = await rig({ 'a.ts': 'a\n' });
  const { running, stderr, stdout, stop } = await started(world);
  const fs = process.getBuiltinModule('node:fs/promises');
  try {
    await stdout.until((text) => text.includes('idle'));
    const units = `${world.repository}/.git/line-walk/units`;
    await fs.rm(`${units}/${recordName({ focus: 'line', unit: 'a.ts' })}`);
    await stdout.until((text) => count(text, 'file a.ts [line] 0 findings\n') === 2);
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
});

test('--forever lists again when an untracked .gitattributes changes what is marked: a file it unmarks is walked', async () => {
  const world = await rig({
    '.gitattributes': 'sub/gen.ts linguist-generated\n',
    'a.ts': 'a\n',
    'sub/gen.ts': 'g\n',
  });
  const { running, stderr, stdout, stop } = await started(world);
  try {
    await stdout.until((text) => text.includes('idle'));
    expect(stdout.text()).not.toContain('file sub/gen.ts');
    // never added: Git reads a worktree .gitattributes whether or not it is tracked
    await Bun.write(`${world.repository}/sub/.gitattributes`, 'gen.ts -linguist-generated\n');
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
  const { running, stderr, stdout, stop } = await started(world);
  try {
    await stdout.until((text) => text.includes('idle'));
    expect(stdout.text()).not.toContain('file gen.ts');
    await Bun.write(attributes, '');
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
  await invoke(world.env, [world.repository, '--walker', 'pi', '--jobs', '1']);
  // a record written before the write count, finding.ts's as an older ledger holds it, reads as the oldest
  const state = `${world.repository}/.git/line-walk`;
  const plain = await load(state, 'finding.ts');
  await save(state, { ...(plain ?? recordOf('finding.ts')), written: undefined });
  const { running, stderr, stdout, stop } = await started(world, Date.now, ['--jobs', '1']);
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
  const levels = ['--jobs', '1', '--breadth', 'low', '--depth', 'high'];
  const { running, stderr, stdout, stop } = await started(world, Date.now, levels);
  try {
    await stdout.until((text) => text.includes('idle'));
  } finally {
    stop.abort();
  }
  expect([await running, stderr.text()]).toEqual([0, '']);
  // finding.ts, the top directory and the stack walk, one at a time, then their six foci
  const made = await calls(world.root);
  const thought = made.map(({ argv }) => argv[argv.indexOf('--thinking') + 1]);
  expect(thought).toEqual(['low', 'low', 'low', 'high', 'high', 'high', 'high', 'high', 'high']);
});

test("--forever briefs a deepening with every earlier finding of its unit, open or judged, a verdict's reason beside it", async () => {
  const world = await rig({ 'finding.ts': FINDING });
  await invoke(world.env, [world.repository, '--walker', 'pi', '--jobs', '1']);
  const line = identityOf({ line: LINE, proposal: 'p1', rung: 'line', what: 'w1', why: 'y1' });
  const accept = ['--verdict', 'finding.ts', `1@${line.slice(0, SHOWN)}`, 'accept', 'fewer tokens'];
  const judged = await invoke(world.env, [world.repository, ...accept]);
  expect(judged.code).toBe(0);
  const { running, stderr, stdout, stop } = await started(world, Date.now, ['--jobs', '1']);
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
  const { running, stderr, stdout, stop } = await started(world);
  try {
    await stdout.until((text) => text.includes('idle'));
    expect(stdout.text()).toBe(
      'fixed point after 1 pass: 0 walked, 0 errors\nidle: nothing left to deepen\n',
    );
    await Bun.write(`${world.repository}/finding.ts`, 'changed\n');
    await stdout.until((text) => count(text, 'idle') === 2);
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
    const { running, stdout, stop } = await started(world, () => {
      reads.count += 1;
      return Date.now();
    }, ['--until', '23:59']);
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
