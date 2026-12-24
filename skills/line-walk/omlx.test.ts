// The pi walker's own oMLX, end to end over fake-omlx.ts: installed by install.ts, booted, warmed, watched and stopped by a pi run, one run at a time and only where memory holds the model.
import { expect, jest, spyOn, test } from 'bun:test';
import { boolean, int, list, object, parse, string } from 'verax';
import { snapshotOf } from './local';
import {
  ROSTER,
  type Run,
  SKILL,
  calls,
  holding,
  installed,
  invoke,
  rejectionOf,
  rig,
  shortSkill,
  stream,
  toldOf,
} from './rig';

const ENTRY = `${SKILL}/walk.ts`;
const INSTALL = `${SKILL}/install.ts`;
const JOBS = '4';
const SEQUENTIAL = '1';
// a mode's permission digits, in octal
const OCTAL = 8;
const PERMISSIONS = 3;
// what install.ts sets oMLX's idle unload to
const IDLE_SECONDS = 900;
const GIB = 1_073_741_824;
// omlx.ts's bounds: oMLX's boot, its start and its health together, and the model's load by the warm
const BOOT_BOUND_MS = 120_000;
const LOAD_BOUND_MS = 300_000;
const UNBOOTED = 'line-walk: oMLX did not boot within its 120 s:';
// what fake-omlx.ts last said, booted, as the banner tells it; the port aside
const BOOTED = String.raw`INFO:     Uvicorn running on http://127.0.0.1:0 (Press CTRL+C to quit)\nINFO:     Application startup complete.`;
const portless = ({ stderr, ...rest }: Run): Run => ({
  ...rest,
  stderr: stderr.replaceAll(/127\.0\.0\.1:\d+/gu, '127.0.0.1:0'),
});
// what a pi run stopped while its oMLX boots or warms says
const BOOT_STOPPED = 'stopped before oMLX was ready: nothing walked\n';
/**
fake-omlx.ts's log for the rig at `state`: its start record, then its chats and `term`
*/
const startShape = object('Start', {
  argv: list(string()),
  home: string(),
  isKeyed: boolean(),
  pid: int(),
});
const omlxCalls = async (state: string): Promise<unknown[]> => {
  const file = Bun.file(`${state}/base/calls`);
  const text = (await file.exists()) ? await file.text() : '';
  return text
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line): unknown => JSON.parse(line));
};

