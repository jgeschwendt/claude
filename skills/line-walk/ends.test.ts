// A run's ends (a stop, --until, its oMLX's death, a lost watch) where each could be missed: come between the check for one and what it guards, or before anything listens.
import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { boundOf } from './bound';
import type { Context } from './context';
import { ledgerOf } from './ledger';
import {
  GIT,
  SKILL,
  banner,
  claimsIn,
  invoke,
  rig,
  scratchDirectory,
  shortSkill,
  stream,
  toldOf,
} from './rig';
import { run } from './run';
import { walkStale } from './stale';
import { walkOne } from './walk-one';
import { WALKERS } from './walker';

const ENTRY = `${SKILL}/walk.ts`;
const MINUTE = 60;
const EXECUTABLE = 0o755;
const fs = process.getBuiltinModule('node:fs/promises');
const STOPPED = 'stopped before oMLX was ready: nothing walked\n';

/**
a rig whose Git, the first time it is asked for `subcommand`, waits until `answer`; `asked` once it is
*/
const slowGit = async (
  subcommand: string,
): Promise<
  Awaited<ReturnType<typeof rig>> & { answer: () => Promise<void>; asked: Promise<void> }
> => {
  const world = await rig({ 'a.ts': 'a\n' });
  const { root } = world;
  const script = [
    '#!/bin/sh',
    `case " $* " in *" ${subcommand} "*) mkdir "${root}/held" 2>/dev/null && { echo asked >"${root}/git.told"; read -r _ <"${root}/go"; } ;; esac`,
    `exec ${GIT[0]} "$@"`,
    '',
  ];
  await Bun.write(`${root}/bin/git`, script.join('\n'));
  await fs.chmod(`${root}/bin/git`, EXECUTABLE);
  await Bun.$`mkfifo ${root}/go`;
  const told = await toldOf(`${root}/git`);
  return {
    ...world,
    answer: async () => fs.writeFile(`${root}/go`, 'go\n'),
    asked: told.until((text) => text !== ''),
  };
};

const NOON = 12;
const UNTIL = { hour: NOON, minute: 0 };
const unheard = (): void => undefined;
const [BEFORE, AFTER] = ['11:59', '12:01'].map(
  (time) =>
    Temporal.Now.plainDateISO().toZonedDateTime({
      plainTime: time,
      timeZone: Temporal.Now.timeZoneId(),
    }).epochMilliseconds,
);
test.each(['a stop', '--until', "its oMLX's death"])(
  '%s that comes while Git tells the cochange walk its history starts no walker and saves nothing',
  async (cause) => {
    const { answer, asked, env, repository, root } = await slowGit('log');
    const state = await ledgerOf(`${repository}/.git`);
    const clock = { now: BEFORE ?? 0 };
    const [died, lost, stop] = [
      new AbortController(),
      new AbortController(),
      new AbortController(),
    ];
    const now = (): number => clock.now;
    const said = stream();
    const signal = AbortSignal.any([stop.signal, died.signal]);
    const context: Context = {
      bound:
        cause === '--until'
          ? boundOf({ until: UNTIL, walks: Infinity }, { now, started: now(), stopped: signal })
          : undefined,
      brief: '',
      died: died.signal,
      errored: new Set(),
      io: { env, now, signal, skill: SKILL, stderr: said.write, stdout: said.write },
      jobs: 1,
      known: new Map(),
      ladder: { files: [], ranks: [], text: '', walks: ['cochange'] },
      repository,
      rewalkOpen: false,
      scopes: ['.'],
      started: now(),
      state,
      thinking: {},
      timeout: MINUTE,
      walker: {
        ...WALKERS.pi,
        // none there, so a walker started at all is an error
        command: `${root}/walker`,
      },
      watchdog: { add: unheard, delete: unheard, lost: lost.signal },
      writes: { count: 0 },
    };
    const walking = walkStale(
      {
        digest: 'd',
        kind: 'walk',
        marked: [],
        reach: ['a.ts'],
        rungs: ['cochange'],
        unit: 'cochange:.',
      },
      context,
      { at: { number: 1, rounds: [], tree: new Map() } },
    );
    await asked;
    const ends = {
      '--until': (): void => {
        clock.now = AFTER ?? 0;
      },
      'a stop': (): void => {
        stop.abort();
      },
      "its oMLX's death": (): void => {
        died.abort();
      },
    };
    Object.entries(ends).find(([name]) => name === cause)?.[1]();
    await answer();
    expect(await walking).toBe('stopped');
    expect(said.text()).toBe('');
    expect(await fs.readdir(`${state}/units`)).toEqual([]);
    expect(await claimsIn(repository)).toEqual([]);
  },
);

