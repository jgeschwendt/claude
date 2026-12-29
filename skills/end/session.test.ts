// End-to-end checks on session.ts against a scratch HOME: stub `ps`, `agent-tap`, `claude` and `sandman` on a scratch
// PATH, and a `sleep` standing in for each session's CLI. macOS only, where the script runs.
import { expect, test } from 'bun:test';

const fs = process.getBuiltinModule('node:fs');

const POLL_MS = 100;
const QUIET_MS = 800;
const TIMEOUT_MS = 20_000;
const SCRIPT = `${import.meta.dir}/session.ts`;
const [BG = '', FG = '', KEEP = ''] = ['aaaaaaaa', 'bbbbbbbb', 'cccccccc'].map(
  (head) => `${head}-1111-2222-3333-444444444444`,
);
const macos = test.skipIf(process.platform !== 'darwin');
// a stand-in writes nothing after it has gone, and its end is the test's own, so these two waits have nothing to wait for
const brief = { END_FLUSH_MS: '0', END_TERM_GRACE_MS: '0' };

type Run = {
  argv?: string[];
  cli: Bun.Subprocess;
  extra?: Record<string, string>;
  home: string;
  sid: string;
};

/**
A scratch HOME whose stub `ps` prints `$ARGS` for `$CLI` alone, to no more than `$SEEN` callers, and appends its caller's
pid to `pids-$CLI`, and whose other stubs append their argv to `calls` and exit `$RC`, or 1 once `$HOME/broken` exists
*/
const rig = async (): Promise<string> => {
  const root = await Bun.$`realpath $(mktemp -d)`.text();
  const home = root.trim();
  const log = 'echo "$(basename "$0") $*" >>"$HOME/calls"; [ ! -e "$HOME/broken" ] && exit "$RC"';
  const ps =
    'echo "$PPID" >>"$HOME/pids-$CLI"; [ "$4" = "$CLI" ] && [ "$(wc -l <"$HOME/pids-$CLI")" -le "$SEEN" ] && echo "$ARGS"';
  await Promise.all(
    Object.entries({ 'agent-tap': log, 'claude': log, 'osascript': log, ps, 'sandman': log }).map(
      async ([stub, body]) => Bun.write(`${home}/bin/${stub}`, `#!/bin/sh\n${body}\n`),
    ),
  );
  await Bun.$`chmod -R 755 ${home}/bin`;
  return home;
};

/**
session.ts run as `sid` on the CLI stand-in `cli`: its exit code and stdout
*/
const end = ({ argv = [], cli, extra = {}, home, sid }: Run): [number | null, string] => {
  const environment = {
    ARGS: 'claude',
    CLAUDE_CODE_SESSION_ID: sid,
    CLAUDE_CODE_TMPDIR: `${home}/tmp`,
    CLAUDE_PID: String(cli.pid),
    CLI: String(cli.pid),
    HOME: home,
    PATH: `${home}/bin:/usr/bin:/bin`,
    RC: '0',
    SEEN: '99',
    ...extra,
  };
  const run = Bun.spawnSync([process.execPath, SCRIPT, ...argv], { env: environment });
  return [run.exitCode, run.stdout.toString()];
};

const read = async (path: string): Promise<string> => {
  const file = Bun.file(path);
  return (await file.exists()) ? file.text() : '';
};

const sorted = (items: string[]): string[] =>
  items.toSorted((left, right) => left.localeCompare(right));

const calls = async (home: string): Promise<string[]> => {
  const text = await read(`${home}/calls`);
  return sorted(text.trim().split('\n').filter(Boolean));
};

/**
Resolves once `isDone` holds, polling
*/
const until = async (isDone: () => Promise<boolean>): Promise<void> => {
  if (await isDone()) {
    return;
  }
  await Bun.sleep(POLL_MS);
  await until(isDone);
};

const isRunning = (pid: string): boolean => {
  try {
    return process.kill(Number(pid), 0);
  } catch {
    return false;
  }
};

