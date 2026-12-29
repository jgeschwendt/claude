#!/usr/bin/env bun
// pty.ts <verb> …: hold a TUI (default `claude agents`) in a pty behind a Unix socket, so an agent with only a shell
// can read its screen and type into it. Exit 1 with one line on stderr when a verb cannot do or verify its work.
import { hold } from './hold';
import { CTRL_R, CTRL_U, CTRL_X, DOWN, ESC, UP } from './keys';

const POLL_MS = 50;
const PRIVATE_DIR = 0o700;
const SETTLE_MS = 1000;
const START_MS = 5000;
const fs = process.getBuiltinModule('node:fs');
const { CLAUDE_JOB_DIR: job } = Bun.env;
const { positionals, values } = process.getBuiltinModule('node:util').parseArgs({
  allowPositionals: true,
  options: {
    cols: { default: '200', type: 'string' },
    rows: { default: '50', type: 'string' },
    sock: {
      default:
        job !== undefined && job !== ''
          ? `${job}/tmp/dispatch.sock`
          : `${process.getBuiltinModule('node:os').tmpdir()}/dispatch/pty.sock`,
      type: 'string',
    },
  },
});
const [verb = '', ...words] = positionals;
const { cols, rows, sock } = values;

type Check = (lines: string[]) => boolean;

const call = async (path: string, body = ''): Promise<string> => {
  const response = await fetch(`http://pty/${path}`, { body, method: 'POST', unix: sock });
  return response.text();
};
const fail = (reason: string): never => {
  process.stderr.write(`${reason}\n`);
  process.exit(1);
};
const alive = async (): Promise<string | undefined> => {
  try {
    return await call('screen');
  } catch {
    return undefined;
  }
};

/**
The first defined value `read` gives, polling for up to `ms`
*/
const poll = async <T>(read: () => Promise<T | undefined>, ms: number): Promise<T | undefined> => {
  const value = await read();
  if (value !== undefined || ms <= 0) {
    return value;
  }
  await Bun.sleep(POLL_MS);
  return poll(read, ms - POLL_MS);
};

/**
`keys` sent, then the screen once `isMet` holds of it: keys sent before the last are drawn can arrive as one, no key the
program knows
*/
const step = async (keys: string, isMet: Check): Promise<string[] | undefined> => {
  await call('send', keys);
  return poll(async () => {
    const screen = await call('screen');
    const lines = screen.split('\n');
    return isMet(lines) ? lines : undefined;
  }, SETTLE_MS);
};

/**
The selected row: the first starting with `❯`, since the new-session input line below the list starts with one too
*/
const cursor = (lines: string[]): string => lines.find((line) => line.startsWith('❯')) ?? '';

/**
A row's session name: the text after the cursor column and the status glyph, up to the first column gap
*/
const name = (row: string): string => row.replace(/^.\s*\S+\s+/u, '').replace(/\s{2}.*/u, '');
const isEditing: Check = (lines) => lines.some((line) => line.includes('enter to save'));
const cancel = async (reason: string): Promise<never> => {
  await step(ESC, (lines) => !isEditing(lines));
  return fail(reason);
};

/**
The screen once the cursor row is on `prefix`, pressing `key` while each press brings a row not `seen` before
*/
const seek = async (
  prefix: string,
  key: string,
  seen = new Set<string>(),
): Promise<string[] | undefined> => {
  const lines = await step('', (now) => !seen.has(cursor(now)));
  if (!lines || name(cursor(lines)).startsWith(prefix)) {
    return lines;
  }
  seen.add(cursor(lines));
  await call('send', key);
  return seek(prefix, key, seen);
};
const select = async (prefix: string): Promise<string[]> =>
  (await seek(prefix, UP)) ??
  (await seek(prefix, DOWN)) ??
  fail(`no row's name starts with ${prefix}`);

const verbs: Record<string, (...argv: string[]) => Promise<string>> = {
  close: async () => {
    await call('close');
    return '';
  },
  hold: async (...argv) => {
    await hold(argv, { cols: Number(cols), rows: Number(rows) }, sock);
    // its server would keep the process up
    return process.exit(0);
  },
  open: async (...argv) => {
    if ((await alive()) !== undefined) {
      return fail(`a holder already answers on ${sock}`);
    }
    fs.mkdirSync(process.getBuiltinModule('node:path').dirname(sock), {
      mode: PRIVATE_DIR,
      recursive: true,
    });
    Bun.spawn(
      [
        process.execPath,
        import.meta.path,
        'hold',
        `--cols=${cols}`,
        `--rows=${rows}`,
        `--sock=${sock}`,
        '--',
        ...(argv.length > 0 ? argv : ['claude', 'agents']),
      ],
      { detached: true, stdio: ['ignore', 'ignore', 'ignore'] },
    ).unref();
    return (await poll(alive, START_MS)) === undefined
      ? fail(`no holder answered on ${sock}`)
      : `${sock}\n`;
  },
  remove: async (prefix) => {
    const before = await select(prefix);
    const target = name(cursor(before));
    const count = (lines: string[]): number => lines.filter((line) => name(line) === target).length;
    // a confirm that never shows still ends below, as the row still listed
    await step(CTRL_X, (lines) => cursor(lines).includes('ctrl+x again to remove'));
    return (await step(CTRL_X, (lines) => count(lines) < count(before)))
      ? `removed ${target}\n`
      : fail(`${target} is still listed: the confirm lapsed or was refused`);
  },
  rename: async (prefix, next) => {
    const was = name(cursor(await select(prefix)));
    const editing =
      (await step(CTRL_R, isEditing)) ?? fail(`ctrl+r opened no edit field on ${was}`);
    // a field that never clears still ends below, as one that does not read `next`
    await step(CTRL_U, (lines) => name(cursor(lines)) !== name(cursor(editing)));
    if (!(await step(next, (lines) => name(cursor(lines)) === next))) {
      await cancel(`the field does not read ${next}`);
    }
    if (!(await step('\r', (lines) => !isEditing(lines)))) {
      await cancel(`${next} was not saved`);
    }
    return `renamed ${was} → ${next}\n`;
  },
  screen: async () => `${await call('screen')}\n`,
  select: async (prefix) => `${name(cursor(await select(prefix)))}\n`,
  send: async (text) => {
    await call(
      'send',
      text.replaceAll(
        /\\(?:x(?<hex>[\da-f]{2})|(?<char>.))/giu,
        (_match, hex: string | undefined, char: string) =>
          hex === undefined
            ? ('\n\r\t'['nrt'.indexOf(char)] ?? char)
            : String.fromCodePoint(Number.parseInt(hex, 16)),
      ),
    );
    return '';
  },
};
const usage = (): never =>
  fail('usage: pty.ts open|screen|send|select|remove|rename|close [--sock <path>] …');
const run = verbs[verb] ?? usage;
const output = words.length < run.length ? usage() : run(...words);
try {
  process.stdout.write(await output);
} catch {
  fail(`no holder answers on ${sock}`);
}
