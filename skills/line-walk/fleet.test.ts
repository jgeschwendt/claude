// End-to-end checks on a run's walkers: sharing one ledger, watched by the run's one watchdog, and what outlives one;
// the driver in-process through `run` on the rig's fake walkers.
import { expect, spyOn, test } from 'bun:test';
import { forgetGone } from './forget';
import { ladderOf } from './ladder';
import { ledgerOf, save, sha256 } from './ledger';
import {
  SKILL,
  calls,
  invoke,
  recordOf,
  rejectionOf,
  rig,
  settled,
  stream,
  toldOf,
  watchdogs,
} from './rig';
import { unitsOf } from './units';
import { walkOne } from './walk-one';
import { WALKERS, watchdogFor } from './walker';

// a group no process can lead (past macOS's pids), so a watchdog's kill at its end finds nothing
const NO_GROUP = 99_999_999;
// a walk's bound in seconds, far past the test's own timeout
const TIMEOUT = 60;

test('a unit the pass read as stale but a rival walked meanwhile is skipped under its claim, never walked twice', async () => {
  const { env, repository, root } = await rig({ 'rival.ts': 'r\n', 'zz.ts': 'z\n' });
  const walked = await invoke(env, [repository, 'rival.ts', 'zz.ts', '--jobs', '1']);
  expect([walked.code, walked.stderr]).toEqual([0, '']);
  expect(walked.stdout).toContain('file rival.ts 0 findings\n');
  expect(walked.stdout).not.toContain('file zz.ts');
  const logged = await calls(root);
  const prompts = logged.map(({ argv }) => argv.at(-1) ?? '');
  expect(prompts.filter((prompt) => prompt.includes('Unit: zz.ts (file)'))).toEqual([]);
});

/**
a rig whose `hang.ts` walker, and the child it starts, hold the FIFO `death` open: `reader` reads its end, and exits,
once both are dead; `walking` resolves once the walker and its child run
*/
const hanging = async (): Promise<
  Awaited<ReturnType<typeof rig>> & { reader: Bun.Subprocess; walking: Promise<void> }
> => {
  const world = await rig({ 'hang.ts': 'h\n' });
  await Bun.$`mkfifo ${`${world.root}/death`}`;
  const reader = Bun.spawn(['/bin/cat', `${world.root}/death`], { stdout: 'ignore' });
  const pids = await toldOf(`${world.root}/hang-pids`);
  return { ...world, reader, walking: pids.until((text) => text !== '') };
};

test("the run's watchdog SIGKILLed mid-run stops the run, says so and fails it: its walker and what it spawned killed, nothing saved", async () => {
  const world = await hanging();
  const running = invoke(world.env, [world.repository, 'hang.ts', '--jobs', '1']);
  await world.walking;
  const shells = watchdogs();
  expect(shells).toHaveLength(1);
  const [shell = NaN] = shells;
  process.kill(shell, 'SIGKILL');
  // bounded by the test's own timeout, far short of the minute the fake hangs
  const ran = await running;
  expect(ran.code).toBe(1);
  expect(ran.stderr).toBe(
    `line-walk: the run's watchdog (pid ${shell}) died mid-run (SIGKILL): stopped, since a driver death now would orphan its walkers\n`,
  );
  expect(ran.stdout).toBe(
    '0 walked, 2 left unwalked: the run ended, 0 errors\nround 1 not settled: 2 to walk · hang.ts · 0 files changed since\n',
  );
  expect([await world.reader.exited, await recordOf(world.repository, 'hang.ts')]).toEqual([
    0,
    undefined,
  ]);
});

/**
`spawn` as it is, Bun.spawn's own overloads, but `onShell` told before a `/bin/sh` is spawned, as the watchdog's shell
is, and `onWalker` once a walker (`claude`) is
*/
const heardSpawn = (
  spawn: typeof Bun.spawn,
  { onShell, onWalker }: { onShell?: () => void; onWalker: () => void },
): typeof Bun.spawn => {
  function heard<
    const I extends Bun.Spawn.Writable = 'ignore',
    const O extends Bun.Spawn.Readable = 'pipe',
    const E extends Bun.Spawn.Readable = 'inherit',
  >(options: Bun.Spawn.SpawnOptions<I, O, E> & { cmd: string[] }): Bun.Subprocess<I, O, E>;
  function heard<
    const I extends Bun.Spawn.Writable = 'ignore',
    const O extends Bun.Spawn.Readable = 'pipe',
    const E extends Bun.Spawn.Readable = 'inherit',
  >(cmds: string[], options?: Bun.Spawn.SpawnOptions<I, O, E>): Bun.Subprocess<I, O, E>;
  function heard<
    const I extends Bun.Spawn.Writable,
    const O extends Bun.Spawn.Readable,
    const E extends Bun.Spawn.Readable,
  >(
    first: string[] | (Bun.Spawn.SpawnOptions<I, O, E> & { cmd: string[] }),
    options?: Bun.Spawn.SpawnOptions<I, O, E>,
  ): Bun.Subprocess<I, O, E> {
    const argv = Array.isArray(first) ? first : first.cmd;
    if (argv[0] === '/bin/sh') {
      onShell?.();
    }
    const child = Array.isArray(first) ? spawn(first, options) : spawn(first);
    if (argv[0] === 'claude') {
      onWalker();
    }
    return child;
  }
  return heard;
};