/**
Resolves once the one run of session.ts on `cli` is over: it and the child it left, the two callers of `ps`, are gone
*/
const finished = async (home: string, cli: Bun.Subprocess): Promise<void> =>
  until(async () => {
    const text = await read(`${home}/pids-${cli.pid}`);
    const callers = text.trim().split('\n', 2);
    return callers.length === 2 && callers.every((pid) => !isRunning(pid));
  });

/**
A stand-in's state: running, or how it ended
*/
const state = (cli: Bun.Subprocess): number | string => cli.signalCode ?? cli.exitCode ?? 'running';

const TEMPORARY = `claude-${process.getuid?.()}`;
const LOGS = '.local/state/subether/tools';
const DAY = `${LOGS}/2026-11-18.jsonl`;
const HISTORY = '.claude/history.jsonl';
const pastesAndLines = (home: string): string =>
  `delete the pastes that only its lines in ${home}/${HISTORY} name, then those lines`;
/**
The whole of an erasure, as it is left to a person
*/
const everything = (home: string, sid: string): string =>
  `run: sandman forget ${sid}; delete what has ${sid} in its name in ${home}/.claude; delete what has ${sid} in its name in ${home}/tmp/${TEMPORARY}; delete its lines in ${home}/${LOGS}; ${pastesAndLines(home)}; run: agent-tap forget ${sid}`;
const files = (sid: string): string[] => [
  `.claude/debug/${sid}.txt`,
  `.claude/dev-mods/${sid}/x`,
  `.claude/file-history/${sid}/x`,
  `.claude/session-env/${sid}/x`,
  `.claude/tasks/${sid}/x`,
  `.claude/uploads/${sid}/x`,
  `tmp/${TEMPORARY}/-p/${sid}/tasks/x`,
];

const ALARM =
  'osascript -e on run argv -e display notification (item 1 of argv) with title "/forget did not finish" -e end run Once the session has exited, ';
/**
What the notification says is left to do
*/
const owed = async (home: string): Promise<string[]> => {
  const made = await calls(home);
  const said = made.filter((call) => call.startsWith(ALARM));
  return sorted(said.flatMap((call) => call.slice(ALARM.length).split('; ')));
};
const line = (key: string, sid: string, note = ''): string => JSON.stringify({ [key]: sid, note });
const OWN = 'a0a0a0a0a0a0a0a0';
const OWN_TOO = 'd3d3d3d3d3d3d3d3';
const OTHERS = 'b1b1b1b1b1b1b1b1';
const SHARED = 'c2c2c2c2c2c2c2c2';
/**
A history line of `sid`'s with a large paste, as Claude Code writes it
*/
const pasted = (sid: string, contentHash: string): string =>
  JSON.stringify({ pastedContents: { 1: { contentHash, id: 1, type: 'text' } }, sessionId: sid });
const write = async (home: string, texts: Record<string, string>): Promise<void> => {
  await Promise.all(
    Object.entries(texts).map(async ([path, text]) => Bun.write(`${home}/${path}`, text)),
  );
};
const list = async (home: string): Promise<string[]> => {
  const found = await Bun.$`cd ${home} && find .claude .local tmp ! -type d`
    .nothrow()
    .quiet()
    .text();
  return sorted(found.trim().split('\n').filter(Boolean));
};
/**
Holds the lock an erase waits for, until it is called
*/
const hold = (home: string): (() => void) => {
  const lock = fs.openSync(`${home}/.claude`, 'r');
  Bun.spawnSync(['lockf', '-t', '0', '3'], { stdio: ['ignore', 'ignore', 'inherit', lock] });
  return () => {
    fs.closeSync(lock);
  };
};
/**
FG erased whole, but for what `meanwhile` does between the call and the exit
*/
const erased = async (
  home: string,
  {
    extra = {},
    meanwhile,
  }: { extra?: Record<string, string>; meanwhile?: () => Promise<void> } = {},
): Promise<string> => {
  // deaf to the child's signals: it goes once the test has looked
  const cli = Bun.spawn(['sh', '-c', 'trap "" INT TERM; exec sleep 60']);
  const [, said] = end({
    argv: ['--erase'],
    cli,
    extra: { ...brief, ...extra },
    home,
    sid: FG,
  });
  await meanwhile?.();
  cli.kill('SIGKILL');
  await finished(home, cli);
  return said;
};

