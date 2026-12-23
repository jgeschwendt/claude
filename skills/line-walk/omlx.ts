// serve: a pi run's own oMLX (docs/line-walk.html#local). Spawned on a loopback port under a watchdog that leads its
// own process group, its key by environment (argv shows in `ps`), HOME and PATH its own; started once uvicorn logs
// its socket bound, then its health asked once and the incumbent warmed with one token. A refusal (the memory guard's
// 507 among them) is the handle's `why`, never retried, as is the run's stop while it readies; any other throw while
// it readies stops it, then is rethrown. Disposed,
// it closes the child's stdin, which the watchdog reads as the driver's end, as it reads the driver's death: the group
// is TERMed, given the drain, then KILLed.
import { int, object, parse, string } from 'verax';
import type { Io } from './context';
import { SYSTEM_PATH } from './tools';
import { follow, killGroup, readOut } from './walker';

const MS = 1000;
// a drained oMLX's budget: the driver waits this long before it KILLs the group, the watchdog twice this
const DRAIN = 30;
// a cold start, and a cold load of the model by the warm's one token
const BOOT = 120;
const LOAD = 300;
const TAIL = 400;
const OK = 200;
const REFUSED = 507;
const GIB = 1_073_741_824;
// oMLX may hold three quarters of the host's memory, a quarter kept for the system and the owner's apps: 48 GB of a
// 64 GB Mac, the ceiling the incumbent was measured under (about 30 GB loaded). A pinned ceiling is oMLX's custom tier,
// which skips its dynamic, system-wide one (process_memory_enforcer.py), so a 507 says the model overran this ceiling,
// never that another process holds the memory: local.ts checks free memory before the boot ⁅verified 2026-12-21 · oMLX
// 0.8.6rc1 source⁆
const GUARD = 0.75;
// the line oMLX's pinned uvicorn logs once its socket is bound; its `Application startup complete.` comes before the
// bind, so a health asked at it is refused ⁅verified 2026-12-21 · uvicorn 0.56.0 server.py: startup() awaits the
// lifespan's startup, then create_server, then _log_started_message⁆
const STARTED = 'Uvicorn running on ';

