#!/usr/bin/env bun
// session.ts [--erase] — the last call of /end and /forget: close THIS session from a detached child, so the tool call
// returns before the CLI dies. `--erase` runs `sandman forget` first, and the child, once the CLI is gone, forgets again
// (an exit regrows the transcript, verified 2026-11-19 on a `claude stop`) and removes what forget leaves, the session's
// own pastes and plans included, and last its lines in agent-tap's ledger. A CLI that outlives the exit limit, or a step
// that fails, is a macOS notification that names what is left: by then no session can say it.
// Exit 0: armed, the rest is the child's; 1: no safe identity; 2: forget failed. Both close nothing.
// session.ts --plans — only prints the plan files that the session created and `--erase` leaves, one per line, in JSON
// when a name needs it; exit 1: a transcript or a folder cannot be read, or the session has no transcript.
import { is, parse, record, unknown } from 'verax';

const POLL_MS = 300;
const SHORT_ID = 8;

const {
  CLAUDE_CODE_SESSION_ID: sid = '',
  CLAUDE_CODE_TMPDIR: tmpdir = '/tmp',
  CLAUDE_JOB_DIR: job = '',
  CLAUDE_PID: cli,
  CLAUDE_TOOL_LOG_DIR: toolLog,
  END_EXIT_LIMIT_MS: limit = '60000',
  END_FLUSH_MS: flush = '1000',
  END_LOCK_LIMIT_S: lockLimit = '60',
  END_TERM_GRACE_MS: grace = '2000',
  HOME: home,
  XDG_STATE_HOME: state = `${home}/.local/state`,
} = process.env;
const pid = Number(cli);
const short = sid.slice(0, SHORT_ID);
const isErase = Bun.argv.includes('--erase');
// through env, a command that is not installed is a failed one, where Bun would throw
const run = (...command: string[]): number | null =>
  Bun.spawnSync(['/usr/bin/env', ...command], { stderr: 'ignore', stdout: 'ignore' }).exitCode;
const say = async (line: string): Promise<number> => Bun.write(Bun.stdout, `${line}\n`);
const hasSignalled = (name: NodeJS.Signals | 0): boolean => {
  try {
    return process.kill(pid, name);
  } catch {
    return false;
  }
};
const attempt = async (reading: Promise<string>, fallback: string): Promise<string> => {
  try {
    return await reading;
  } catch {
    return fallback;
  }
};
const object = record(unknown());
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

const fs = process.getBuiltinModule('node:fs/promises');
const claude = await attempt(fs.realpath(`${home}/.claude`), `${home}/.claude`);
const history = `${claude}/history.jsonl`;
// the override's composition is read from the CLI's strings only ⁅unverified 2026-11-19⁆
const temporary = `${tmpdir}/claude-${process.getuid?.()}`;
const logs = toolLog ?? `${state}/subether/tools`;
// what a person has to do by hand: another's file or line may hold the id too, and a paste goes before the lines naming it
const filesIn = (folder: string): string => `delete what has ${sid} in its name in ${folder}`;
const linesIn = (path: string): string =>
  path === history
    ? `delete the pastes that only its lines in ${path} name, then those lines`
    : `delete its lines in ${path}`;
const FORGET = `run: sandman forget ${sid}`;
const ledger = `${state}/agent-tap/events.jsonl`;
const hasTap = Bun.which('agent-tap') !== null;
const FORGET_TAP = hasTap ? `run: agent-tap forget ${sid}` : linesIn(ledger);
const ALL = [
  FORGET,
  filesIn(claude),
  filesIn(temporary),
  linesIn(logs),
  linesIn(history),
  FORGET_TAP,
].join('; ');

/**
What `pattern` finds under `~/.claude`, through no link below its fixed part; a folder that cannot be read throws
*/
const scan = async (pattern: string, areFiles = false): Promise<string[]> => {
  const glob = new Bun.Glob(pattern);
  return Array.fromAsync(
    glob.scan({ absolute: true, cwd: claude, dot: true, onlyFiles: areFiles }),
  );
};

/**
The plan files that this session or a subagent of it created, but for those whose path holds its id, which an erase takes
*/
const createdPlans = async (): Promise<string[]> => {
  const [own, subagents, plans] = await Promise.all([
    scan(`projects/*/${sid}.*`),
    scan(`projects/*/${sid}/**/*.jsonl`, true),
    scan('plans/**/*', true),
  ]);
  if (own.length === 0) {
    throw new Error(`no transcript of ${sid} in ${claude}/projects`);
  }
  const texts = await Promise.all(
    [...own, ...subagents].map(async (path) => Bun.file(path).text()),
  );
  const created = texts
    .flatMap((text) => text.split('\n'))
    .map((line) => field(line, 'toolUseResult'))
    .filter((result) => is(result, object))
    .filter(({ type }) => type === 'create')
    .map(({ filePath }) => String(filePath));
  // only compared: what is printed was found in the folder
  const real = await Promise.all(created.map(async (path) => attempt(fs.realpath(path), '')));
  return plans
    .filter((path) => real.includes(path) && !path.includes(sid))
    .toSorted((left, right) => left.localeCompare(right));
};

