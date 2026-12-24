// serve: a pi run's own oMLX (docs/index.html#local). Spawned on a loopback port under a watchdog that leads its
// own process group, its key by environment (argv shows in `ps`), HOME and PATH its own; up once it answers its health,
// asked when its startup is logged complete, then the incumbent warmed with one token. Whatever keeps it from ready, an
// answer other than 200 (the memory guard's 507 among them, never retried), its exit, a bound spent or the run's stop,
// is the handle's `why`. Disposed, it closes the child's stdin, which the watchdog reads as the driver's end, as it
// reads the driver's death: the group is TERMed, given the drain, then KILLed.
import { int, object, parse, string } from 'verax';
import { abortedOf } from './aborted';
import type { Io } from './context';
import { TOLD, tailOf } from './shown';
import { SYSTEM_PATH } from './tools';
import { follow, killGroup, readOut } from './walker';

const MS = 1000;
// a drained oMLX's budget: the driver waits this long before it KILLs the group, the watchdog twice this
const DRAIN = 30;
// a cold start, and a cold load of the model by the warm's one token
const BOOT = 120;
const LOAD = 300;
const OK = 200;
const REFUSED = 507;
const GIB = 1_073_741_824;
// oMLX may hold three quarters of the host's memory, a quarter kept for the system and the owner's apps: 48 GB of a
// 64 GB Mac, the ceiling the incumbent was measured under (about 30 GB loaded). A pinned ceiling is oMLX's custom tier,
// which skips its dynamic, system-wide one (process_memory_enforcer.py), so a 507 says the model overran this ceiling,
// never that another process holds the memory: local.ts checks free memory before the boot ⁅verified 2026-12-21 · oMLX
// 0.8.6rc1 source⁆
const GUARD = 0.75;
// the last line oMLX logs before it listens. It binds its socket itself, logging `Uvicorn running on`, then loads its
// app and runs the lifespan's startup, which ends in this line, then listens (cli.py's bind_listener; uvicorn's
// config.py bind_socket, server.py startup) ⁅verified 2026-12-24 · oMLX 0.8.6rc1, uvicorn 0.56.0 source, and a first
// boot of each of three fresh installs⁆. A connect to a port bound and not yet listening is neither taken nor refused:
// macOS sends it again after 1, 2, 4 s, then ends it at 7.8 s ⁅measured 2026-12-24 · macOS 27.2, loopback⁆
const STARTED = 'Application startup complete.';
// no event tells the listen, the line's next step: a health that falls between is the kernel's to send again, one it ends asked again after these waits
const FIRST_WAIT_MS = 100;
const MOST_WAIT_MS = 5000;

type Asked = { home: string; io: Io; key: string; model: string; port: number };
type Served = AsyncDisposable & { died: AbortSignal; signal: AbortSignal; why?: string };
type Seen = { started: PromiseWithResolvers<void>; tail: string };
type Child = { exited: Promise<number>; seen: Seen; url: string };

/**
what the child last said
*/
const saidOf = ({ tail }: Seen): string => `it last said: ${tailOf(tail)}`;
/**
a loopback port free now, the kernel's pick
*/
const freePort = async (): Promise<number> => {
  const server = process.getBuiltinModule('node:net').createServer();
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve();
    });
  });
  const { port } = parse(
    server.address(),
    object({ address: string(), family: string(), port: int() }),
  );
  server.close();
  return port;
};
/**
the `sh -c` script that runs its argv as a process group's leader under a watchdog: the group's stdin is the driver's,
and at its end, closed or the driver dead, the group is TERMed, given `drain` seconds, then KILLed; the watchdog holds
none of the group's output, so a straggler of it never keeps the driver reading
*/
const watchdogOf = (drain: number): string =>
  `exec 3<&0; (trap '' TERM; read _ <&3; kill -TERM 0; sleep ${drain}; kill -KILL 0) >/dev/null 2>&1 & exec "$0" "$@" 0</dev/null 3<&-`;