test("install.ts is safe to rerun: the key kept, a stale model unlinked, oMLX's own settings kept; it refuses missing weights or an empty roster, and fails loudly on a tool", async () => {
  const { env, root, state } = await rig({ 'a.ts': 'a\n' });
  const fs = process.getBuiltinModule('node:fs');
  // installed afresh into this HOME, not the rig's copy
  fs.rmSync(state, { recursive: true });
  expect(await installed(env)).toMatchObject({ code: 0, stderr: '' });
  const [incumbent] = ROSTER;
  const key = await Bun.file(`${state}/key`).text();
  expect(key).toMatch(/^[\da-f]{64}\n$/u);
  for (const name of ['key', 'pins', 'base/settings.json']) {
    expect(fs.statSync(`${state}/${name}`).mode.toString(OCTAL).slice(-PERMISSIONS)).toBe('600');
  }
  expect(fs.readlinkSync(`${state}/models/${incumbent.id}`)).toBe(
    snapshotOf(`${root}/hub`, incumbent),
  );
  expect(fs.readlinkSync(`${state}/bin/node`)).toBe(process.execPath);
  // the search tools are copies, so one mise prunes mid-run is still there
  const areFiles = ['fd', 'rg'].map((name) => fs.lstatSync(`${state}/bin/${name}`).isFile());
  expect(areFiles).toEqual([true, true]);
  await Bun.write(`${state}/base/settings.json`, JSON.stringify({ own: 1, server: { port: 1 } }));
  fs.symlinkSync('/nowhere', `${state}/models/stale`);
  const again = await installed(env);
  expect(again.code).toBe(0);
  expect(await Bun.file(`${state}/key`).text()).toBe(key);
  expect(fs.readdirSync(`${state}/models`)).toEqual([incumbent.id]);
  expect(await Bun.file(`${state}/base/settings.json`).json()).toEqual({
    idle_timeout: { idle_timeout_seconds: IDLE_SECONDS },
    own: 1,
    server: { cors_origins: [], port: 1 },
  });
  const { repo, revision } = incumbent;
  expect(await installed({ ...env, HF_HUB_CACHE: `${root}/empty` })).toEqual({
    code: 1,
    stderr: `line-walk: no weights at ${snapshotOf(`${root}/empty`, incumbent)}: hf download ${repo} --revision ${revision}\n`,
    stdout: '',
  });
  // a search tool that does not answer is never stamped as installed, nor what stood before left stamped
  expect(await rejectionOf(installed({ ...env, LW_FAIL: 'rg' }))).toBe(
    `Error: pi's tools in ${state}/bin do not find what is there, so a walk would miss it unsaid: rg (exit 1): mise ERROR not trusted`,
  );
  expect(await Bun.file(`${state}/pins`).exists()).toBe(false);
  // nor is one whose oMLX settings cannot be read, so stamped only once all is in place
  await Bun.write(`${state}/base/settings.json`, '{');
  expect(await rejectionOf(installed(env))).toStartWith('SyntaxError: ');
  expect(await Bun.file(`${state}/pins`).exists()).toBe(false);
  fs.rmSync(`${state}/base/settings.json`);
  // pi's directory gone, so npm runs again; a failing npm leaves only a part, and a rerun converges
  fs.rmSync(`${state}/pi`, { force: true, recursive: true });
  expect(await rejectionOf(installed({ ...env, LW_FAIL: 'npm' }))).toMatch(
    /npm ci --prefix \S+ --no-audit --no-fund exited 3: …0{380} npm: asked to fail$/u,
  );
  const [part = '', ...others] = fs.readdirSync(`${state}/pi`);
  expect([part.endsWith('.part'), others]).toEqual([true, []]);
  // what a killed install left beside a link, in a file longer than the next and in pi's directory: none survives it
  const leftovers = ['bin/node.part', 'pins.part', `pi/${part}/stray`];
  for (const name of leftovers) {
    fs.writeFileSync(`${state}/${name}`, 'x'.repeat(IDLE_SECONDS));
  }
  const converged = Bun.spawn([process.execPath, INSTALL], { env });
  expect([await converged.exited, await converged.stdout.text()]).toEqual([0, again.stdout]);
  const [tree = '', ...rest] = fs.readdirSync(`${state}/pi`);
  expect([part.startsWith(`${tree}.`), rest]).toEqual([true, []]);
  const left = [...leftovers, `pi/${tree}/stray`];
  expect(left.filter((name) => fs.existsSync(`${state}/${name}`))).toEqual([]);
  // a lock moved under the same version is installed afresh, the tree before it and a venv of another pin gone
  const moved = await shortSkill(root);
  fs.unlinkSync(`${moved}/local`);
  fs.cpSync(`${SKILL}/local`, `${moved}/local`, { recursive: true });
  const lock = `${moved}/local/pi/package-lock.json`;
  await Bun.write(lock, `${await Bun.file(lock).text()}\n`);
  fs.mkdirSync(`${state}/venv/0.0.1/lib`, { recursive: true });
  // a second model of one snapshot
  const roster = [incumbent, { ...incumbent, id: 'second' }];
  await Bun.write(`${moved}/local/roster.json`, JSON.stringify(roster));
  const [before = ''] = fs.readdirSync(`${state}/pi`);
  const both = await installed(env, moved);
  expect(both).toMatchObject({ code: 0, stderr: '' });
  expect(both.stdout).toContain(
    `, ${incumbent.id} @ ${incumbent.revision}, second @ ${incumbent.revision} in ${state}\n`,
  );
  const [after = '', ...older] = fs.readdirSync(`${state}/pi`);
  const version = before.slice(0, before.indexOf('-') + 1);
  expect([after.startsWith(version), after === before, older]).toEqual([true, false, []]);
  expect(fs.readlinkSync(`${state}/bin/pi`)).toStartWith(`${state}/pi/${after}/`);
  expect(fs.readdirSync(`${state}/venv`)).toHaveLength(1);
  const empty = `${root}/empty-skill`;
  await Bun.write(`${empty}/local/roster.json`, '[]');
  expect(await rejectionOf(installed(env, empty))).toBe(
    `Error: ${empty}/local/roster.json lists no model`,
  );
  // the entry: one bannered line and exit 1 on a throw
  fs.rmSync(`${state}/venv`, { recursive: true });
  const failed = Bun.spawn([process.execPath, INSTALL], {
    env: { ...env, LW_FAIL: 'uv' },
    stderr: 'pipe',
  });
  const [code, stderr] = await Promise.all([failed.exited, failed.stderr.text()]);
  expect(code).toBe(1);
  expect(stderr).toMatch(
    /^line-walk install: Error: uv venv --relocatable .+ exited 3: uv: asked to fail\n$/u,
  );
});

