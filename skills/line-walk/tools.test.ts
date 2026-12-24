// End-to-end checks that a pi run whose search tools do not answer walks nothing: ripgrep and fd as pi would run them,
// each missing, failing or answering what is not there, the driver in-process on the rig's stubs. That pi itself reads a
// failing ripgrep as no match, and finds with the pinned ones, was seen against pi 1.11.0 and a stub model (tools.ts):
// the gate needs neither.
import { expect, spyOn, test } from 'bun:test';
import { sha256 } from './ledger';
import { watchdogOf } from './omlx';
import { ROSTER, SKILL, calls, installed, invoke, rig } from './rig';
import { byCodeUnit } from './units';

const EXECUTABLE = 0o755;
const fs = process.getBuiltinModule('node:fs/promises');
const ZEROS_TOLD = 387;
// each tool made not to answer, and what the refusal says of it
const FAILING: Record<string, { body?: string; name: 'fd' | 'rg'; said: string }> = {
  'fd missing': { name: 'fd', said: 'fd (exit 127): ' },
  'fd that lists nothing': { body: 'exit 0', name: 'fd', said: 'fd (exit 0): ' },
  'fd that names a file not there': {
    body: 'for directory; do :; done; echo "$directory/elsewhere/package.json"',
    name: 'fd',
    said: 'fd (exit 0): /',
  },
  'fd that names the file and fails': {
    body: 'for directory; do :; done; echo "$directory/package.json"; exit 1',
    name: 'fd',
    said: 'fd (exit 1): ',
  },
  // as a mise shim reads the mise.toml where it runs
  'ripgrep failing in the walked repository alone': {
    body: `case $PWD in */repo) echo "$PWD untrusted" >&2; exit 1 ;; esac; echo '{"type":"match"}'`,
    name: 'rg',
    said: 'rg (exit 1): /',
  },
  'ripgrep missing': { name: 'rg', said: 'rg (exit 127): ' },
  'ripgrep that finds nothing, as a failing shim': {
    // told by its last 400 characters, shown as cut
    body: 'printf "%0999d not trusted" 0 >&2; exit 1',
    name: 'rg',
    said: `rg (exit 1): …${'0'.repeat(ZEROS_TOLD)} not trusted: run bun `,
  },
  'ripgrep that finds nothing, yet exits 0': { body: 'exit 0', name: 'rg', said: 'rg (exit 0): ' },
};

test.each(Object.entries(FAILING))(
  'a pi run with %s is refused before oMLX boots, though the run has one that answers on its own PATH',
  async (_case, { body, name, said }) => {
    const { env, repository, root, state } = await rig({ 'a.ts': 'a\n' });
    const [pinned, own] = [`${state}/bin/${name}`, `${root}/bin/${name}`];
    await fs.mkdir(`${root}/bin`, { recursive: true });
    await fs.rename(pinned, own);
    if (body !== undefined) {
      await Bun.write(pinned, `#!/bin/sh\n${body}\n`);
      await fs.chmod(pinned, EXECUTABLE);
    }
    const { code, stderr, stdout } = await invoke(env, [repository, 'a.ts', '--walker', 'pi']);
    expect([code, stdout]).toEqual([1, '']);
    expect(stderr).toStartWith(
      `line-walk: pi's tools in ${state}/bin do not find what is there, so a walk would miss it unsaid: ${said}`,
    );
    expect(stderr).toMatch(/: run bun \S+\/install\.ts\n$/u);
    expect(await Bun.file(`${state}/base/calls`).exists()).toBe(false);
    expect(await Bun.file(`${root}/calls`).exists()).toBe(false);
  },
);