// Refusals exit 1 and close nothing: the daemon and its pty host by subcommand word, a dead pid, a sid that is no UUID.
macos('refuses without a safe identity', async () => {
  const home = await rig();
  const cli = Bun.spawn(['sleep', '60']);
  const runs = [
    end({ cli, extra: { ARGS: '/opt/claude daemon run' }, home, sid: BG }),
    end({ cli, extra: { ARGS: 'claude bg-pty-host 7' }, home, sid: BG }),
    end({ cli, extra: { ARGS: '/x/MacOS/claude --bg-pty-host /tmp/p.sock' }, home, sid: BG }),
    end({ cli, extra: { CLAUDE_PID: '99999999' }, home, sid: BG }),
    end({ cli, home, sid: '../x' }),
  ];
  await Bun.sleep(QUIET_MS);
  expect([runs.map(([code]) => code), state(cli), await calls(home)]).toEqual([
    [1, 1, 1, 1, 1],
    'running',
    [],
  ]);
  cli.kill();
});

// /end interrupts its own CLI and nothing else, run from its versioned path though its prompt holds the word daemon.
macos('ends an interactive session by its pid alone', async () => {
  const home = await rig();
  const [cli, bystander] = [Bun.spawn(['sleep', '60']), Bun.spawn(['sleep', '60'])];
  const ARGS = '/u/.local/share/claude/versions/2.1.332 why does the daemon crash';
  const run = end({ cli, extra: { ARGS }, home, sid: FG });
  await cli.exited;
  expect([run, state(cli), state(bystander), await calls(home)]).toEqual([
    [0, '▸ ending bbbbbbbb\n'],
    'SIGINT',
    'running',
    [],
  ]);
  bystander.kill();
});

// /end on a background job removes it and does nothing more; an erase whose CLI outlives the limit forgets only
// before the close, so its child gives up, saying so, and a later exit is not forgotten.
macos(
  'removes a background job, and an erase gives up on a CLI that never exits',
  async () => {
    const home = await rig();
    const cli = Bun.spawn(['sleep', '60']);
    const job = { CLAUDE_JOB_DIR: `${home}/.claude/jobs/x`, END_EXIT_LIMIT_MS: String(POLL_MS) };
    const runs = [
      end({ cli, extra: job, home, sid: BG }),
      end({ argv: ['--erase'], cli, extra: job, home, sid: KEEP }),
    ];
    // killed before the child has given up, the CLI is one that exited in time
    await until(async () => {
      const made = await calls(home);
      return made.some((call) => call.startsWith(ALARM)) && made.includes('claude rm aaaaaaaa');
    });
    const running = state(cli);
    cli.kill();
    await Bun.sleep(2 * QUIET_MS);
    expect([runs, running, await calls(home)]).toEqual([
      [
        [0, '▸ ending aaaaaaaa\n'],
        [0, `▸ erasing ${KEEP}; the rest goes once it has exited\n`],
      ],
      'running',
      [
        'claude rm aaaaaaaa',
        'claude rm cccccccc',
        `${ALARM}${everything(home, KEEP)}`,
        `sandman forget ${KEEP}`,
      ],
    ]);
  },
  TIMEOUT_MS,
);

// A forget that fails, after the session that could report it has gone, is a notification.
macos(
  'an erase that fails after the exit says so',
  async () => {
    const home = await rig();
    // the rest of the erase has what it needs, so the two forgets alone fail
    await write(home, { [HISTORY]: pasted(FG, OWN) });
    await erased(home, { meanwhile: async () => write(home, { broken: '' }) });
    const forget = `sandman forget ${FG}`;
    const tap = `agent-tap forget ${FG}`;
    expect([await calls(home), await list(home), await read(`${home}/${HISTORY}`)]).toEqual([
      [tap, `${ALARM}run: ${forget}; run: ${tap}`, forget, forget],
      [HISTORY],
      '',
    ]);
  },
  TIMEOUT_MS,
);