test('a pi run serves its own oMLX: refused until installed from these pins; the key by environment; warmed, then TERMed when the run ends, its agent directory gone', async () => {
  const { env, repository, root, state } = await rig({ 'a.ts': 'a\n' });
  const os = process.getBuiltinModule('node:os');
  const fs = process.getBuiltinModule('node:fs');
  const walked = await invoke(env, [repository, 'a.ts', '--walker', 'pi', '--jobs', JOBS]);
  expect(walked).toMatchObject({ code: 0, stderr: '' });
  const [started, ...rest] = await omlxCalls(state);
  const { argv, home, isKeyed } = parse(started, startShape);
  const at = (flag: string): string => argv[argv.indexOf(flag) + 1] ?? '';
  expect(argv).toEqual([
    'serve',
    '--model-dir',
    `${state}/models`,
    '--no-hf-cache',
    '--base-path',
    `${state}/base`,
    '--host',
    '127.0.0.1',
    '--port',
    at('--port'),
    '--headless',
    '--memory-guard-gb',
    at('--memory-guard-gb'),
    '--paged-ssd-cache-max-size',
    '20GB',
  ]);
  const SHARE = 0.75;
  const guard = Math.floor((os.totalmem() * SHARE) / GIB);
  expect(at('--memory-guard-gb')).toBe(String(guard));
  expect([home, isKeyed]).toEqual([`${state}/home`, true]);
  const key = await Bun.file(`${state}/key`).text();
  expect(argv.join(' ')).not.toContain(key.trim());
  // the warm's one token, a chat per walk at the roster's output cap, then the drain
  const made = await calls(root);
  const chats = made.map(() => `chat ${ROSTER[0].maxTokens}`);
  expect(rest).toEqual(['chat 1', ...chats, 'term']);
  expect(fs.readdirSync(`${root}/tmp`)).toEqual([]);

  await Bun.write(`${state}/pins`, 'stale');
  expect(await invoke(env, [repository, '--walker', 'pi'], { skill: SKILL })).toEqual({
    code: 1,
    stderr: `line-walk: ${state} is not installed from ${SKILL}/local: run bun ${SKILL}/install.ts\n`,
    stdout: '',
  });
  expect(await omlxCalls(state)).toHaveLength(rest.length + 1);
});

/**
a pi run of three files whose fake oMLX runs in `mode`, its log begun anew
*/
const omlxRig = async (): Promise<
  Awaited<ReturnType<typeof rig>> & { walk: (mode: string, signal?: AbortSignal) => Promise<Run> }
> => {
  const world = await rig({ 'a.ts': 'a\n', 'b.ts': 'b\n', 'hang.ts': 'h\n' });
  const walk = async (mode: string, signal?: AbortSignal): Promise<Run> => {
    const base = `${world.state}/base`;
    await Promise.all([Bun.write(`${base}/mode`, mode), Bun.write(`${base}/calls`, '')]);
    const argv = [world.repository, '--walker', 'pi', '--jobs', SEQUENTIAL];
    return portless(await invoke(world.env, argv, { signal }));
  };
  return { ...world, walk };
};
/**
the last line of the fake oMLX's log, and whether its process is gone, reaped by the driver before its run ended
*/
const stoppedOf = async (state: string): Promise<[unknown, boolean]> => {
  const logged = await omlxCalls(state);
  const { pid } = parse(logged[0], startShape);
  try {
    process.kill(pid, 0);
    return [logged.at(-1), false];
  } catch {
    return [logged.at(-1), true];
  }
};