test('a walker started under an end already come is killed at once, nothing of it an answer', async () => {
  const lost = new AbortController();
  const walked = await walkOne(
    { digest: '', kind: 'file', marked: [], rungs: ['file'], unit: 'a' },
    {
      brief: '',
      io: {
        env: {},
        now: Date.now,
        signal: AbortSignal.abort(),
        skill: '',
        stderr: unheard,
        stdout: unheard,
      },
      repository: scratchDirectory(),
      thinking: {},
      timeout: MINUTE,
      walker: { ...WALKERS.pi, args: (): string[] => ['60'], command: '/bin/sleep' },
      watchdog: { add: unheard, delete: unheard, lost: lost.signal },
    },
    { earlier: [] },
  );
  expect('stopped' in walked).toBe(true);
});

test("a terminal's Ctrl-C, sent to the driver's whole process group, is a stop, never a failure of the Git it was waiting for", async () => {
  const { answer, asked, env, repository } = await slowGit('check-attr');
  const child = Bun.spawn([process.execPath, ENTRY, repository], {
    detached: true,
    env,
    stderr: 'pipe',
  });
  onTestFinished(() => {
    child.kill('SIGKILL');
  });
  await asked;
  process.kill(-child.pid, 'SIGINT');
  const reader = child.stderr.getReader();
  const { value } = await reader.read();
  expect(String.fromCodePoint(...(value ?? []))).toBe(
    'line-walk: SIGINT: stopping, the walks in flight ended\n',
  );
  await answer();
  expect(await child.exited).toBe(0);
  const { done } = await reader.read();
  expect(done).toBe(true);
});

test('a pi run stopped before its oMLX is started starts none, and is no refusal, whatever the tools asked meanwhile said', async () => {
  const { env, repository } = await rig({ 'a.ts': 'a\n' });
  const argv = [repository, 'a.ts', '--walker', 'pi'];
  const signal = AbortSignal.abort();
  using spawned = spyOn(Bun, 'spawn');
  const short = await invoke({ ...env, LW_FREE: '0' }, argv, { signal });
  expect(short).toEqual({ code: 0, stderr: '', stdout: STOPPED });
  expect(spawned.mock.calls.filter(([started]) => started.includes('serve'))).toEqual([]);
});

test('an oMLX that exits after its last line, before it listens, is asked nothing more: its port may be another program’s', async () => {
  const { env, repository, state } = await rig({ 'a.ts': 'a\n' });
  await Bun.write(`${state}/base/mode`, 'gone');
  using fetched = spyOn(globalThis, 'fetch');
  const { code, stderr } = await invoke(env, [repository, 'a.ts', '--walker', 'pi']);
  expect([code, stderr.includes('within its 120 s: it exited 5; it last said: ')]).toEqual([
    1,
    true,
  ]);
  const asked = fetched.mock.calls.map(([, options]) => options?.signal?.aborted);
  expect([...new Set(asked)]).toEqual([true]);
});

test('--forever whose watch fails as it is made ends at once, said, its code 1', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const [stdout, stderr] = [stream(), stream()];
  const code = await run([repository, '--walker', 'pi', '--forever'], {
    env,
    now: Date.now,
    skill: await shortSkill(root),
    stderr: banner(stderr),
    stdout: stdout.write,
    watch: (_directory, { onError }) => {
      onError(new Error('refused'));
      return (): void => undefined;
    },
  });
  expect([code, stderr.text()]).toEqual([1, 'line-walk: its watch failed: Error: refused\n']);
  expect(stdout.text()).toEndWith('ended: its watch failed\n');
});