// agent-tap's lines go last, once the rest has; one that fails or hangs is owed and stops nothing, and one not installed owes only a ledger that is there.
macos(
  'forgets in agent-tap last, and names what that leaves',
  async () => {
    const ledger = '.local/state/agent-tap/events.jsonl';
    const done = `[ ! -s "$HOME/${HISTORY}" ] && [ ! -e "$HOME/.claude/tasks/$2" ]`;
    const cases: { body?: string; kept?: string; limit?: string }[] = [
      { body: done },
      { body: 'exit 1' },
      { body: 'exec sleep 60', limit: '3000' },
      {},
      { kept: ledger },
    ];
    const left = await Promise.all(
      cases.map(async ({ body, kept, limit = '60000' }) => {
        const home = await rig();
        const stub = `${home}/bin/agent-tap`;
        await (body === undefined
          ? Bun.file(stub).delete()
          : Bun.write(stub, `#!/bin/sh\n${body}\n`));
        await write(home, {
          [HISTORY]: pasted(FG, OWN),
          [`.claude/tasks/${FG}/x`]: '',
          ...(kept !== undefined && { [kept]: '' }),
        });
        await erased(home, { extra: { END_EXIT_LIMIT_MS: limit } });
        const tasks = await owed(home);
        const named = tasks.map((task) => task.replace(home, '~'));
        return [named, await list(home), await read(`${home}/${HISTORY}`)];
      }),
    );
    const tap = [`run: agent-tap forget ${FG}`];
    expect(left).toEqual([
      [[], [HISTORY], ''],
      [tap, [HISTORY], ''],
      [tap, [HISTORY], ''],
      [[], [HISTORY], ''],
      [[`delete its lines in ~/${ledger}`], [HISTORY, ledger], ''],
    ]);
  },
  TIMEOUT_MS,
);

// A failed forget closes nothing, and says all that is left to do.
macos('a failed erase closes nothing', async () => {
  const home = await rig();
  const cli = Bun.spawn(['sleep', '60']);
  const run = end({ argv: ['--erase'], cli, extra: { RC: '1' }, home, sid: FG });
  await Bun.sleep(QUIET_MS);
  const said = `✻ sandman forget failed, perhaps partway: nothing closed. Type /exit, then ${everything(home, FG)}.\n`;
  expect([run, state(cli), await calls(home)]).toEqual([
    [2, said],
    'running',
    [`sandman forget ${FG}`],
  ]);
  cli.kill();
});

// A CLI that is gone before the child looks is erased all the same, and whatever has its pid by then is not signalled.
macos(
  'erases a session whose CLI has already gone',
  async () => {
    const home = await rig();
    const cli = Bun.spawn(['sleep', '60']);
    await write(home, { [`.claude/tasks/${FG}/x`]: '' });
    end({ argv: ['--erase'], cli, extra: { ...brief, SEEN: '1' }, home, sid: FG });
    await Bun.sleep(QUIET_MS);
    const running = state(cli);
    cli.kill();
    await finished(home, cli);
    expect([running, await list(home), await owed(home)]).toEqual(['running', [], []]);
  },
  TIMEOUT_MS,
);

/**
A transcript row of a file written with Write
*/
const wrote = (filePath: string, type = 'create'): string =>
  JSON.stringify({ toolUseResult: { filePath, type } });