const isNamed = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/u.test(sid);
if (isNamed && Bun.argv.includes('--plans')) {
  const plans = await createdPlans();
  const lines = plans.map((path) => `${/^[\w./-]+$/u.test(path) ? path : JSON.stringify(path)}\n`);
  await Bun.write(Bun.stdout, lines.join(''));
  process.exit(0);
}

/**
The CLI pid is a live `claude` and not the daemon or its pty host, matched on the subcommand word alone: a watcher
armed on the daemon waited for a daemon restart (2026-09-05), and a prompt can hold the word (2026-10-26); the
CLI runs as `…/claude/versions/<version>` and the pty host as `claude --bg-pty-host` ⁅since 2026-11-26 · 2.1.332⁆
*/
const [argv0 = '', sub = ''] = Bun.spawnSync(['ps', '-o', 'args=', '-p', String(pid)])
  .stdout.toString()
  .split(/\s+/u, 2);
const isCli =
  /(?:^|\/)claude(?:\/versions\/[^/]+)?$/u.test(argv0) &&
  !['bg-pty-host', 'daemon'].includes(sub.replace(/^-+/u, ''));
// the child's parent has seen the CLI, so to the child a pid that is none is a CLI already gone
const isChild = Bun.argv.includes('--child');
if (!isNamed || !(isCli || isChild)) {
  // a sandbox that denied `ps` still read as erased (2026-10-26)
  await say(
    `✻ cannot identify this session safely: nothing closed. Type /exit (background job: claude stop <id>)${isErase && isNamed ? `, then ${ALL}` : ''}.`,
  );
  process.exit(1);
}
if (!isChild) {
  if (isErase && run('sandman', 'forget', sid) !== 0) {
    await say(`✻ sandman forget failed, perhaps partway: nothing closed. Type /exit, then ${ALL}.`);
    process.exit(2);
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
if (job !== '') {
  run('claude', 'rm', short);
} else if (isCli) {
  const INT_GAP_MS = 400;
  hasSignalled('SIGINT');
  await Bun.sleep(INT_GAP_MS);
  hasSignalled('SIGINT');
  await Bun.sleep(Number(grace));
  hasSignalled('SIGTERM');
}

// what is left for a person to do, for the notification
const owed: string[] = [];
const attend = async (task: string, act: () => Promise<void>): Promise<void> => {
  try {
    await act();
  } catch {
    owed.push(task);
  }
};
const deletion = (path: string): string => `delete ${path}`;
const remove = async (path: string): Promise<void> =>
  attend(deletion(path), async () => {
    const folder = path.replace(/\/[^/]*$/u, '');
    const real = await attempt(fs.realpath(folder), folder);
    if (real !== folder && path.startsWith(`${claude}/`)) {
      throw new Error(`${folder} is a link`);
    }
    await fs.rm(path, { force: true, recursive: true });
  });

/**
The paths in `folder`, none when there is no such folder; for one that cannot be read, `task` is `owed`
*/
const entries = async (folder: string, task = filesIn(folder)): Promise<string[]> => {
  try {
    const names = await fs.readdir(folder);
    return names.map((name) => `${folder}/${name}`);
  } catch (error) {
    const code = Error.isError(error) && 'code' in error ? error.code : '';
    if (code !== 'ENOENT' && code !== 'ENOTDIR') {
      owed.push(task);
    }
    return [];
  }
};

/**
The pastes that the lines in `own` name and `kept` does not go, or it throws; a hash has one form, so is never a path
⁅verified 2026-12-28 · all 120 in a history⁆, and one of another form is a paste left
*/
const removePastes = async (own: string, kept: string): Promise<void> => {
  const hashes = own.match(/(?<="contentHash":")[\da-f]{16}(?=")/gu) ?? [];
  const pastes = hashes
    .filter((hash) => !kept.includes(hash))
    .map((hash) => `${claude}/paste-cache/${hash}.txt`);
  await Promise.all(pastes.map(async (path) => remove(path)));
  const isOdd = own.split('"contentHash"').length - 1 > hashes.length;
  if (isOdd || pastes.some((path) => owed.includes(deletion(path)))) {
    throw new Error('a paste is left');
  }
};

/**
`path` without this session's lines, rewritten through a temp file only when one is dropped; those of history go once
the pastes that they alone name have
*/
const scrub = async (path: string): Promise<void> => {
  const file = Bun.file(path);
  const text = (await file.exists()) ? await file.text() : '';
  const key = path === history ? 'sessionId' : 'session';
  const { kept = [], own = [] } = Object.groupBy(text.split('\n'), (line) =>
    line.includes(sid) && field(line, key) === sid ? 'own' : 'kept',
  );
  if (own.length === 0) {
    return;
  }
  if (path === history) {
    await removePastes(own.join('\n'), kept.join('\n'));
  }
  await Bun.write(`${path}.${sid}`, kept.join('\n'));
  await fs.rename(`${path}.${sid}`, path);
};

/**
Whether this erase now holds the lock on `~/.claude` itself, until its process ends: two that rewrite a shared file at
once would each put back the lines the other dropped
*/
const hasLock = (): boolean => {
  // a bare descriptor: a FileHandle closes, and so unlocks, once it is collected
  const directory = process.getBuiltinModule('node:fs').openSync(claude, 'r');
  // given a descriptor, lockf leaves the lock on the open file it shares with this process
  return Bun.spawnSync(['lockf', '-t', lockLimit, '3'], {
    stdio: ['ignore', 'ignore', 'ignore', directory],
  }).success;
};

/**
The files that carry the session's id go
*/
const removeFiles = async (): Promise<void> => {
  const [keys, projects] = await Promise.all([entries(temporary), entries(`${claude}/projects`)]);
  const transcripts = await Promise.all(projects.map(async (project) => entries(project)));
  // Claude Code sets a transcript aside under these names
  const aside = new RegExp(`/${sid}\\.(?:jsonl\\.superseded|orphaned)-`, 'u');
  await Promise.all(
    [
      `${claude}/debug/${sid}.txt`,
      `${claude}/dev-mods/${sid}`,
      `${claude}/file-history/${sid}`,
      `${claude}/session-env/${sid}`,
      `${claude}/tasks/${sid}`,
      `${claude}/uploads/${sid}`,
      ...keys.map((key) => `${key}/${sid}`),
      ...transcripts.flat().filter((path) => aside.test(path)),
    ].map(async (path) => remove(path)),
  );
  // a plan is `<words>-of-<id>.md`, a subagent's `…-agent-<agent>.md` ⁅since 2.1.335⁆; telemetry that could not be sent,
  // `1p_failed_events.<id>.<uuid>.json`, holds the session's id and use, no words of it ⁅verified 2027-01-01 · 150 files⁆
  await Array.fromAsync(['plans/**', 'telemetry'], async (folder) =>
    attend(filesIn(`${claude}/${folder.replace('/**', '')}`), async () => {
      const named = await scan(`${folder}/*${sid}*`);
      await Array.fromAsync(named, async (path) => remove(path));
    }),
  );
};

/**
The lines that carry the session's id go from the files it shares
*/
const removeLines = async (): Promise<void> => {
  if (!hasLock()) {
    owed.push(linesIn(history), linesIn(logs));
    return;
  }
  const days = await entries(logs, linesIn(logs));
  await Promise.all(
    [history, ...days].map(async (path) =>
      attend(linesIn(path), async () => {
        const target = await attempt(fs.readlink(path), '');
        if (target !== '') {
          // the rename would put a file in the link's place
          throw new Error(`${path} is a link`);
        }
        await scrub(path);
      }),
    ),
  );
};

/**
The session's lines go from agent-tap's ledger; not installed, agent-tap leaves nothing to do only where it has no ledger
*/
const forgetTap = async (): Promise<void> => {
  const isLeft = hasTap
    ? !Bun.spawnSync(['agent-tap', 'forget', sid], {
        stdio: ['ignore', 'ignore', 'ignore'],
        timeout: Number(limit),
      }).success
    : await Bun.file(ledger).exists();
  if (isLeft) {
    owed.push(FORGET_TAP);
  }
};

if (!(await hasExited(Date.now() + Number(limit)))) {
  owed.push(isErase ? ALL : `type /exit in it (background job: claude rm ${short})`);
} else if (isErase) {
  await attend(ALL, async () => {
    await Bun.sleep(Number(flush));
    if (run('sandman', 'forget', sid) !== 0) {
      owed.push(FORGET);
    }
    await removeFiles();
    await removeLines();
    // last: a hook may still be emitting as the CLI exits
    await forgetTap();
  });
}
if (owed.length > 0) {
  run(
    'osascript',
    '-e',
    'on run argv',
    '-e',
    'display notification (item 2 of argv) with title (item 1 of argv)',
    '-e',
    'end run',
    `/${isErase ? 'forget' : 'end'} did not finish`,
    `${isErase ? 'Once the session has exited, ' : 'The session is still open: '}${owed.join('; ')}`,
  );
}