type Asked = { home: string; io: Io; key: string; model: string; port: number };
type Served = AsyncDisposable & { died: AbortSignal; signal: AbortSignal; why?: string };
type Seen = { started: PromiseWithResolvers<void>; tail: string };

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
    object('Address', { address: string(), family: string(), port: int() }),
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
`stream` read to its end, or until `cut`, into `seen.tail`, its last TAIL characters; `seen.started` resolved at
uvicorn's bind line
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
  await follow(stream, seen, { cut, onText, size: TAIL });
};
/**
once `signal` aborts, now if it has
*/
const abortedOf = async (signal: AbortSignal): Promise<void> => {
  await (signal.aborted
    ? Promise.resolve()
    : new Promise((resolve) => {
        signal.addEventListener('abort', resolve, { once: true });
      }));
};
/**
why `answer` to `what` is not a 200: the memory guard's refusal named, anything else with its body's tail
*/
const refusalOf = async (
  what: string,
  answer: Response,
  model: string,
): Promise<string | undefined> => {
  if (answer.status === OK) {
    return undefined;
  }
  const body = await answer.text();
  return answer.status === REFUSED
    ? `oMLX's memory guard refused ${model} (507): past the ceiling --memory-guard-gb pins, which counts no other process: ${body.slice(-TAIL)}`
    : `oMLX answered ${what} with ${answer.status}: ${body.slice(-TAIL)}`;
};
/**
why the child did not start: it exited first, or `booting` (the boot's bound or the run's signal) ended the wait;
nothing once it logged its startup line (`STARTED`)
*/
const bootedOf = async (
  exited: Promise<number>,
  seen: Seen,
  booting: AbortSignal,
): Promise<string | undefined> => {
  const exitedFirst = async (): Promise<string> =>
    `oMLX exited ${await exited} before it started: ${seen.tail.trim()}`;
  const outwaited = async (): Promise<string> => {
    await abortedOf(booting);
    return `oMLX did not start in ${BOOT} s: ${seen.tail.trim()}`;
  };
  const started = async (): Promise<undefined> => {
    await seen.started.promise;
    return undefined;
  };
  return Promise.race([started(), exitedFirst(), outwaited()]);
};
/**
why the child's health is not a 200: its answer, or none before `booting` ended, which spends what is left of the
boot's bound; an unanswered request dies with the child the refusal stops
*/
const healthOf = async (
  url: string,
  booting: AbortSignal,
  model: string,
): Promise<string | undefined> => {
  const outwaited = async (): Promise<string> => {
    await abortedOf(booting);
    return `oMLX did not answer its health in ${BOOT} s of boot`;
  };
  const answered = async (): Promise<string | undefined> =>
    refusalOf('its health', await fetch(`${url}/health`), model);
  return Promise.race([answered(), outwaited()]);
};
/**
why the child is not ready: it did not start, or its health or the warm answered other than 200
*/
const readiedOf = async (
  { key, model, port }: Asked,
  { exited, seen, signal }: { exited: Promise<number>; seen: Seen; signal: AbortSignal },
): Promise<string | undefined> => {
  const url = `http://127.0.0.1:${port}`;
  const warm = {
    body: JSON.stringify({ max_tokens: 1, messages: [{ content: 'hi', role: 'user' }], model }),
    headers: { 'authorization': `Bearer ${key}`, 'content-type': 'application/json' },
    method: 'POST',
    signal: AbortSignal.any([signal, AbortSignal.timeout(LOAD * MS)]),
  };
  // the start and the health share the boot's one bound
  const booting = AbortSignal.any([signal, AbortSignal.timeout(BOOT * MS)]);
  return (
    (await bootedOf(exited, seen, booting)) ??
    (await healthOf(url, booting, model)) ??
    refusalOf('the warm', await fetch(`${url}/v1/chat/completions`, warm), model)
  );
};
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
  io.stderr(`oMLX exited ${code} mid-run: ${seen.tail.trim()}`);
  died.abort();
};

/**
the run's oMLX, ready or refused with its `why`; `signal` aborts when the run's does or the child dies while it serves,
which `died` then tells
*/
const serve = async (asked: Asked): Promise<Served> => {
  const { home, io, key } = asked;
  const child = Bun.spawn(argvOf(home, asked.port), {
    detached: true,
    // the system's PATH, so no shim on the driver's runs under oMLX's own HOME
    env: { HOME: `${home}/home`, OMLX_API_KEY: key, PATH: SYSTEM_PATH },
    stderr: 'pipe',
    stdin: 'pipe',
    stdout: 'pipe',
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
  const signal = AbortSignal.any([died.signal, ...(io.signal === undefined ? [] : [io.signal])]);
  // the watchdog told the driver's end, the drain given, then the group KILLed and its output read out: no longer than
  // walker.ts's PIPES_MS, so a descendant that left the group holding it never holds the stop
  const stop = async (): Promise<void> => {
    stopping.abort();
    await child.stdin.end();
    await Promise.race([child.exited, abortedOf(AbortSignal.timeout(DRAIN * MS))]);
    killGroup(child.pid);
    await readOut(reading, cut);
  };
  // a throw while it readies (a refused health, the warm past its bound) stops it before it is rethrown, so no oMLX
  // outlives a driver that never held its handle; the run's stop is no failure: its why, and the handle stops it
  const readied = async (): Promise<string | undefined> => {
    try {
      return await readiedOf(asked, { exited: child.exited, seen, signal });
    } catch (error) {
      if (io.signal?.aborted === true) {
        return 'the run stopped while oMLX readied';
      }
      await stop();
      throw error;
    }
  };
  const why = await readied();
  // a child that never served has no death to tell
  const watched = watch(
    { exited: child.exited, io, seen },
    { died, stopping: why === undefined ? stopping.signal : AbortSignal.abort() },
  );
  return {
    async [Symbol.asyncDispose]() {
      await Promise.all([stop(), watched]);
    },
    died: died.signal,
    signal,
    why,
  };
};

export { freePort, serve };
