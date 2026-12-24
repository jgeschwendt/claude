// Where a pi run finds its state directory and the models' cache, by environments no rig's run has; the run is omlx.test.ts's.
import { expect, jest, spyOn, test } from 'bun:test';
import type { Io } from './context';
import { sha256 } from './ledger';
import { agentOf, hubOf, pinsOf, snapshotOf, stateOf } from './local';
import { SKILL, invoke, rig, scratchDirectory, stream, toldOf } from './rig';
import type { Environment } from './units';
import { withOmlx } from './with-omlx';

const [HOME, UNSET] = ['/h', ''];
const MODEL = { contextWindow: 1, id: 'm', maxTokens: 1, repo: 'org/deep/m', revision: 'r1' };
// what the driver gives a drained oMLX before it KILLs it
const DRAIN_MS = 30_000;
const fs = process.getBuiltinModule('node:fs/promises');

/**
the pid in fake-omlx.ts's `log`
*/
const pidOf = (log: string): number => Number(/"pid":(?<pid>\d+)/u.exec(log)?.groups?.['pid']);

test('the state directory and the hub cache are where XDG and huggingface_hub put them, a variable set empty read as unset', () => {
  const states: [Environment, string][] = [
    [{ HOME }, '/h/.local/state/line-walk'],
    [{ HOME, XDG_STATE_HOME: UNSET }, '/h/.local/state/line-walk'],
    [{ HOME, XDG_STATE_HOME: '/s' }, '/s/line-walk'],
    [{}, '/.local/state/line-walk'],
  ];
  expect(states.map(([environment]) => stateOf(environment))).toEqual(
    states.map(([, directory]) => directory),
  );
  const hubs: [Environment, string][] = [
    [{ HOME }, '/h/.cache/huggingface/hub'],
    [{ HOME, XDG_CACHE_HOME: '/c' }, '/c/huggingface/hub'],
    [{ HF_HOME: '/f', HOME, XDG_CACHE_HOME: '/c' }, '/f/hub'],
    [{ HF_HOME: '/f', HF_HUB_CACHE: '/hub', HOME, XDG_CACHE_HOME: '/c' }, '/hub'],
    [
      { HF_HOME: UNSET, HF_HUB_CACHE: UNSET, HOME, XDG_CACHE_HOME: UNSET },
      '/h/.cache/huggingface/hub',
    ],
    [{}, '/.cache/huggingface/hub'],
  ];
  expect(hubs.map(([environment]) => hubOf(environment))).toEqual(
    hubs.map(([, directory]) => directory),
  );
});

test("a model's snapshot is named as the hub cache names it", () => {
  expect(snapshotOf('/hub', MODEL)).toBe('/hub/models--org--deep--m/snapshots/r1');
});

test("the pins' digest is over every pin file's path and content, a nested one too, in one order", async () => {
  const skill = scratchDirectory();
  const files = { 'B': '1', 'a/b': '2', 'm': '3', 'z': '4' };
  await Promise.all(
    Object.entries(files)
      .toReversed()
      .map(async ([name, body]) => Bun.write(`${skill}/local/${name}`, body)),
  );
  const lines = Object.entries(files).map(([name, body]) => `${name}\0${sha256(body)}`);
  expect(await pinsOf(skill)).toBe(sha256(lines.join('\n')));
});

