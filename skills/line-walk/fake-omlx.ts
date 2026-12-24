#!/usr/bin/env bun
// fake-omlx.ts serve <omlx serve's flags>: the `omlx` stand-in the stub `uv` installs in rig.ts's scratch, loading no
// model. It appends {argv, home, isKeyed, pid} to <base path>/calls, `term` when a SIGTERM drains it, and `chat <n>`
// per chat request (`max_tokens` n); `<base path>/mode` picks its behaviour: `crash` exits 5 before it binds, `mute`
// never ends its startup, `late` listens half a second after it and logs on stdout, `shut` listens as late, refusing each connect till then as macOS ends one held too long, `gone` refuses them so and exits 5 instead of listening,`stubborn` outlives a SIGTERM,
// `busy` answers a chat 503, `gated` listens once the test writes to the FIFO `<base path>/listen`, `deaf` never listens,
// `sick` answers health 503, `stall` logs `health` and never answers it, `hold` never answers the warm, `refuse`
// answers the warm 507, `die` exits 9 at the first chat after the warm, `escaped` starts a child that leaves its process
// group, its stdout and stderr still the server's (pid in <base path>/escaped-pid), `wordy` logs 2,000 characters more
// in the write that tells its startup complete. Otherwise it binds, logs uvicorn's
// running line, logs its startup complete, listens, answers health 200, and a chat 200 when its bearer is OMLX_API_KEY's
// (401 when not; 400 at another path, or for a warm not the driver's own).
import { FFIType, dlopen } from 'bun:ffi';
import { log } from './fake-log';

const argv = Bun.argv.slice(2);
const flag = (name: string): string => argv[argv.indexOf(name) + 1] ?? '';
const base = flag('--base-path');
const { HOME: home = '', OMLX_API_KEY: key = '' } = Bun.env;
const fs = process.getBuiltinModule('node:fs/promises');
const record = async (line: unknown): Promise<void> => log(`${base}/calls`, JSON.stringify(line));
const modeFile = Bun.file(`${base}/mode`);
const written = (await modeFile.exists()) ? await modeFile.text() : '';
const mode = written.trim();
await record({ argv, home, isKeyed: key !== '', pid: process.pid });
if (mode === 'crash') {
  const CRASHED = 5;
  process.stderr.write('boom\n');
  process.exit(CRASHED);
}
const DIED = 9;
const OK = 200;
const REFUSED = 507;
const SICK = 503;
const UNAUTHORIZED = 401;
const MISASKED = 400;
const STATUS = {
  died: DIED,
  misasked: MISASKED,
  ok: OK,
  refused: REFUSED,
  sick: SICK,
  unauthorized: UNAUTHORIZED,
};
// a refusal's body, longer than the driver tells: a head it cuts, then the 400 characters it shows
const LONG = `cut${'x'.repeat(OK + OK)}`;
process.on('SIGTERM', () => {
  void record('term').then(() => {
    if (mode === 'stubborn') {
      return;
    }
    // drained, uvicorn raises the signal again, so it dies by it
    process.removeAllListeners('SIGTERM');
    process.kill(process.pid, 'SIGTERM');
  });
});
const answers = { chats: 0 };
const said = (line: string): void => {
  (mode === 'late' ? process.stdout : process.stderr).write(`INFO:     ${line}\n`);
};
// oMLX's order: the socket bound and the running line logged, the app loaded, its startup logged complete, the listen
const { symbols: libc } = dlopen('/usr/lib/libSystem.B.dylib', {
  bind: { args: [FFIType.i32, FFIType.ptr, FFIType.i32], returns: FFIType.i32 },
  close: { args: [FFIType.i32], returns: FFIType.i32 },
  socket: { args: [FFIType.i32, FFIType.i32, FFIType.i32], returns: FFIType.i32 },
});
const [AF_INET, SOCK_STREAM] = [2, 1];
const HEX = 16;
const port = Number(flag('--port'))
  .toString(HEX)
  .padStart(2 * 2, '0');