// What the owner is asked about: the files in the plans folder that the session or its subagent created, and an erase leaves; `~/.claude` is a link here, and the CLI is gone.
macos('lists the plans it created under other names', async () => {
  const home = await rig();
  const plans = `${home}/.claude/plans`;
  const project = `dot/projects/-tmp-${FG}`;
  const cli = Bun.spawn(['sleep', '0']);
  await cli.exited;
  const listed = (sid: string): [number | null, string] =>
    end({ argv: ['--plans'], cli, home, sid });
  const none = `${project}/${BG}.jsonl`;
  const names = ['a.md', 'b.md', 'c.md', 'my plan.md', 'notes/d.md', 'updated.md', 'others.md'];
  const swept = [`of-${FG}.md`, `notes/of-${FG}.md`, `${FG}-drafts/x.md`];
  await write(home, {
    ...Object.fromEntries([...names, ...swept].map((name) => [`dot/plans/${name}`, ''])),
    'far.md': '',
    [none]: wrote(`${plans}/updated.md`, 'update'),
    [`${project}/${FG}.jsonl`]: [
      ...['a.md', 'my plan.md', 'gone.md', 'link.md', '../../far.md', ...swept].map((name) =>
        wrote(`${plans}/${name}`),
      ),
      wrote(`${plans}/updated.md`, 'update'),
      `{"toolUseResult":{"type":"create","filePath":"${plans}/others.md"`,
    ].join('\n'),
    [`${project}/${FG}.jsonl.superseded-1`]: wrote(`${plans}/b.md`),
    [`${project}/${FG}.orphaned-1-x.jsonl`]: wrote(`${plans}/c.md`),
    [`${project}/${FG}/subagents/agent-a1.jsonl`]: wrote(`${plans}/notes/d.md`),
    [`${project}/${KEEP}.jsonl`]: wrote(`${plans}/others.md`),
  });
  fs.symlinkSync(`${home}/dot`, `${home}/.claude`);
  fs.symlinkSync(`${home}/far.md`, `${plans}/link.md`);
  const found = ['a.md', 'b.md', 'c.md', 'my plan.md', 'notes/d.md'].map((name) => {
    const path = `${home}/dot/plans/${name}`;
    return `${name.includes(' ') ? JSON.stringify(path) : path}\n`;
  });
  expect([listed(FG), listed(BG)]).toEqual([
    [0, found.join('')],
    [0, ''],
  ]);
  // what cannot be read is not "none": no transcript, one that is shut, and a folder of plans that is
  const shut = [`${home}/${none}`, `${plans}/notes`];
  const failed = shut.map((path) => {
    const { mode } = fs.statSync(path);
    fs.chmodSync(path, 0);
    const [code, said] = listed(BG);
    fs.chmodSync(path, mode);
    return [code, said];
  });
  expect([listed('dddddddd-1111-2222-3333-444444444444'), ...failed]).toEqual([
    [1, ''],
    [1, ''],
    [1, ''],
  ]);
});

// After the exit, and not before: the pastes that its history lines alone name, and what the plans folder and the projects hold under its id; a link goes without what it leads to.
macos(
  'erases its own pastes, plans and transcripts set aside, and no other',
  async () => {
    const home = await rig();
    const own = [
      `.claude/paste-cache/${OWN}.txt`,
      `.claude/paste-cache/${OWN_TOO}.txt`,
      `.claude/plans/${FG}-drafts/${FG}.md`,
      `.claude/plans/notes/red-fox-of-${FG}.md`,
      `.claude/plans/red-fox-of-${FG}-agent-a1.md`,
      `.claude/plans/red-fox-of-${FG}.md`,
      `.claude/projects/-p/${FG}.jsonl.superseded-1`,
      `.claude/projects/-p/${FG}.orphaned-1-x.jsonl`,
    ];
    const kept = [
      '.claude/plans/threads.md',
      '.claude/projects/no-folder',
      `.claude/paste-cache/${OTHERS}.txt`,
      `.claude/paste-cache/${SHARED}.txt`,
      `.claude/plans/red-fox-of-${KEEP}.md`,
      `.claude/projects/-p/${KEEP}.jsonl`,
      `.claude/projects/-p/${KEEP}.orphaned-1-x.jsonl`,
      `.claude/projects/-tmp-${FG}/${KEEP}.jsonl`,
      'tmp/far.md',
    ];
    const others = [pasted(KEEP, SHARED), pasted(KEEP, OTHERS)];
    const mine = [OWN, OWN_TOO, SHARED].map((hash) => pasted(FG, hash));
    await write(home, {
      ...Object.fromEntries([...own, ...kept].map((path) => [path, ''])),
      '.claude/history.jsonl': [...mine, ...others].join('\n'),
    });
    const link = `.claude/plans/link-of-${FG}.md`;
    fs.symlinkSync(`${home}/tmp/far.md`, `${home}/${link}`);
    const before: string[] = [];
    const meanwhile = async (): Promise<void> => {
      before.push(...(await list(home)));
    };
    const said = await erased(home, { meanwhile });
    const history = '.claude/history.jsonl';
    expect([said, before, await list(home), await read(`${home}/${history}`)]).toEqual([
      `▸ erasing ${FG}; the rest goes once it has exited\n`,
      sorted([...own, ...kept, history, link]),
      sorted([...kept, history]),
      others.join('\n'),
    ]);
    expect(await owed(home)).toEqual([]);
  },
  TIMEOUT_MS,
);

