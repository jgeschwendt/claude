#!/usr/bin/env bun
// fake-omlx.ts serve <omlx serve's flags>: the `omlx` stand-in the stub `uv` installs for walk.test.ts, loading no
// model. It appends {argv, home, isKeyed} to <base path>/calls, `term` when a SIGTERM drains it, and `chat <n>` per
// chat request (`max_tokens` n); `<base path>/mode` picks its behaviour: `crash` exits 5 before it starts, `mute`
// never says it started, `sick` answers health 503, `refuse` answers the warm 507, `die` exits 9 at the first chat
// after the warm. Otherwise it logs uvicorn's startup line, answers health 200, and a chat 200 when its bearer is
// OMLX_API_KEY's (401 when not).
const argv = Bun.argv.slice(2);
const flag = (name: string): string => argv[argv.indexOf(name) + 1] ?? '';
const base = flag('--base-path');
const { HOME: home = '', OMLX_API_KEY: key = '' } = Bun.env;
const fs = process.getBuiltinModule('node:fs/promises');
const record = async (line: unknown): Promise<void> => {
  await fs.appendFile(`${base}/calls`, `${JSON.stringify(line)}\n`);
};
const modeFile = Bun.file(`${base}/mode`);
const written = (await modeFile.exists()) ? await modeFile.text() : '';
const mode = written.trim();
await record({ argv, home, isKeyed: key !== '' });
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
Bun.serve({
  fetch: async (request) => {
    const { pathname } = new URL(request.url);
    if (pathname === '/health') {
      return new Response('{}', { status: mode === 'sick' ? STATUS.sick : STATUS.ok });
    }
    if (request.headers.get('authorization') !== `Bearer ${key}`) {
      return new Response('unkeyed', { status: STATUS.unauthorized });
    }
    const body: unknown = await request.json();
    const { tokens = '' } = /"max_tokens":(?<tokens>\d+)/u.exec(JSON.stringify(body))?.groups ?? {};
    await record(`chat ${tokens}`);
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
  process.stderr.write('INFO:     Application startup complete.\n');
}
