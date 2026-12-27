#!/usr/bin/env bun
// session.ts [--erase] — the last call of /end and /forget: close THIS session from a detached child, so the tool call
// returns before the CLI dies. A background job is removed from the sessions list, which stops it. `--erase` keeps
// subether's settle from resuming the session and runs `sandman forget` first, and the child, once the CLI is gone, forgets
// again (an exit regrows the transcript, verified 2026-11-19 on a `claude stop`) and removes what forget leaves. A CLI
// that outlives 60 s, or a step that fails, is a macOS notification: by then no session is left to say it.
// Exit 0: armed, the rest is the child's; 1: no safe identity; 2: the mark or forget failed. Both close nothing.
import { unknown as anything, parse, record } from 'verax';

const POLL_MS = 300;
const SHORT_ID = 8;

const {
  CLAUDE_CODE_SESSION_ID: sid = '',
  CLAUDE_CODE_TMPDIR: tmpdir = '/tmp',
  CLAUDE_JOB_DIR: job,
  CLAUDE_PID: cli,
  CLAUDE_TOOL_LOG_DIR: toolLog,
  END_EXIT_LIMIT_MS: limit = '60000',
  END_FLUSH_MS: flush = '1000',
  END_TERM_GRACE_MS: grace = '2000',
  HOME: home,
  XDG_STATE_HOME: state = `${home}/.local/state`,
} = process.env;
const pid = Number(cli);
const short = sid.slice(0, SHORT_ID);
const isErase = Bun.argv.includes('--erase');
const run = (...command: string[]): number | null =>
  Bun.spawnSync(command, { stderr: 'ignore', stdout: 'ignore' }).exitCode;
const say = async (line: string): Promise<number> => Bun.write(Bun.stdout, `${line}\n`);
const hasSignalled = (name: NodeJS.Signals | 0): boolean => {
  try {
    return process.kill(pid, name);
  } catch {
    return false;
  }
};
const attempt = async <T>(read: () => Promise<T>, fallback: T): Promise<T> => {
  try {
    return await read();
  } catch {
    return fallback;
  }
};
const object = record(anything());
const field = (line: string, key: string): unknown => {
  try {
    // a line that is not an object throws on the read, which is the miss
    return parse(JSON.parse(line), object)[key];
  } catch {
    return undefined;
  }
};
/**
Whether the CLI exits by `deadline`, polling
*/
const hasExited = async (deadline: number): Promise<boolean> => {
  const isGone = !hasSignalled(0);
  if (isGone || Date.now() > deadline) {
    return isGone;
  }
  await Bun.sleep(POLL_MS);
  return hasExited(deadline);
};

/**
The CLI pid is a live `claude` and not the daemon or its pty host, matched on the subcommand word alone: a watcher
armed on the daemon waited for a daemon restart (2026-09-05), and a prompt can hold the word (2026-10-26); the
CLI runs as `…/claude/versions/<version>` and the pty host as `claude --bg-pty-host` ⁅since 2026-11-26 · 2.1.332⁆
*/
const [argv0 = '', sub = ''] = Bun.spawnSync(['ps', '-o', 'args=', '-p', String(pid)])
  .stdout.toString()
  .trim()
  .split(/\s+/u, 2);
if (
  !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/u.test(sid) ||
  !/(?:^|\/)claude(?:\/versions\/[^/]+)?$/u.test(argv0) ||
  ['bg-pty-host', 'daemon'].includes(sub.replace(/^-+/u, ''))
) {
  // a sandbox that denied `ps` still read as erased (2026-10-26)
  await say(
    '✻ cannot identify this session safely: nothing closed. Type /exit (background job: claude stop <id>).',
  );
  process.exit(1);
}
if (!Bun.argv.includes('--child')) {
  if (isErase) {
    // first, since the exit starts subether's settle; the record of a resume keeps off another, and counts in its day
    const settled = Bun.file(`${state}/subether/settled/${sid}`);
    const hasMarked = async (): Promise<boolean> =>
      (await settled.exists()) || (await settled.write('erased')) > 0;
    if (!(await attempt(hasMarked, false)) || run('sandman', 'forget', sid) !== 0) {
      await say(
        `✻ the erasure failed, perhaps partway: nothing closed. Type /exit, then run sandman forget ${sid}.`,
      );
      process.exit(2);
    }
  }
  Bun.spawn([process.execPath, import.meta.path, '--child', ...Bun.argv.slice(2)], {
    detached: true,
    stdio: ['ignore', 'ignore', 'ignore'],
  }).unref();
  await say(isErase ? `▸ erasing ${sid}; the rest goes once it has exited` : `▸ ending ${short}`);
  process.exit(0);
}