test("the run's watchdog is up before its first walker: its shell's spawn refused, the run fails with no walker ever spawned", async () => {
  const { env, repository } = await rig({ 'a.ts': 'a\n' });
  const walkers = { count: 0 };
  const refusing = heardSpawn(Bun.spawn, {
    onShell: () => {
      throw new Error('posix_spawn refused: EAGAIN');
    },
    onWalker: () => {
      walkers.count += 1;
    },
  });
  const spawn = spyOn(Bun, 'spawn').mockImplementation(refusing);
  try {
    expect(await rejectionOf(invoke(env, [repository, 'a.ts', '--jobs', '1']))).toBe(
      'Error: posix_spawn refused: EAGAIN',
    );
  } finally {
    spawn.mockRestore();
  }
  expect(walkers.count).toBe(0);
});

test('a walker whose watchdog died untold is killed with its group, the child it started too, and the run fails', async () => {
  const { env, repository, root } = await rig({ 'hang.ts': 'h\n' });
  // the walker and its child hold `death` open: `reader` reads its end, and exits, once both are dead
  await Bun.$`mkfifo ${`${root}/death`} ${`${root}/hang-pids`}`;
  const reader = Bun.spawn(['/bin/cat', `${root}/death`], { stdout: 'ignore' });
  const first = { isWalked: false };
  const deadly = heardSpawn(Bun.spawn, {
    onWalker: () => {
      // a walk begun before the death is read, the stack's, meets the dead shell as it is
      if (first.isWalked) {
        return;
      }
      first.isWalked = true;
      // the JS thread held, so the watchdog's death stays unread: until the walker tells its child runs, then until the
      // shell has exited, which `caffeinate -w` waits for
      Bun.spawnSync(['/bin/cat', `${root}/hang-pids`]);
      const [shell = NaN] = watchdogs();
      process.kill(shell, 'SIGKILL');
      Bun.spawnSync(['/usr/bin/caffeinate', '-w', String(shell)]);
    },
  });
  const spawn = spyOn(Bun, 'spawn').mockImplementation(deadly);
  try {
    const ran = await invoke(env, [repository, 'hang.ts', '--jobs', '1']);
    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain('line-walk: hang.ts: Error: EPIPE: broken pipe, write\n');
  } finally {
    spawn.mockRestore();
  }
  // bounded by the test's own timeout, far short of the minute the child sleeps
  expect(await reader.exited).toBe(0);
});

test("a walk is not held by what left its walker's group: the pipes a live descendant keeps open are cut, an answer that came in them after its end kept", async () => {
  const { env, repository, root } = await rig({ 'escaped.ts': 'e\n' });
  const walked = await invoke(env, [repository, 'escaped.ts', '--jobs', '1']);
  const pid = Number(await Bun.file(`${root}/escaped-pid`).text());
  // still alive, so the walk ended without it; a throw when it is gone
  process.kill(pid, 'SIGKILL');
  expect([walked.code, walked.stderr]).toEqual([0, '']);
  expect(walked.stdout).toContain('file escaped.ts 0 findings\n');
});

test("a pi run's end is not held by what left its oMLX's group: the pipes a live descendant keeps open are cut", async () => {
  const { env, repository, state } = await rig({ 'a.ts': 'a\n' });
  await Bun.write(`${state}/base/mode`, 'escaped');
  // nothing left to walk, so the run is its oMLX's boot and end alone
  const ladder = ladderOf(await Bun.file(`${SKILL}/SKILL.md`).text());
  await settled(
    { env, repository },
    { ladder: 'refusal' in ladder ? undefined : ladder, only: 'plain', scopes: ['a.ts'] },
  );
  // the entry, whose exit a pipe still read would hold for the descendant's minute
  const argv = [`${SKILL}/walk.ts`, repository, 'a.ts', '--walker', 'pi', '--jobs', '1'];
  await using walked = Bun.spawn([process.execPath, ...argv], { env, stderr: 'pipe' });
  const [code, stderr, stdout] = await Promise.all([
    walked.exited,
    walked.stderr.text(),
    walked.stdout.text(),
  ]);
  const pid = Number(await Bun.file(`${state}/base/escaped-pid`).text());
  // still alive, so the stop ended without it; a throw when it is gone
  process.kill(pid, 'SIGKILL');
  expect([code, stderr]).toEqual([0, '']);
  expect(stdout).toBe('0 walked, 0 errors\nsettled at round 1 · a.ts · 0 files changed since\n');
});