// What will not go is named, and stops nothing else; a paste among it keeps the history lines, the one record of its name.
macos(
  'names what it cannot delete, and does the rest',
  async () => {
    const home = await rig();
    const root = `${home}/.claude`;
    const history = pasted(FG, OWN);
    const stuck = [
      `.claude/paste-cache/${OWN}.txt`,
      `.claude/plans/red-fox-of-${FG}.md`,
      `.claude/tasks/${FG}/x`,
    ];
    await write(home, {
      ...Object.fromEntries([...files(FG), ...stuck].map((path) => [path, ''])),
      '.claude/projects/-shut/x': '',
      [DAY]: line('session', FG),
      [HISTORY]: history,
      [`.claude/projects/-a/${FG}.orphaned-1-x.jsonl`]: '',
      [`.claude/projects/-z/${FG}.orphaned-1-x.jsonl`]: '',
    });
    const locked = ['paste-cache', 'plans', `tasks/${FG}`].map((folder) => `${root}/${folder}`);
    await Bun.$`chmod 555 ${locked} && chmod 000 ${root}/projects/-shut`;
    await erased(home);
    await Bun.$`chmod 755 ${locked} ${root}/projects/-shut`;
    expect([await owed(home), await list(home)]).toEqual([
      sorted([
        `delete ${root}/paste-cache/${OWN}.txt`,
        `delete ${root}/plans/red-fox-of-${FG}.md`,
        `delete ${root}/tasks/${FG}`,
        pastesAndLines(home),
        `delete what has ${FG} in its name in ${root}/projects/-shut`,
      ]),
      sorted([...stuck, '.claude/projects/-shut/x', DAY, HISTORY]),
    ]);
    expect([await read(`${home}/${HISTORY}`), await read(`${home}/${DAY}`)]).toEqual([history, '']);
  },
  TIMEOUT_MS,
);

// What is there and cannot be read is owed, never taken for empty.
macos(
  'names what it cannot read',
  async () => {
    const home = await rig();
    const texts = {
      [DAY]: line('session', FG),
      [HISTORY]: pasted(FG, OWN),
      [`.claude/plans/notes/red-fox-of-${FG}.md`]: '',
      [`tmp/${TEMPORARY}/-p/${FG}/x`]: '',
    };
    await write(home, texts);
    const folders = ['.claude/plans/notes', LOGS, `tmp/${TEMPORARY}`].map(
      (path) => `${home}/${path}`,
    );
    await Bun.$`chmod 300 ${folders} && chmod 000 ${home}/${HISTORY}`;
    await erased(home);
    await Bun.$`chmod 700 ${folders} ${home}/${HISTORY}`;
    const [, logs, temporary] = folders;
    expect([await owed(home), await list(home), await read(`${home}/${HISTORY}`)]).toEqual([
      sorted([
        pastesAndLines(home),
        `delete its lines in ${logs}`,
        `delete what has ${FG} in its name in ${home}/.claude/plans`,
        `delete what has ${FG} in its name in ${temporary}`,
      ]),
      sorted(Object.keys(texts)),
      texts[HISTORY],
    ]);
  },
  TIMEOUT_MS,
);