test("pi's agent directory is made in TMPDIR, else /tmp: every roster model at oMLX's port, the key by environment, the first the default; gone as it is let go, even if gone before", async () => {
  const TMPDIR = scratchDirectory();
  const PORT = 7;
  {
    await using agent = await agentOf({ TMPDIR }, [MODEL, { ...MODEL, id: 'n' }], PORT);
    expect(agent.directory).toStartWith(`${TMPDIR}/line-walk-pi-`);
    const read = async (name: string): Promise<unknown> =>
      Bun.file(`${agent.directory}/${name}.json`).json();
    expect(await read('settings')).toEqual({ defaultModel: 'm', defaultProvider: 'omlx' });
    const omlx = {
      api: 'openai-completions',
      apiKey: '$OMLX_API_KEY',
      baseUrl: 'http://127.0.0.1:7/v1',
      compat: { maxTokensField: 'max_tokens' },
      models: ['m', 'n'].map((id) => ({ contextWindow: 1, id, maxTokens: 1, name: id })),
      name: 'oMLX',
    };
    expect(await read('models')).toEqual({ providers: { omlx } });
    // a repository's own pi directory by a name none holds, so pi finds nothing there to move or lock
    expect(await read('package')).toEqual({
      piConfig: { configDir: agent.directory.slice(`${TMPDIR}/`.length) },
    });
  }
  expect(await fs.readdir(TMPDIR)).toEqual([]);
  await using elsewhere = await agentOf({}, [MODEL], PORT);
  expect(elsewhere.directory).toStartWith('/tmp/line-walk-pi-');
  await fs.rm(elsewhere.directory, { recursive: true });
});

test("the fd and rg pi looks for first are the installed ones, a quote in their path too, each told before pi's own arguments to leave out a Git directory, whatever the environment", async () => {
  const XDG_STATE_HOME = `${scratchDirectory()}/it's`;
  const EXECUTABLE = 0o755;
  const FAILED = 3;
  const names = ['fd', 'rg'];
  const body = `#!/bin/sh\nprintf "%s|" "$0" "$@"\nexit ${FAILED}\n`;
  const bin = `${XDG_STATE_HOME}/line-walk/bin`;
  await fs.mkdir(bin, { recursive: true });
  await Promise.all(
    names.map(async (name) => fs.writeFile(`${bin}/${name}`, body, { mode: EXECUTABLE })),
  );
  await using agent = await agentOf({ TMPDIR: scratchDirectory(), XDG_STATE_HOME }, [MODEL], 0);
  const ran = names.map((name) => {
    const argv = [`${agent.directory}/bin/${name}`, '--glob', '*', '--', 'a b', '.'];
    const { exitCode, stdout } = Bun.spawnSync(argv, { env: { PATH: '/nowhere' } });
    return [exitCode, stdout.toString()];
  });
  const told = (name: string, flag: string): [number, string] => [
    FAILED,
    `${bin}/${name}|${flag}|--glob|*|--|a b|.|`,
  ];
  expect(ran).toEqual([told('fd', '--exclude=.[gG][iI][tT]'), told('rg', '--iglob=!.git')]);
});

/**
a run refused for its ledger, `ledger`: its code and what it says
*/
const refusal = (ledger: string): [number, string] => [
  1,
  `pi would read the ledger as the repository's own: ${ledger} is in the worktree, in no .git; move the Git directory out, or walk with --walker opus`,
];
test('a ledger in the worktree but in no .git is refused, naming it, before oMLX boots, whatever path the repository is given by; one in a .git, in any case, or outside is walked over', async () => {
  const { env, repository, root, state } = await rig({ 'a.ts': 'a\n' });
  const walk = jest.fn<() => Promise<number>>().mockResolvedValue(0);
  const [link, nested] = [`${root}/link`, `${root}/.git/repo`];
  await fs.mkdir(nested, { recursive: true });
  await fs.symlink(repository, link);
  // the code of a run on `walked` whose ledger is `ledger`, and what it said
  const ranOn = async (walked: string, ledger: string): Promise<[number, string]> => {
    const stderr = stream();
    const io: Io = { env, now: Date.now, skill: SKILL, stderr: stderr.write, stdout: stderr.write };
    return [await withOmlx({ io, repository: walked, state: ledger }, walk), stderr.text()];
  };
  const [own, other] = [`${repository}/gitmeta/line-walk`, `${nested}/a.git/line-walk`];
  expect(await ranOn(repository, own)).toEqual(refusal(own));
  expect(await ranOn(link, own)).toEqual(refusal(own));
  expect(await ranOn(nested, other)).toEqual(refusal(other));
  expect(walk).not.toHaveBeenCalled();
  expect(await Bun.file(`${state}/base/calls`).exists()).toBe(false);
  expect(await ranOn(repository, `${repository}/.GIT/line-walk`)).toEqual([0, '']);
  expect(await ranOn(repository, `${repository}-twin/gitmeta/line-walk`)).toEqual([0, '']);
});

