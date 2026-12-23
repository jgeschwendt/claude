#!/usr/bin/env bun
// fake-omlx.ts serve <omlx serve's flags>: the `omlx` stand-in the stub `uv` installs in rig.ts's scratch, loading no
// model. It appends {argv, home, isKeyed, pid} to <base path>/calls, `term` when a SIGTERM drains it, and `chat <n>`
// per chat request (`max_tokens` n); `<base path>/mode` picks its behaviour: `crash` exits 5 before it starts, `mute`
// never says it started, `late` binds half a second after its lifespan line, `gated` binds once the test writes to the
// FIFO `<base path>/bind`, `deaf` says it runs yet binds nothing,
// `sick` answers health 503, `stall` logs `health` and never answers it, `hold` never answers the warm, `refuse`
// answers the warm 507, `die` exits 9 at the first chat after the warm, `escaped` starts a child that leaves its process
// group, its stdout and stderr still the server's (pid in <base path>/escaped-pid). Otherwise it logs uvicorn's lifespan
// line, binds, logs uvicorn's running line, answers health 200, and a chat 200 when its bearer is OMLX_API_KEY's (401
// when not).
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
const STATUS = { died: DIED, ok: OK, refused: REFUSED, sick: SICK, unauthorized: UNAUTHORIZED };
process.on('SIGTERM', () => {
  void record('term').then(() => process.exit(0));
});
const answers = { chats: 0 };
const said = (line: string): void => {
  process.stderr.write(`INFO:     ${line}\n`);
};
// uvicorn's order: the app's lifespan startup is logged, then the socket bound, then its running line
if (mode !== 'mute') {
  said('Application startup complete.');
}
switch (mode) {
  case 'late': {
    const LATE_MS = 500;
    await Bun.sleep(LATE_MS);
    break;
  }
  case 'gated': {
    await fs.readFile(`${base}/bind`);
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
  if (mode !== 'deaf') {
    Bun.serve(options);
  }
};
serve({
  fetch: async (request) => {
    const { pathname } = new URL(request.url);
    if (pathname === '/health' && mode === 'stall') {
      await record('health');
      return Promise.withResolvers<Response>().promise;
    }
    if (pathname === '/health') {
      return new Response('{}', { status: mode === 'sick' ? STATUS.sick : STATUS.ok });
    }
    if (request.headers.get('authorization') !== `Bearer ${key}`) {
      return new Response('unkeyed', { status: STATUS.unauthorized });
    }
    const body: unknown = await request.json();
    const { tokens = '' } = /"max_tokens":(?<tokens>\d+)/u.exec(JSON.stringify(body))?.groups ?? {};
    await record(`chat ${tokens}`);
    if (mode === 'hold') {
      return Promise.withResolvers<Response>().promise;
    }
    answers.chats += 1;
    if (mode === 'die' && answers.chats > 1) {
      process.exit(STATUS.died);
    }
    const status = mode === 'refuse' ? STATUS.refused : STATUS.ok;
    return Response.json({ choices: [{ message: { content: 'ok' } }] }, { status });
  },
  hostname: flag('--host'),
  port: Number(flag('--port')),
});
if (mode !== 'mute') {
  said(`Uvicorn running on http://${flag('--host')}:${flag('--port')} (Press CTRL+C to quit)`);
}
if (mode === 'deaf') {
  // bound to nothing, it lives on as a server would, ending itself within the minute so an orphan goes too
  const MINUTE_MS = 60_000;
  setTimeout(() => {
    process.exit(0);
  }, MINUTE_MS);
}