// a bound is ten seconds or more, past a test's own, so what each child is given stands for its kill
const WARM_MS = 300_000;
const BOOT_MS = 120_000;
const WALK_MS = 600_000;
const DRAIN_MS = 30_000;
test('every child an install or a pi run waits on is bounded: Git, a pinned tool and a walk 600 s, the search tools and vm_stat 10 s, oMLX 120 s to boot, 300 s to warm and 30 s to drain', async () => {
  const { env, repository, state } = await rig({ 'a.ts': 'a\n' });
  // built again, pi's tree kept
  await fs.rm(`${state}/venv`, { recursive: true });
  using timed = spyOn(AbortSignal, 'timeout');
  using spawned = spyOn(Bun, 'spawn');
  expect(await installed(env)).toMatchObject({ code: 0, stderr: '' });
  const asked = spawned.mock.calls.map(([argv]) => [...argv].join(' '));
  expect(await invoke(env, [repository, 'a.ts', '--walker', 'pi'])).toMatchObject({ code: 0 });
  const bounds = spawned.mock.calls.map(([argv, options]) => {
    const name = ['mise', 'fd', 'git', 'rg', 'vm_stat'].find((each) => argv.includes(each));
    return `${name ?? 'watched'} ${String(options?.timeout)}`;
  });
  // the watchdogs, oMLX and the walkers end by their own signals
  expect([...new Set(bounds)].toSorted(byCodeUnit)).toEqual([
    'fd 10000',
    'git 600000',
    'mise 600000',
    'rg 10000',
    'vm_stat 10000',
    'watched undefined',
  ]);
  // oMLX's boot, warm and drain, and a walker's own
  expect([...new Set(timed.mock.calls.map(([wait]) => wait))]).toEqual([
    BOOT_MS,
    WARM_MS,
    WALK_MS,
    DRAIN_MS,
  ]);
  // oMLX on its own HOME and the system's PATH, its watchdog's KILL twice the drain after its TERM
  const served = spawned.mock.calls.find(([argv]) => argv.includes('serve'));
  expect(served?.[0][2]).toContain('; sleep 60; kill -KILL 0)');
  const key = await Bun.file(`${state}/key`).text();
  expect(served?.[1]?.env).toEqual({
    HOME: `${state}/home`,
    OMLX_API_KEY: key.trim(),
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
  });
  // none writes past the run's own lines
  const isLoud = spawned.mock.calls.some(([, options]) => options?.stderr === undefined);
  expect(isLoud).toBe(false);
  // each pinned tool as local/'s mise.toml pins it, under a watchdog that ends it with the install; each search tool in pi's own flags
  const probe = '/bin/sh -c exec "$0" "$@"';
  const tool = `/bin/sh -c ${watchdogOf(0)} mise x -C ${SKILL}/local --`;
  const pinned = `--project ${SKILL}/local/omlx --python-preference only-managed`;
  const [tree = ''] = await fs.readdir(`${state}/venv`);
  const unnamed = asked.map((line) => line.replace(/[\da-f-]{36}(?=\.part$)/u, '<id>'));
  expect(unnamed.toSorted(byCodeUnit)).toEqual([
    `${probe} fd --color=never --hidden --no-ignore --glob -- package.json ${SKILL}/local/pi`,
    `${probe} rg --no-config --json --fixed-strings -- line-walk-pi ${SKILL}/local/pi/package.json`,
    `${tool} mise which fd`,
    `${tool} mise which node`,
    `${tool} mise which rg`,
    `${tool} uv sync --locked ${pinned}`,
    `${tool} uv venv --relocatable ${pinned} ${state}/venv/${tree}.<id>.part`,
  ]);
});

test('an install names what it put in place: oMLX and pi, each in a tree of its version and lock, the models, the state directory, what to run next', async () => {
  const { env, state } = await rig({ 'a.ts': 'a\n' });
  const pins = ['omlx/pyproject.toml', 'pi/package.json', 'omlx/uv.lock', 'pi/package-lock.json'];
  const [project = '', manifest = '', ...locks] = await Promise.all(
    pins.map(async (path) => Bun.file(`${SKILL}/local/${path}`).text()),
  );
  const { omlx } = /^version = "(?<omlx>.+)"$/mu.exec(project)?.groups ?? {};
  const { pi } = /pi-coding-agent": "(?<pi>.+)"/u.exec(manifest)?.groups ?? {};
  const LOCK_SHOWN = 12;
  const [uvLock, piLock] = locks.map((lock) => sha256(lock).slice(0, LOCK_SHOWN));
  const [{ id, revision }] = ROSTER;
  await fs.rm(state, { recursive: true });
  const { stdout } = await installed(env);
  expect(stdout).toBe(
    `installed oMLX ${omlx}, pi ${pi}, ${id} @ ${revision} in ${state}\nnext: bun ${SKILL}/walk.ts <repo> --walker pi\n`,
  );
  expect(await fs.readdir(`${state}/pi`)).toEqual([`${pi}-${piLock}`]);
  const venv = `${omlx}-${uvLock}`;
  expect(await fs.readdir(`${state}/venv`)).toEqual([venv]);
  expect(await fs.readlink(`${state}/bin/omlx`)).toBe(`${state}/venv/${venv}/bin/omlx`);
  // oMLX's HOME, which nothing else makes
  expect(await fs.readdir(`${state}/home`)).toEqual([]);
});

test("a pi walker finds its tools in the state directory's bin and the system's alone, never by the run's PATH, each one missing told", async () => {
  const { env, repository, root, state } = await rig({ 'a.ts': 'a\n' });
  const walked = await invoke(env, [repository, 'a.ts', '--walker', 'pi']);
  expect(walked.stderr).toBe('');
  const paths = await Bun.file(`${root}/paths`).text();
  const made = await calls(root);
  expect(paths.trim().split('\n')).toEqual(
    made.map(() => `${root}/state/line-walk/bin:/usr/bin:/bin:/usr/sbin:/sbin`),
  );
  await Promise.all(['fd', 'rg'].map(async (name) => fs.rm(`${state}/bin/${name}`)));
  const refused = await invoke(env, [repository, 'a.ts', '--walker', 'pi']);
  expect(refused.stderr).toMatch(/ fd \(exit 127\): [^;]+; rg \(exit 127\): [^;]+\n$/u);
});