test('an oMLX that answers the warm with a failure is refused, saying which; one that outlives its TERM is KILLed once its drain is spent, so the run ends', async () => {
  const { env, repository, state } = await rig({ 'a.ts': 'a\n' });
  const stderr = stream();
  const io: Io = { env, now: Date.now, skill: SKILL, stderr: stderr.write, stdout: stderr.write };
  const walk = jest.fn<() => Promise<number>>().mockResolvedValue(0);
  await Bun.write(`${state}/base/mode`, 'busy');
  expect(await withOmlx({ io, repository, state }, walk)).toBe(1);
  expect(walk).not.toHaveBeenCalled();
  expect(stderr.text()).toMatch(/^oMLX answered the warm with 503: …x+$/u);
  await Bun.write(`${state}/base/mode`, 'stubborn');
  await Bun.write(`${state}/base/calls`, '');
  const asked = await toldOf(`${state}/base/calls`);
  jest.useFakeTimers();
  try {
    const running = withOmlx({ io, repository, state }, walk);
    await asked.until((text) => text.includes('"term"\n'));
    jest.advanceTimersByTime(DRAIN_MS);
    expect(await running).toBe(0);
    // dead and reaped before the run ends, so its memory and port are free
    const pid = pidOf(await Bun.file(`${state}/base/calls`).text());
    expect(() => process.kill(pid, 0)).toThrow('ESRCH');
  } finally {
    jest.useRealTimers();
  }
});

const isPiped = (child: unknown): child is Bun.Subprocess<'pipe'> =>
  typeof child === 'object' && child !== null && 'stdin' in child;
test("an oMLX gone before the driver's end of its pipe reads closed is the stop's, never a death mid-run", async () => {
  const { env, repository, state } = await rig({ 'a.ts': 'a\n' });
  const stderr = stream();
  const io: Io = { env, now: Date.now, skill: SKILL, stderr: stderr.write, stdout: stderr.write };
  using spawned = spyOn(Bun, 'spawn');
  const code = await withOmlx({ io, repository, state }, async () => {
    const at = spawned.mock.calls.findIndex(([argv]) => argv.includes('serve'));
    const child: unknown = await spawned.mock.results[at]?.value;
    if (!isPiped(child)) {
      return 2;
    }
    const { exited, stdin } = child;
    const end = async (): Promise<void> => {
      await stdin.end();
      await exited;
    };
    Object.defineProperty(child, 'stdin', { value: { end } });
    return 0;
  });
  expect([code, stderr.text()]).toEqual([0, '']);
});

test('a pi run whose oMLX dies with no walk in flight fails all the same; one never installed is refused, naming the install', async () => {
  const { env, repository, root, state } = await rig({ 'a.ts': 'a\n' });
  const stderr = stream();
  const io: Io = { env, now: Date.now, skill: SKILL, stderr: stderr.write, stdout: stderr.write };
  const killed = await withOmlx({ io, repository, state }, async ({ io: { signal } }) => {
    const log = await Bun.file(`${state}/base/calls`).text();
    const died = Promise.withResolvers<number>();
    signal?.addEventListener('abort', () => {
      died.resolve(0);
    });
    process.kill(pidOf(log), 'SIGKILL');
    return died.promise;
  });
  expect(killed).toBe(1);
  expect(stderr.text()).toMatch(/^oMLX exited \d+ mid-run; it last said: INFO: /u);
  const bare = { ...env, XDG_STATE_HOME: `${root}/bare` };
  expect(await invoke(bare, [repository, '--walker', 'pi'], { skill: SKILL })).toEqual({
    code: 1,
    stderr: `line-walk: ${root}/bare/line-walk is not installed from ${SKILL}/local: run bun ${SKILL}/install.ts\n`,
    stdout: '',
  });
});