test('a judged record of a unit gone from the tree is kept unclaimed: a pass takes no claim to forget nothing', async () => {
  const { env, repository } = await rig({ 'a.ts': 'a\n' });
  const state = await ledgerOf(`${repository}/.git`);
  const finding = { proposal: 'p', reason: 'r', rung: 'file', what: 'w', why: 'y' };
  const judged = { digest: 'd', findings: [{ ...finding, verdict: 'reject' as const }] };
  await save(state, { ...judged, unit: 'gone.ts' });
  await save(state, { digest: 'd', findings: [], history: judged.findings, unit: 'moved.ts' });
  // a FIFO takes no flock, so a claim of either unit would throw
  await Bun.$`mkfifo ${`${state}/claims/${sha256('gone.ts')}`} ${`${state}/claims/${sha256('moved.ts')}`}`;
  expect(await rejectionOf(invoke(env, [repository, '--jobs', '1']))).toBe('');
  // one judged only after the pass read it is kept under its claim too
  await save(state, { ...judged, unit: 'later.ts' });
  const read = { digest: 'd', findings: [], unit: 'later.ts' };
  const forgotten = await forgetGone(new Set(), [read], {
    io: { env, now: Date.now, skill: SKILL, stderr: stream().write, stdout: stream().write },
    jobs: 1,
    ladder: { files: [], ranks: [], text: '', walks: [] },
    repository,
    scopes: ['.'],
    state,
    timeout: TIMEOUT,
  });
  expect(forgotten.size).toBe(0);
  expect([
    await recordOf(repository, 'gone.ts'),
    await recordOf(repository, 'moved.ts'),
  ]).toMatchObject([{ unit: 'gone.ts' }, { unit: 'moved.ts' }]);
});

test("a run's end kills the groups its watchdog was told of and not one told ended, whose id another process may lead by then", async () => {
  // each its own group's leader, ending itself within the minute
  const [ended, left] = [0, 1].map(() =>
    Bun.spawn(['/bin/sleep', '60'], { detached: true, stdio: ['ignore', 'ignore', 'ignore'] }),
  );
  {
    await using watchdog = watchdogFor();
    watchdog.add(ended?.pid ?? NO_GROUP);
    watchdog.add(left?.pid ?? NO_GROUP);
    watchdog.delete(ended?.pid ?? NO_GROUP);
  }
  await left?.exited;
  // the watchdog gone, whatever it kills is killed: one still there dies of this alone
  ended?.kill('SIGTERM');
  await ended?.exited;
  expect([left?.signalCode, ended?.signalCode]).toEqual(['SIGKILL', 'SIGTERM']);
});

test('a walk tells the watchdog its group as it starts and as it ends', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const told: string[] = [];
  const said = stream().write;
  const { signal: lost } = new AbortController();
  const ladder = { files: ['file'], ranks: [], text: '', walks: [] };
  const context = {
    brief: 'Unit: {{unit}} ({{kind}})\n',
    errored: new Set<string>(),
    io: { env, now: Date.now, skill: SKILL, stderr: said, stdout: said },
    jobs: 1,
    ladder,
    repository,
    rewalkOpen: false,
    scopes: ['.'],
    started: 0,
    state: await ledgerOf(`${repository}/.git`),
    thinking: {},
    timeout: TIMEOUT,
    walker: WALKERS.opus,
    watchdog: {
      add: (group: number): void => {
        told.push(`+ ${group}`);
      },
      delete: (group: number): void => {
        told.push(`- ${group}`);
      },
      lost,
    },
    writes: { count: 0 },
  };
  const { units } = await unitsOf(context);
  const [unit] = units;
  expect(unit?.unit).toBe('a.ts');
  if (unit !== undefined) {
    expect(await walkOne(unit, context, { earlier: [] })).toEqual({ findings: [] });
  }
  const [walker] = await calls(root);
  expect(told).toEqual([`+ ${walker?.pid}`, `- ${walker?.pid}`]);
});

test('a watchdog whose shell died refuses to be told a group, which it would never watch; a walk ending after tells it nothing', async () => {
  await using watchdog = watchdogFor();
  watchdog.add(NO_GROUP);
  const [shell = NaN] = watchdogs();
  const lost = new Promise((resolve) => {
    watchdog.lost.addEventListener('abort', () => {
      resolve(watchdog.lost.reason);
    });
  });
  process.kill(shell, 'SIGKILL');
  expect(await lost).toStartWith(`the run's watchdog (pid ${shell}) died mid-run (SIGKILL)`);
  expect(() => {
    watchdog.add(NO_GROUP);
  }).toThrow(`the run's watchdog is dead, yet told + ${NO_GROUP}`);
  // its group is the walk's own to kill
  watchdog.delete(NO_GROUP);
});