const failing = (why: string): Run => ({ code: 1, stderr: `${why}\n`, stdout: '' });
test('a pi run fails loudly when its oMLX exits as it boots, or answers its health other than 200, naming oMLX, the bound and what it last said; the warm refused is never retried, the memory guard named', async () => {
  const { root, state, walk } = await omlxRig();
  // the end of a body too long to tell, shown as cut
  const TOLD = 400;
  const BODY = `…${'x'.repeat(TOLD - 1)}`;
  expect(await walk('crash')).toEqual(failing(`${UNBOOTED} it exited 5; it last said: boom`));
  expect(await walk('sick')).toEqual(
    failing(`${UNBOOTED} its health answered 503: ${BODY}; it last said: ${BOOTED}`),
  );
  expect(await walk('refuse')).toEqual(
    failing(
      `line-walk: oMLX's memory guard refused ${ROSTER[0].id} (507): past the ceiling --memory-guard-gb pins, which counts no other process: ${BODY}`,
    ),
  );
  // one warm, never a second
  const logged = await omlxCalls(state);
  expect(logged.filter((line) => line === 'chat 1')).toHaveLength(1);
  expect(await Bun.file(`${root}/calls`).exists()).toBe(false);
});

/**
`fetch` spied on until disposed, `asked` once it is first called
*/
const fetching = (): Disposable & { asked: Promise<unknown> } => {
  const { promise, resolve } = Promise.withResolvers<unknown>();
  const { fetch: real } = globalThis;
  const asking = async (...given: Parameters<typeof fetch>): Promise<Response> => {
    const answering = real(...given);
    resolve(true);
    return answering;
  };
  const { preconnect } = real;
  const spy = spyOn(globalThis, 'fetch').mockImplementation(Object.assign(asking, { preconnect }));
  return {
    [Symbol.dispose]: (): void => {
      spy.mockRestore();
    },
    asked: promise,
  };
};
const UNANSWERED = `${UNBOOTED} no answer to its health; it last said: ${BOOTED}`;
const UNWARMED = `line-walk: oMLX did not answer the warm within its 300 s: TimeoutError: The operation timed out.; it last said: ${BOOTED}`;
// how far each gets, told by its log's `reached` or, never listening, by the driver's own request
test.each([
  { bound: BOOT_BOUND_MS, mode: 'deaf', reached: '', what: 'listens', why: UNANSWERED },
  {
    bound: BOOT_BOUND_MS,
    mode: 'stall',
    reached: '"health"\n',
    what: 'answers its health',
    why: UNANSWERED,
  },
  {
    bound: LOAD_BOUND_MS,
    mode: 'hold',
    reached: '"chat 1"\n',
    what: 'answers the warm',
    why: UNWARMED,
  },
])(
  'a pi run whose oMLX never $what ends at the bound, saying what oMLX last said, oMLX stopped',
  async ({ bound, mode, reached, why }) => {
    const { state, walk } = await omlxRig();
    using fetched = fetching();
    jest.useFakeTimers();
    try {
      const logged = await toldOf(`${state}/base/calls`);
      const running = walk(mode);
      await Promise.all([fetched.asked, logged.until((text) => text.includes(reached))]);
      jest.advanceTimersByTime(bound);
      expect(await running).toEqual(failing(why));
    } finally {
      jest.useRealTimers();
    }
    expect(await stoppedOf(state)).toEqual(['term', true]);
  },
);