// A hash of another form names no file that is surely a paste: the files stay, and so do the lines that name them.
macos(
  'leaves a paste whose hash has another form',
  async () => {
    const home = await rig();
    const history = [OWN, 'abc', '../plans/threads'].map((hash) => pasted(FG, hash)).join('\n');
    const kept = ['.claude/paste-cache/abc.txt', '.claude/plans/threads.txt'];
    await write(home, {
      ...Object.fromEntries(kept.map((path) => [path, ''])),
      [HISTORY]: history,
      [`.claude/paste-cache/${OWN}.txt`]: '',
    });
    await erased(home);
    expect([await list(home), await read(`${home}/${HISTORY}`), await owed(home)]).toEqual([
      sorted([...kept, HISTORY]),
      history,
      [pastesAndLines(home)],
    ]);
  },
  TIMEOUT_MS,
);

// `~/.claude` may itself be a link, and so may the temporary folder, as /tmp is on macOS: both are followed.
macos(
  'erases where its own folders are links',
  async () => {
    const home = await rig();
    await write(home, {
      'dot/history.jsonl': pasted(FG, OWN),
      [`dot/paste-cache/${OWN}.txt`]: '',
      [`dot/plans/red-fox-of-${FG}.md`]: '',
      [`tmp/${TEMPORARY}/-p/${FG}/x`]: '',
    });
    fs.symlinkSync(`${home}/dot`, `${home}/.claude`);
    fs.symlinkSync(`${home}/tmp`, `${home}/dot-tmp`);
    await erased(home, { extra: { CLAUDE_CODE_TMPDIR: `${home}/dot-tmp` } });
    const left = await Bun.$`cd ${home} && find dot tmp -type f`.text();
    expect([left, await read(`${home}/dot/history.jsonl`), await owed(home)]).toEqual([
      'dot/history.jsonl\n',
      '',
      [],
    ]);
  },
  TIMEOUT_MS,
);

// A folder or a log that is a link is another place: what it holds stays, and is named.
macos(
  'deletes nothing through a link',
  async () => {
    const home = await rig();
    const root = `${home}/.claude`;
    const far = [`tmp/pastes/${OWN}.txt`, `tmp/plans/red-fox-of-${FG}.md`];
    await write(home, {
      ...Object.fromEntries(far.map((path) => [path, ''])),
      [HISTORY]: pasted(FG, OWN),
      [`${LOGS}/other.jsonl`]: '',
      'tmp/day.jsonl': line('session', FG),
    });
    fs.symlinkSync(`${home}/tmp/day.jsonl`, `${home}/${DAY}`);
    fs.symlinkSync(`${home}/tmp/pastes`, `${root}/paste-cache`);
    fs.symlinkSync(`${home}/tmp/plans`, `${root}/plans`);
    await erased(home);
    const links = ['.claude/paste-cache', '.claude/plans', DAY];
    expect([await list(home), await read(`${home}/${DAY}`), await owed(home)]).toEqual([
      sorted([...far, ...links, 'tmp/day.jsonl', HISTORY, `${LOGS}/other.jsonl`]),
      line('session', FG),
      sorted([
        `delete ${root}/paste-cache/${OWN}.txt`,
        `delete ${root}/plans/red-fox-of-${FG}.md`,
        `delete its lines in ${home}/${DAY}`,
        pastesAndLines(home),
      ]),
    ]);
    expect(fs.lstatSync(`${home}/${DAY}`).isSymbolicLink()).toBeTrue();
  },
  TIMEOUT_MS,
);

// The lock guards the shared files alone: without it their lines and the pastes stay, named, and the rest has gone.
macos(
  'an erase that never gets the lock does what needs none',
  async () => {
    const home = await rig();
    const stay = {
      [DAY]: line('session', FG),
      [HISTORY]: pasted(FG, OWN),
      [`.claude/paste-cache/${OWN}.txt`]: '',
      [`${LOGS}/2026-11-19.jsonl`]: line('session', FG),
    };
    await write(home, {
      ...stay,
      ...Object.fromEntries(files(FG).map((path) => [path, ''])),
      [`.claude/plans/red-fox-of-${FG}.md`]: '',
    });
    const release = hold(home);
    await erased(home, { extra: { END_LOCK_LIMIT_S: '0' } });
    release();
    const texts = await Promise.all(Object.keys(stay).map(async (path) => read(`${home}/${path}`)));
    const made = await calls(home);
    expect([await list(home), texts, await owed(home)]).toEqual([
      sorted(Object.keys(stay)),
      Object.values(stay),
      sorted([pastesAndLines(home), `delete its lines in ${home}/${LOGS}`]),
    ]);
    const forget = `sandman forget ${FG}`;
    expect(made.filter((call) => !call.startsWith(ALARM))).toEqual([
      `agent-tap forget ${FG}`,
      forget,
      forget,
    ]);
  },
  TIMEOUT_MS,
);