// a background job is removed, which stops it ⁅verified 2026-11-23 · claude rm on a running background session stopped
// it, removed it and the transcript was archived at once⁆; an interactive CLI gets Ctrl-C twice, then TERM ⁅verified
// 2026-11-23 · a probe session in a held pty exited on the interrupts and its transcript was archived a second later⁆
if (job !== undefined && job !== '') {
  run('claude', 'rm', short);
} else {
  const INT_GAP_MS = 400;
  hasSignalled('SIGINT');
  await Bun.sleep(INT_GAP_MS);
  hasSignalled('SIGINT');
  await Bun.sleep(Number(grace));
  if (hasSignalled(0)) {
    hasSignalled('SIGTERM');
  }
}
const fs = process.getBuiltinModule('node:fs/promises');
const claude = `${home}/.claude`;
// the override's composition is read from the CLI's strings only ⁅unverified 2026-11-19⁆
const temporary = `${tmpdir}/claude-${process.getuid?.()}`;
const logs = toolLog ?? `${state}/subether/tools`;

/**
`path` without the lines whose `key` is this session, rewritten through a temp file only when one is dropped
*/
const scrub = async (path: string, key: string): Promise<void> => {
  const text = await attempt(async () => Bun.file(path).text(), '');
  const lines = text.split('\n');
  const kept = lines.filter((line) => !line.includes(sid) || field(line, key) !== sid);
  if (kept.length === lines.length) {
    return;
  }
  await Bun.write(`${path}.${sid}`, kept.join('\n'));
  await fs.rename(`${path}.${sid}`, path);
};

/**
Whether this erase now holds the lock on `~/.claude` itself, until its process ends: two that rewrite a shared file at
once would each put back the lines the other dropped
*/
const hasLock = (): boolean => {
  const LOCK_S = '60';
  // a bare descriptor: a FileHandle closes, and so unlocks, once it is collected
  const directory = process.getBuiltinModule('node:fs').openSync(claude, 'r');
  // given a descriptor, lockf leaves the lock on the open file it shares with this process
  return Bun.spawnSync(['lockf', '-s', '-t', LOCK_S, '3'], {
    stdio: ['ignore', 'ignore', 'ignore', directory],
  }).success;
};

/**
Whether everything the exit left of this session is gone
*/
const hasErased = async (): Promise<boolean> => {
  if (!(await hasExited(Date.now() + Number(limit)))) {
    return false;
  }
  await Bun.sleep(Number(flush));
  const isForgotten = run('sandman', 'forget', sid) === 0;
  const [keys = [], days = []] = await Promise.all(
    [temporary, logs].map(async (directory) => attempt(async () => fs.readdir(directory), [])),
  );
  await Promise.all(
    [
      `${claude}/debug/${sid}.txt`,
      `${claude}/dev-mods/${sid}`,
      `${claude}/file-history/${sid}`,
      `${claude}/session-env/${sid}`,
      `${claude}/tasks/${sid}`,
      `${claude}/uploads/${sid}`,
      ...keys.map((key) => `${temporary}/${key}/${sid}`),
    ].map(async (path) => fs.rm(path, { force: true, recursive: true })),
  );
  if (!hasLock()) {
    return false;
  }
  await Promise.all([
    scrub(`${claude}/history.jsonl`, 'sessionId'),
    ...days.map(async (day) => scrub(`${logs}/${day}`, 'session')),
  ]);
  return isForgotten;
};
if (isErase && !(await attempt(hasErased, false))) {
  run(
    'osascript',
    '-e',
    'on run argv',
    '-e',
    'display notification (item 1 of argv) with title "/forget did not finish"',
    '-e',
    'end run',
    `Once the session has exited, run: sandman forget ${sid}`,
  );
}