test('a pi run stopped while its oMLX boots walks nothing and is no failure; one whose oMLX dies mid-run fails, and ends there', async () => {
  const { env, repository, root, state, walk } = await omlxRig();
  const stop = new AbortController();
  const begun = await toldOf(`${state}/base/calls`);
  const muted = walk('mute', stop.signal);
  // the mute oMLX's start record: it is running, and will never end its startup
  await begun.until((text) => text !== '');
  stop.abort();
  // stopped during the boot: drained, nothing walked, no failure
  const stopped = { code: 0, stderr: '', stdout: BOOT_STOPPED };
  expect(await muted).toEqual(stopped);
  // a run aborted before it began waits for no start
  expect(await walk('mute', AbortSignal.abort())).toEqual(stopped);
  // the death ends the run: no unit after the dying walk is started, none of 10 passes spent re-throwing the abort
  // ⁅measured 2026-12-21 · 23 units re-thrown a pass to --passes' 10, 0.5 s quiet, past bun's 5 s at load 8⁆
  const died = await walk('die');
  expect(died.code).toBe(1);
  expect(died.stderr).toContain(`line-walk: oMLX exited 9 mid-run; it last said: ${BOOTED}\n`);
  expect(died.stdout).toBe(
    'file a.ts error\nstopped short of the fixed point after 1 pass: 1 walked, 1 errors\n',
  );
  // oMLX killed under a walk in flight: the walk it ends errs, never reads as the run's stop
  await Promise.all([Bun.write(`${state}/base/mode`, ''), Bun.write(`${state}/base/calls`, '')]);
  const hung = await toldOf(`${root}/hang-pids`);
  const dying = invoke(env, [repository, 'hang.ts', '--walker', 'pi', '--jobs', SEQUENTIAL]);
  await hung.until((text) => text !== '');
  const [started] = await omlxCalls(state);
  process.kill(parse(started, startShape).pid, 'SIGKILL');
  const killed = await dying;
  expect(killed.code).toBe(1);
  expect(killed.stderr).toContain('line-walk: hang.ts: pi ended by SIGKILL (its oMLX died): ');
  expect(killed.stdout).toStartWith('file hang.ts error\n');
});

/**
whether fake-omlx.ts's log tells the warm's one-token chat asked
*/
const isWarming = (text: string): boolean => text.includes('"chat 1"\n');
// listening half a second after it says its startup is complete, a connect till then held, or refused; or saying so with more after it in the same write than the driver keeps
test.each(['late', 'shut', 'wordy'])(
  'a pi run hears its oMLX is up, its health asked before it listens or its startup line read under a flood, %s',
  async (mode) => {
    const { env, repository, state } = await omlxRig();
    await Bun.write(`${state}/base/mode`, mode);
    const late = [repository, 'a.ts', '--walker', 'pi', '--jobs', SEQUENTIAL];
    expect(await invoke(env, late)).toMatchObject({ code: 0, stderr: '' });
  },
);

test('a stop mid-warm-up drains oMLX and exits 0, nothing walked', async () => {
  const { env, repository, state, walk } = await omlxRig();
  const stop = new AbortController();
  const warmed = await toldOf(`${state}/base/calls`);
  const stopping = walk('hold', stop.signal);
  await warmed.until(isWarming);
  stop.abort();
  expect(await stopping).toEqual({ code: 0, stderr: '', stdout: BOOT_STOPPED });
  expect(await stoppedOf(state)).toEqual(['term', true]);
  // walk.ts stopped mid-warm-up drains, its oMLX stopped, and exits 0 as any stop does
  await Bun.write(`${state}/base/calls`, '');
  const warming = await toldOf(`${state}/base/calls`);
  const child = Bun.spawn([process.execPath, ENTRY, repository, '--walker', 'pi'], {
    env,
    stderr: 'pipe',
    stdout: 'pipe',
  });
  try {
    await warming.until(isWarming);
    child.kill('SIGTERM');
    const ended = await Promise.all([child.exited, child.stderr.text(), child.stdout.text()]);
    expect(ended).toEqual([
      0,
      'line-walk: SIGTERM: stopping, the walks in flight ended\n',
      BOOT_STOPPED,
    ]);
  } finally {
    child.kill('SIGKILL');
  }
  expect(await stoppedOf(state)).toEqual(['term', true]);
});