// Both erase paths forget before and after the exit and remove exactly their own survivors: a background job is removed from the list, an interactive CLI interrupted; KEEP's files and lines, a line merely naming an erased sid and an unparsable one stay.
macos(
  'erases a background and an interactive session, nothing else',
  async () => {
    const home = await rig();
    const kept = (key: string): string[] => [
      line(key, KEEP),
      line(key, KEEP, BG),
      `{"${key}":"${FG}"`,
    ];
    const holding = (key: string, ...sids: string[]): string =>
      [...sids.map((sid) => line(key, sid)), ...kept(key)].join('\n');
    // BG finds its logs by the default path, FG by the variable
    const shared: Record<string, string> = {
      // both pasted it: whichever takes the lock last finds nobody else naming it
      '.claude/history.jsonl': `${pasted(BG, SHARED)}\n${pasted(FG, SHARED)}\n${holding('sessionId', BG, FG)}`,
      '.local/state/subether/tools/2026-11-18.jsonl': holding('session', BG),
      '.local/state/subether/tools/2026-11-19.jsonl': holding('session', BG),
      'state/subether/tools/2026-11-19.jsonl': holding('session', FG),
    };
    const own = [BG, FG, KEEP]
      .flatMap((sid) => files(sid))
      .map((path): [string, string] => [path, '']);
    await write(home, {
      ...Object.fromEntries(own),
      ...shared,
      [`.claude/paste-cache/${SHARED}.txt`]: '',
    });
    const release = hold(home);
    const [bg, fg] = [Bun.spawn(['sleep', '60']), Bun.spawn(['sleep', '60'])];
    const job = { ...brief, CLAUDE_JOB_DIR: `${home}/.claude/jobs/aaaaaaaa` };
    const named = { ...brief, XDG_STATE_HOME: `${home}/state` };
    const runs = [
      end({ argv: ['--erase'], cli: bg, extra: job, home, sid: BG }),
      end({ argv: ['--erase'], cli: fg, extra: named, home, sid: FG }),
    ];
    const readShared = async (): Promise<string[]> =>
      Promise.all(Object.keys(shared).map(async (path) => read(`${home}/${path}`)));
    bg.kill();
    const want = ['claude rm aaaaaaaa', ...[BG, BG, FG, FG].map((sid) => `sandman forget ${sid}`)];
    await until(async () => {
      const made = await calls(home);
      return made.length === want.length;
    });
    await Bun.sleep(QUIET_MS);
    // both wait for the lock with the shared files whole, then go for them at once
    expect(await readShared()).toEqual(Object.values(shared));
    release();
    // both children gone, nothing is left that could still remove a thing
    await Promise.all([finished(home, fg), finished(home, bg)]);
    const found = await Bun.$`cd ${home} && find .claude tmp .local state -type f`.text();
    const texts = await readShared();
    expect([runs, state(fg), await calls(home), sorted(found.trim().split('\n')), texts]).toEqual([
      [
        [0, `▸ erasing ${BG}; the rest goes once it has exited\n`],
        [0, `▸ erasing ${FG}; the rest goes once it has exited\n`],
      ],
      'SIGINT',
      [`agent-tap forget ${BG}`, `agent-tap forget ${FG}`, ...want],
      sorted([...files(KEEP), ...Object.keys(shared)]),
      ['sessionId', 'session', 'session', 'session'].map((key) => holding(key)),
    ]);
  },
  TIMEOUT_MS,
);
