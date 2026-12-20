// serve: a pi run's own oMLX (docs/line-walk.html#local). Spawned on a loopback port under a watchdog that leads its
// own process group, its key by environment (argv shows in `ps`), HOME and PATH its own; started once it logs uvicorn's
// startup line, then its health asked once and the incumbent warmed with one token. A refusal (the memory guard's 507
// among them) is the handle's `why`, never retried. Disposed, it closes the child's stdin, which the watchdog reads as
// the driver's end, as it reads the driver's death: the group is TERMed, given the drain, then KILLed.
import { int, object, parse, string } from 'verax';
import type { Io } from './context';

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
// 64 GB Mac, the ceiling the incumbent was measured under (about 30 GB loaded)
const GUARD = 0.75;
// the line oMLX's pinned uvicorn logs once the app serves
const STARTED = 'Application startup complete.';
// the child's stdin is the driver's: at its end, closed or the driver dead, the group is TERMed, then KILLed; the
// watchdog holds none of the child's output, so a straggler of it (a `sleep` forked past the driver's KILL) never
// keeps the driver reading
const WATCHDOG = `exec 3<&0; (trap '' TERM; read _ <&3; kill -TERM 0; sleep ${2 * DRAIN}; kill -KILL 0) >/dev/null 2>&1 & exec "$0" "$@" 0</dev/null 3<&-`;
// a system PATH, so no shim on the driver's PATH runs under oMLX's own HOME
const PATH = '/usr/bin:/bin:/usr/sbin:/sbin';

type Asked = { home: string; io: Io; key: string; model: string; port: number };
type Served = AsyncDisposable & { hasDied: () => boolean; signal: AbortSignal; why?: string };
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
the watchdog's argv around `omlx serve`: the models and oMLX's data under the state directory, the Hugging Face cache
unscanned, headless on loopback, the memory guard's ceiling in GB from the host's memory
*/
const argvOf = (home: string, port: number): string[] => {
  const os = process.getBuiltinModule('node:os');
  const guard = Math.floor((os.totalmem() * GUARD) / GIB);
  return [
    '/bin/sh',
    '-c',
    WATCHDOG,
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
`stream` read to its end into `seen.tail`, its last bytes; `seen.started` resolved at uvicorn's startup line
*/
const pump = async (stream: ReadableStream<Uint8Array>, seen: Seen): Promise<void> => {
  const decoder = new TextDecoder();
  await stream.pipeTo(
    new WritableStream({
      write: (chunk): void => {
        seen.tail = `${seen.tail}${decoder.decode(chunk, { stream: true })}`.slice(-TAIL);
        if (seen.tail.includes(STARTED)) {
          seen.started.resolve();
        }
      },
    }),
  );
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
    ? `oMLX's memory guard refused ${model} (507): another model holds the memory, rift's perhaps; free it, then walk again`
    : `oMLX answered ${what} with ${answer.status}: ${body.slice(-TAIL)}`;
};
/**
why the child did not start: it exited first, or the boot's bound or the run's signal ended the wait; nothing once
it logged its startup line (`STARTED`)
*/
const bootedOf = async (
  exited: Promise<number>,
  seen: Seen,
  signal: AbortSignal,
): Promise<string | undefined> => {
  const booting = AbortSignal.any([signal, AbortSignal.timeout(BOOT * MS)]);
  const exitedFirst = async (): Promise<string> =>
    `oMLX exited ${await exited} before it started: ${seen.tail.trim()}`;
  const outwaited = async (): Promise<string> => {
    await abortedOf(booting);
    return `oMLX did not start in ${BOOT} s, or the run aborted: ${seen.tail.trim()}`;
  };
  const started = async (): Promise<undefined> => {
    await seen.started.promise;
    return undefined;
  };
  return Promise.race([started(), exitedFirst(), outwaited()]);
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
  return (
    (await bootedOf(exited, seen, signal)) ??
    (await refusalOf('its health', await fetch(`${url}/health`, { signal }), model)) ??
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
which `hasDied` then tells
*/
const serve = async (asked: Asked): Promise<Served> => {
  const { home, io, key } = asked;
  const child = Bun.spawn(argvOf(home, asked.port), {
    detached: true,
    env: { HOME: `${home}/home`, OMLX_API_KEY: key, PATH },
    stderr: 'pipe',
    stdin: 'pipe',
    stdout: 'pipe',
  });
  const seen: Seen = { started: Promise.withResolvers(), tail: '' };
  const drained = Promise.all([pump(child.stdout, seen), pump(child.stderr, seen)]);
  const [died, stopping] = [new AbortController(), new AbortController()];
  const signal = AbortSignal.any([died.signal, ...(io.signal === undefined ? [] : [io.signal])]);
  const why = await readiedOf(asked, { exited: child.exited, seen, signal });
  // a child that never served has no death to tell
  const watched = watch(
    { exited: child.exited, io, seen },
    { died, stopping: why === undefined ? stopping.signal : AbortSignal.abort() },
  );
  return {
    async [Symbol.asyncDispose]() {
      stopping.abort();
      await child.stdin.end();
      await Promise.race([child.exited, abortedOf(AbortSignal.timeout(DRAIN * MS))]);
      process.kill(-child.pid, 'SIGKILL');
      await Promise.all([watched, drained]);
    },
    hasDied: () => died.signal.aborted,
    signal,
    why,
  };
};

export { freePort, serve };