test("one pi run at a time, by the state directory's run lock, the second refused naming the holder; none boots oMLX short of free memory for the incumbent and a margin, nor reads a garbled vm_stat", async () => {
  const { env, repository, root, state } = await rig({ 'a.ts': 'a\n' });
  const argv = [repository, 'a.ts', '--walker', 'pi', '--jobs', JOBS];
  {
    await using live = await holding(`${state}/run.lock`);
    expect(await invoke(env, argv)).toEqual({
      code: 1,
      stderr: `line-walk: another pi run or install holds ${state}/run.lock (pid ${live.pid}); one at a time\n`,
      stdout: '',
    });
    // nor does an install replace what that run stands on
    const before = await Bun.file(`${state}/pins`).text();
    await Bun.write(`${state}/pins`, 'older');
    expect(await installed(env)).toMatchObject({ code: 1, stdout: '' });
    expect(await Bun.file(`${state}/pins`).text()).toBe('older');
    await Bun.write(`${state}/pins`, before);
  }
  expect(await omlxCalls(state)).toEqual([]);
  // the file a killed holder left, its lock gone with it, is taken over and let go
  await Bun.write(`${state}/run.lock`, '1');
  // the model's weights 2 GiB, one file a link as the hub cache holds them: with the 4 GiB margin 6 GiB free boots oMLX
  const fs = process.getBuiltinModule('node:fs');
  const model = `${state}/models/${ROSTER[0].id}`;
  fs.unlinkSync(model);
  fs.symlinkSync(`${root}/weights`, model);
  fs.mkdirSync(`${root}/weights/deep`, { recursive: true });
  fs.symlinkSync(`${root}/blob`, `${root}/weights/deep/linked`);
  // beside another model's, which count for nothing
  for (const path of ['blob', 'weights/own', 'state/line-walk/models/other']) {
    fs.writeFileSync(`${root}/${path}`, '');
    fs.truncateSync(`${root}/${path}`, GIB);
  }
  // 6 GiB less the stub's one inactive page and one speculative
  const PAGES = 393_214;
  const FREE_CUT = 400;
  const enough = { ...env, LW_FREE: String(PAGES) };
  expect(await invoke(enough, argv)).toMatchObject({ code: 0, stderr: '' });
  expect(await Bun.file(`${state}/run.lock`).exists()).toBe(false);

  const before = await omlxCalls(state);
  const short = await invoke({ ...env, LW_FREE: String(PAGES - 1) }, argv);
  expect(short).toEqual({
    code: 1,
    stderr: `line-walk: 6.0 GiB free, below ${ROSTER[0].id} (2.0 GiB) and a 4 GiB margin: another model may be loaded, rift's perhaps; free it, then walk again\n`,
    stdout: '',
  });
  // a count that is none, told by the report's last 400 characters, no page size, and an exit past a whole report
  const garbled = 'without its page size and free, inactive, speculative pages: ';
  const many = await rejectionOf(invoke({ ...env, LW_FREE: 'x'.repeat(FREE_CUT) }, argv));
  expect(many).toStartWith(`Error: vm_stat exited 0 ${garbled}`);
  expect(many.slice(many.indexOf(garbled) + garbled.length)).toHaveLength(FREE_CUT);
  const report = 'Pages free: 9.\nPages inactive: 9.\nPages speculative: 9.\n';
  const stub = `${root}/bin/vm_stat`;
  await Bun.write(stub, `#!/bin/sh\necho "${report}"\n`);
  await Bun.$`chmod 755 ${stub}`;
  expect(await rejectionOf(invoke(env, argv))).toStartWith(`Error: vm_stat exited 0 ${garbled}`);
  await Bun.write(stub, `#!/bin/sh\necho "page size of 1 bytes\n${report}"\nexit 3\n`);
  const exited = `Error: vm_stat exited 3 ${garbled}page size of 1 bytes\n${report.trim()}`;
  expect(await rejectionOf(invoke(env, argv))).toBe(exited);
  expect(await omlxCalls(state)).toHaveLength(before.length);
  expect(await Bun.file(`${state}/run.lock`).exists()).toBe(false);
});

test("walk.ts killed mid pi run: its oMLX's watchdog reads the driver's death and TERMs it", async () => {
  const { env, repository, state } = await rig({ 'a.ts': 'a\n' });
  const term = await toldOf(`${state}/base/calls`);
  const argv = [ENTRY, repository, '--walker', 'pi', '--forever', '--jobs', SEQUENTIAL];
  const child = Bun.spawn([process.execPath, ...argv], { env, stdout: 'pipe' });
  const out = stream();
  const decoder = new TextDecoder();
  const reading = child.stdout.pipeTo(
    new WritableStream({
      write: (chunk): void => {
        out.write(decoder.decode(chunk));
      },
    }),
  );
  // a walk done: oMLX is serving
  await out.until((text) => text.includes(' findings'));
  child.kill('SIGKILL');
  await Promise.all([reading, child.exited, term.until((text) => text.includes('"term"\n'))]);
  const logged = await omlxCalls(state);
  expect(logged.at(-1)).toBe('term');
});
