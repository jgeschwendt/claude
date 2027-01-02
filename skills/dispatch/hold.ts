// hold: `argv` in a pty of `size` with its drawn screen kept in memory, served on the private Unix socket `sock` until the
// program quits, a signal comes or a `/close` is asked: every way out removes the socket and stops the program.
import { Terminal } from '@xterm/headless';

const PRIVATE_SOCKET = 0o177;
const fs = process.getBuiltinModule('node:fs');

type Size = { cols: number; rows: number };

const hold = async (argv: string[], size: Size, sock: string): Promise<void> => {
  const term = new Terminal({ ...size, allowProposedApi: true, scrollback: 0 });
  const child = Bun.spawn(argv, {
    terminal: {
      ...size,
      data: (_terminal, bytes) => {
        term.write(bytes);
      },
    },
  });
  const kill = (): void => {
    fs.rmSync(sock, { force: true });
    child.kill();
  };
  fs.rmSync(sock, { force: true });
  process.umask(PRIVATE_SOCKET);
  Bun.serve({
    fetch: async (request) => {
      if (request.url.endsWith('/send')) {
        child.terminal?.write(await request.text());
      }
      if (request.url.endsWith('/close')) {
        kill();
      }
      const screen = term.buffer.active;
      const lines = Array.from({ length: term.rows }, (_value, row) =>
        screen.getLine(row)?.translateToString(true),
      );
      return new Response(lines.join('\n'));
    },
    unix: sock,
  });
  for (const signal of ['SIGHUP', 'SIGINT', 'SIGTERM']) {
    process.on(signal, kill);
  }
  await child.exited;
  kill();
};

export { type Size, hold };