// a sockaddr_in: its length, its family, the port, 127.0.0.1, zeros
const address = Uint8Array.fromHex(`1002${port}7f000001${'0'.repeat(HEX)}`);
const held = libc.socket(AF_INET, SOCK_STREAM, 0);
if (libc.bind(held, address, address.byteLength) !== 0) {
  throw new Error(`fake-omlx: cannot bind ${flag('--port')}`);
}
said(`Uvicorn running on http://${flag('--host')}:${flag('--port')} (Press CTRL+C to quit)`);
// the line and the listen are two steps in these modes; in the rest the line is told once it listens, so no test waits out a SYN the kernel sends again a second later
const isSplit = ['deaf', 'gated', 'gone', 'late', 'shut'].includes(mode);
// more after it, in one write, than twice what the driver keeps
const WORDS = 2000;
const COMPLETE = `Application startup complete.${mode === 'wordy' ? `\n${'x'.repeat(WORDS)}` : ''}`;
if (isSplit) {
  said(COMPLETE);
}
if (mode === 'gone' || mode === 'shut') {
  libc.close(held);
}
if (mode === 'gone') {
  // long enough for its health to be asked, refused and asked again
  const GONE_MS = 500;
  const EXITED = 5;
  await Bun.sleep(GONE_MS);
  process.exit(EXITED);
}
// the driver's warm, whole
const WARM =
  /^\{"max_tokens":1,"messages":\[\{"content":"hi","role":"user"\}\],"model":"[^"]+"\}$/u;
switch (mode) {
  case 'late':
  case 'shut': {
    const LATE_MS = 500;
    await Bun.sleep(LATE_MS);
    break;
  }
  case 'gated': {
    await fs.readFile(`${base}/listen`);
    break;
  }
  case 'escaped': {
    // ends itself within the minute, so one a failed test leaves goes too
    const child = Bun.spawn(['/bin/sleep', '60'], {
      detached: true,
      stderr: 'inherit',
      stdin: 'ignore',
      stdout: 'inherit',
    });
    child.unref();
    await Bun.write(`${base}/escaped-pid`, String(child.pid));
    break;
  }
  default:
}
const serve = (options: Parameters<typeof Bun.serve>[0]): void => {
  if (mode === 'deaf' || mode === 'mute') {
    return;
  }
  if (mode !== 'shut') {
    libc.close(held);
  }
  Bun.serve(options);
};
const answered = (): Response =>
  Response.json({ choices: [{ message: { content: 'ok' } }] }, { status: STATUS.ok });
// a chat's answer in the modes that give another
const CHATS: Readonly<Record<string, () => Promise<Response> | Response>> = {
  busy: () => new Response(LONG, { status: STATUS.sick }),
  die: () => {
    answers.chats += 1;
    return answers.chats > 1 ? process.exit(STATUS.died) : answered();
  },
  hold: async () => Promise.withResolvers<Response>().promise,
  refuse: () => new Response(LONG, { status: STATUS.refused }),
};
const misasked = (): Response => new Response('misasked', { status: STATUS.misasked });
serve({
  fetch: misasked,
  hostname: flag('--host'),
  port: Number(flag('--port')),
  routes: {
    '/health': async () => {
      if (mode === 'stall') {
        await record('health');
        return Promise.withResolvers<Response>().promise;
      }
      return mode === 'sick'
        ? new Response(LONG, { status: STATUS.sick })
        : new Response('{}', { status: STATUS.ok });
    },
    '/v1/chat/completions': async (request) => {
      if (request.headers.get('authorization') !== `Bearer ${key}`) {
        return new Response('unkeyed', { status: STATUS.unauthorized });
      }
      const body = await request.text();
      const { tokens = '' } = /"max_tokens":(?<tokens>\d+)/u.exec(body)?.groups ?? {};
      const isJson = request.headers.get('content-type') === 'application/json';
      if (tokens === '1' && !(isJson && WARM.test(body))) {
        return misasked();
      }
      await record(`chat ${tokens}`);
      return (CHATS[mode] ?? answered)();
    },
  },
});
if (!isSplit && mode !== 'mute') {
  said(COMPLETE);
}
if (mode === 'deaf' || mode === 'mute') {
  // listening on nothing, it lives on as a server would, ending itself within the minute so an orphan goes too
  const MINUTE_MS = 60_000;
  setTimeout(() => {
    process.exit(0);
  }, MINUTE_MS);
}