/**
the watchdog's argv around `omlx serve`: the models and oMLX's data under the state directory, the Hugging Face cache
unscanned, headless on loopback, the memory guard's ceiling in GB from the host's memory
*/
const argvOf = (home: string, port: number): string[] => {
  const os = process.getBuiltinModule('node:os');
  const guard = Math.floor((os.totalmem() * GUARD) / GIB);
  return [
    '/bin/sh',
    '-c',
    watchdogOf(2 * DRAIN),
    `${home}/bin/omlx`,
    'serve',
    '--model-dir',
    `${home}/models`,
    '--no-hf-cache',
    '--base-path',
    `${home}/base`,
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    '--headless',
    '--memory-guard-gb',
    String(guard),
    '--paged-ssd-cache-max-size',
    '20GB',
  ];
};
/**
`stream` read to its end, or until `cut`, into `seen.tail`, its end (follow); `seen.started` resolved at STARTED
*/
const pump = async (
  stream: ReadableStream<Uint8Array>,
  seen: Seen,
  cut: AbortSignal,
): Promise<void> => {
  const onText = (): void => {
    if (seen.tail.includes(STARTED)) {
      seen.started.resolve();
    }
  };
  // past what is told (tailOf), so what is cut is told as cut
  await follow(stream, seen, { cut, onText, size: 2 * TOLD });
};
/**
what oMLX answered at `url`, its status and its body's tail, or the request's own error
*/
const answerOf = async (
  url: string,
  asked: RequestInit,
): Promise<{ body: string; status: number } | { error: string }> => {
  try {
    const answer = await fetch(url, asked);
    return { body: tailOf(await answer.text()), status: answer.status };
  } catch (error) {
    return { error: String(error) };
  }
};
/**
why the child's health is not a 200: its answer, or none before `booting` ended. A connect refused or timed out before
that is asked again, `wait` ms later and twice as long each time, up to MOST_WAIT_MS
*/
const healthOf = async (
  url: string,
  booting: AbortSignal,
  wait = FIRST_WAIT_MS,
): Promise<string | undefined> => {
  const answer = await answerOf(url, { signal: booting });
  if ('status' in answer) {
    return answer.status === OK
      ? undefined
      : `its health answered ${answer.status}: ${answer.body}`;
  }
  if (booting.aborted) {
    return 'no answer to its health';
  }
  await abortedOf(AbortSignal.any([booting, AbortSignal.timeout(wait)]));
  return healthOf(url, booting, Math.min(2 * wait, MOST_WAIT_MS));
};
/**
why the child is not up: it exited, or its health, asked once it logged STARTED, is not a 200 before `ending` or BOOT. A
child that exited is asked nothing more: its port may be another's
*/
const bootedOf = async (
  { exited, seen, url }: Child,
  ending: AbortSignal,
): Promise<string | undefined> => {
  const over = new AbortController();
  const booting = AbortSignal.any([ending, over.signal, AbortSignal.timeout(BOOT * MS)]);
  const exitedFirst = async (): Promise<string> => `it exited ${await exited}`;
  const answered = async (): Promise<string | undefined> => {
    await Promise.race([seen.started.promise, abortedOf(booting)]);
    return healthOf(`${url}/health`, booting);
  };
  const why = await Promise.race([answered(), exitedFirst()]);
  over.abort();
  return why === undefined
    ? undefined
    : `oMLX did not boot within its ${BOOT} s: ${why}; ${saidOf(seen)}`;
};
/**
why the warm, one token of `model`, was not answered 200: the memory guard's refusal named, any other answer with its
body's tail, or none
*/
const warmedOf = async (
  { key, model }: Asked,
  { seen, url }: Child,
  signal: AbortSignal,
): Promise<string | undefined> => {
  const answer = await answerOf(`${url}/v1/chat/completions`, {
    body: JSON.stringify({ max_tokens: 1, messages: [{ content: 'hi', role: 'user' }], model }),
    headers: { 'authorization': `Bearer ${key}`, 'content-type': 'application/json' },
    method: 'POST',
    signal: AbortSignal.any([signal, AbortSignal.timeout(LOAD * MS)]),
  });
  if ('error' in answer) {
    return `oMLX did not answer the warm within its ${LOAD} s: ${answer.error}; ${saidOf(seen)}`;
  }
  if (answer.status === OK) {
    return undefined;
  }
  return answer.status === REFUSED
    ? `oMLX's memory guard refused ${model} (507): past the ceiling --memory-guard-gb pins, which counts no other process: ${answer.body}`
    : `oMLX answered the warm with ${answer.status}: ${answer.body}`;
};
/**
why the child is not ready: it did not boot, or did not answer the warm
*/
const readiedOf = async (
  asked: Asked,
  child: Child,
  signal: AbortSignal,
): Promise<string | undefined> => (await bootedOf(child, signal)) ?? warmedOf(asked, child, signal);
/**
the child's exit while it serves told and `died` aborted; an exit after `stopping` aborted is the stop's
*/
const watch = async (
  { exited, io, seen }: { exited: Promise<number>; io: Io; seen: Seen },
  { died, stopping }: { died: AbortController; stopping: AbortSignal },
): Promise<void> => {
  const code = await exited;
  if (stopping.aborted) {
    return;
  }
  io.stderr(`oMLX exited ${code} mid-run; ${saidOf(seen)}`);
  died.abort();
};

/**
the run's oMLX, ready or refused with its `why`; `signal` aborts when the run's does or the child dies while it serves,
which `died` then tells
*/
const serve = async (asked: Asked): Promise<Served> => {
  const child = Bun.spawn(argvOf(asked.home, asked.port), {
    detached: true,
    // the system's PATH, so no shim on the driver's runs under oMLX's own HOME
    env: { HOME: `${asked.home}/home`, OMLX_API_KEY: asked.key, PATH: SYSTEM_PATH },
    stderr: 'pipe',
    stdin: 'pipe',
  });
  const seen: Seen = { started: Promise.withResolvers(), tail: '' };
  const [cut, died, stopping] = [
    new AbortController(),
    new AbortController(),
    new AbortController(),
  ];
  const reading = Promise.all([
    pump(child.stdout, seen, cut.signal),
    pump(child.stderr, seen, cut.signal),
  ]);
  const signal = AbortSignal.any(
    [died.signal, asked.io.signal].filter((each) => each !== undefined),
  );
  // told once its output is read out too, so its last words are all there
  const ended = async (): Promise<number> => {
    const code = await child.exited;
    await readOut(reading, cut);
    return code;
  };
  const [exited, url] = [ended(), `http://127.0.0.1:${asked.port}`];
  const why = await readiedOf(asked, { exited, seen, url }, signal);
  // a child that never served has no death to tell
  const watched = watch(
    { exited, io: asked.io, seen },
    { died, stopping: why === undefined ? stopping.signal : AbortSignal.abort() },
  );
  return {
    // the watchdog told the driver's end, the drain given, then the group KILLed and its output read out: no longer than
    // walker.ts's PIPES_MS, so a descendant that left the group holding it never holds the stop
    async [Symbol.asyncDispose](): Promise<void> {
      stopping.abort();
      await child.stdin.end();
      await Promise.race([child.exited, abortedOf(AbortSignal.timeout(DRAIN * MS))]);
      killGroup(child.pid);
      await readOut(reading, cut);
      await watched;
    },
    died: died.signal,
    signal,
    why,
  };
};

export { freePort, serve, watchdogOf };
