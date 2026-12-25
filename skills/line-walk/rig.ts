// rig: the scratch world the end-to-end tests drive the walker in —a scratch HOME with fake.ts as `claude` on its PATH, the pi
// walker installed in-process from stub tools (mise, uv, npm, rg, fd) with fake-omlx.ts as oMLX, a committed repository,
// and the driver run in-process through `run`, its argv and io, so coverage reaches it.
import { expect, onTestFinished } from 'bun:test';
import { int, list, object, parse, string } from 'verax';
import { begin } from './begin';
import { type UnitRecord, ledgerOf, load, save, sha256 } from './ledger';
import { rosterOf, snapshotOf } from './local';
import { run } from './run';
import { REMOVE, RUN } from './scratch';
import { install } from './setup';
import { bannerOf } from './shown';
import { type Environment, fociOf, unitsOf } from './units';

const SKILL = import.meta.dir;
const FAKE = `${SKILL}/fake.ts`;
const FAKE_OMLX = `${SKILL}/fake-omlx.ts`;
// the seconds `settled` gives Git, far past a test's own timeout
const GIT_TIMEOUT = 60;
// a pi walker's argv before the brief: no session kept, nothing discovered (MCP server, project resource, context file,
// extension, skill, prompt template), the one extension given confining its four read tools to the repository
const PI_FLAGS = [
  '-p',
  '--no-session',
  '--no-mcp',
  '--no-approve',
  '-nc',
  '-ne',
  '-ns',
  '-np',
  '-e',
  `${SKILL}/confine.ts`,
  '--tools',
  'read,grep,find,ls',
];
const ROSTER = await rosterOf(SKILL);
// the tools install.ts runs under `mise x -C <local> --`, each a stub: uv installs fake-omlx.ts as the venv's omlx,
// npm fake.ts as pi's cli.js; `mise which` names bun as node and the stubs of fd and rg, which find what tools.ts asks
// for; `$LW_FAIL` names the one to fail
const STUBS = {
  mise: [
    'shift 4',
    '[ "$1" = mise ] || exec "$@"',
    'case $3 in',
    `  node) echo "${process.execPath}" ;;`,
    '  "$LW_FAIL") echo "$LW_STUBS/dumb" ;;',
    '  *) echo "$LW_STUBS/$3" ;;',
    'esac',
  ].join('\n'),
  npm: [
    '[ "$LW_FAIL" != npm ] || { printf "%0999d npm: asked to fail" 0 >&2; exit 3; }',
    '[ -s "$3/package.json" ] && [ -s "$3/package-lock.json" ] || exit 4',
    'cli="$3/node_modules/@earendil-works/pi-coding-agent/dist/bundle"',
    'mkdir -p "$cli" && cp "$LW_STUBS/cli.js" "$cli/cli.js"',
  ].join('\n'),
  uv: [
    '[ "$LW_FAIL" != uv ] || { echo "uv: asked to fail" >&2; exit 3; }',
    'if [ "$1" = venv ]; then',
    '  for venv; do :; done; mkdir -p "$venv/bin" && ln -s "$BASH" "$venv/bin/python"; exit',
    'fi',
    // as uv does: metadata first, by which a later sync counts the package installed, whatever its files; `half` tells the FIFO of that name and holds it between the two, to be killed there
    '[ ! -e "$UV_PROJECT_ENVIRONMENT/metadata" ] || exit 0',
    ': >"$UV_PROJECT_ENVIRONMENT/metadata"',
    '[ "$LW_FAIL" != half ] || { exec 4>"$HOME/half"; echo half >&4; exec /bin/sleep 60; }',
    // `stray` leaves a child holding its output open
    '[ "$LW_FAIL" != stray ] || { /bin/sleep 60 & }',
    'cp "$LW_STUBS/omlx" "$UV_PROJECT_ENVIRONMENT/bin/omlx"',
  ].join('\n'),
};
const fs = process.getBuiltinModule('node:fs');
const callShape = object('call', {
  argv: list(string()),
  cwd: string(),
  environment: list(string()),
  pid: int(),
});
type Stream = {
  text: () => string;
  until: (isDone: (text: string) => boolean) => Promise<void>;
  write: (text: string) => void;
};
type Watch = NonNullable<Parameters<typeof run>[1]['watch']>;
type Run = { code: number; stderr: string; stdout: string };
type Rig = { env: Environment; repository: string; root: string; state: string };

/**
text written in pieces, and a wait that resolves on the write that makes `isDone` true
*/
const stream = (): Stream => {
  const box = { text: '', wakes: new Set<() => void>() };
  return {
    text: () => box.text,
    until: async (isDone) =>
      new Promise((resolve) => {
        const wake = (): void => {
          if (!isDone(box.text)) {
            return;
          }
          box.wakes.delete(wake);
          resolve();
        };
        box.wakes.add(wake);
        wake();
      }),
    write: (text): void => {
      box.text += text;
      for (const wake of box.wakes) {
        wake();
      }
    },
  };
};
/**
walk.ts's own stderr, into `to`
*/
const banner = (to: Stream): ((text: string) => void) => bannerOf('line-walk', to.write);

/**
the pi walker installed into the rig's state directory, in-process from the stub tools; its code, and what it said
*/
const installed = async (environment: Environment, skill = SKILL): Promise<Run> => {
  const [stdout, stderr] = [stream(), stream()];
  const io = {
    env: environment,
    now: Date.now,
    skill,
    stderr: banner(stderr),
    stdout: stdout.write,
  };
  const code = await install(io);
  return { code, stderr: stderr.text(), stdout: stdout.text() };
};
/**
what `promise` rejected with, as text; empty when it resolved
*/
const rejectionOf = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
    return '';
  } catch (error) {
    return String(error);
  }
};
/**
a process holding the claim at `target` (claim.ts) until it is killed, as the disposal at the test's end does
*/
const holding = async (target: string): Promise<Bun.Subprocess<'pipe', 'pipe', 'inherit'>> => {
  const script = `import { held } from ${JSON.stringify(`${SKILL}/claim.ts`)};
await held(${JSON.stringify(target)}, async () => {
  process.stdout.write('held\\n');
  await Bun.stdin.text();
});`;
  const child = Bun.spawn([process.execPath, '-e', script], { stdin: 'pipe', stdout: 'pipe' });
  const reader = child.stdout.getReader();
  const { done } = await reader.read();
  reader.releaseLock();
  if (done) {
    throw new Error(`no hold on ${target}: the holder exited ${await child.exited}`);
  }
  return child;
};
/**
the claim at `target` taken by another process and let go: a throw when a lock on its file is held
*/
const takes = async (target: string): Promise<void> => {
  await using taken = await holding(target);
  expect(taken.killed).toBe(false);
};
/**
a scratch directory, removed as the calling test ends; what a dying process writes back after goes with RUN
*/
const scratchDirectory = (): string => {
  const directory = fs.mkdtempSync(`${RUN}/`);
  onTestFinished(async () => {
    await Bun.$`/bin/sh -c ${REMOVE} ${directory}`.nothrow().quiet();
  });
  return directory;
};
// the Git behind Apple's shim, which looks it up the first time in each TMPDIR, so in each rig ⁅measured 2026-12-23 · a rig's first call by the shim 44–53 ms, each after it 10⁆
const found = await Bun.$`/usr/bin/xcrun -f git`.text();
const GIT_PATH = found.trim();
/**
the claude and tool stubs every rig finds on its PATH, in RUN's bin/: written once a run, as macOS scans a script the first time it runs ⁅measured 2026-12-23 · a rig's first walk 77–97 ms, each after it 27⁆
*/
const stubbed = async (): Promise<void> => {
  const stubs = {
    ...Object.fromEntries(
      Object.entries(STUBS).map(([name, body]) => [`bin/${name}`, `#!/bin/sh\n${body}\n`]),
    ),
    // the fakes run by bun's own shebang: an exec here costs about 2 ms per KiB of argv, and a brief is ~20 KiB, so a shell or env in between doubles each walk ⁅measured 2026-12-21 · 20 KiB argv: sh then bun 165 ms, bun alone 74⁆
    'bin/claude': `#!${process.execPath}\nawait import(${JSON.stringify(FAKE)});\n`,
    'bin/vm_stat': [
      '#!/bin/sh',
      'echo "Mach Virtual Memory Statistics: (page size of 16384 bytes)"',
      'echo "Pages free:                   $LW_FREE."',
      'echo "Pages active:                 1."',
      'echo "Pages inactive:               1."',
      'echo "Pages speculative:            1."',
      '',
    ].join('\n'),
    'stubs/cli.js': `#!${process.execPath}\nawait import(${JSON.stringify(FAKE)});\n`,
    // as ripgrep under a mise shim that fails: exit 1, nothing on stdout, which pi reads as no match
    'stubs/dumb': '#!/bin/sh\necho "mise ERROR not trusted" >&2\nexit 1\n',
    'stubs/fd': '#!/bin/sh\nfor directory; do :; done\necho "$directory/package.json"\n',
    'stubs/omlx': `#!/bin/sh\nexec "${process.execPath}" "${FAKE_OMLX}" "$@"\n`,
    'stubs/rg': `#!/bin/sh\necho '{"type":"match"}'\n`,
  };
  await Promise.all(
    Object.entries(stubs).map(async ([name, body]) => Bun.write(`${RUN}/${name}`, body)),
  );
  await Bun.$`chmod 755 ${Object.keys(stubs).map((name) => `${RUN}/${name}`)}`;
};
await stubbed();
/**
`root` made a scratch HOME with each roster model's snapshot in its hub cache; as an environment, HOME, a PATH finding
the test's own bin/ there, then the stubs, and the directories install.ts and a pi run read
*/
const homeAt = async (root: string): Promise<Environment & { XDG_STATE_HOME: string }> => {
  // a session's plugin directories, which a walker must not inherit; the free pages of 16 KiB the vm_stat stub reports, a terabyte
  const environment = {
    CLAUDE_CODE_PLUGIN_DIRS: `${root}/plugins`,
    HF_HUB_CACHE: `${root}/hub`,
    HOME: root,
    LW_FREE: '67108864',
    LW_STUBS: `${RUN}/stubs`,
    PATH: `${root}/bin:${RUN}/bin:${GIT_PATH.slice(0, GIT_PATH.lastIndexOf('/'))}:/usr/bin:/bin`,
    TMPDIR: `${root}/tmp`,
    USER: 'lw',
    XDG_STATE_HOME: `${root}/state`,
  };
  await Promise.all([
    ...ROSTER.map(async (model) =>
      Bun.write(`${snapshotOf(environment.HF_HUB_CACHE, model)}/config.json`, '{}'),
    ),
    fs.promises.mkdir(environment.TMPDIR, { recursive: true }),
  ]);
  return environment;
};
/**
the state directory of a scratch HOME the pi walker is installed into
*/
const installedStateOf = async (): Promise<string> => {
  const environment = await homeAt(`${RUN}/installed`);
  const done = await installed(environment);
  if (done.code !== 0) {
    throw new Error(`the rig's install failed: ${done.stderr}`);
  }
  return environment.XDG_STATE_HOME;
};
// installed once for the run, which each rig copies: install.ts costs 300 ms a rig, a copy 10 ⁅measured 2026-12-21 ·
// install 250–310 ms a rig⁆. Its links lead into that HOME, which no test writes.
const INSTALLED_STATE = await installedStateOf();
// Git as a rig commits with it
const GIT = [
  GIT_PATH,
  '-c',
  'maintenance.auto=false',
  '-c',
  'user.email=lw@example.invalid',
  '-c',
  'user.name=lw',
];
/**
what is staged in `repository` committed
*/
const commit = async (repository: string, message: string): Promise<void> => {
  await Bun.$`${GIT} -C ${repository} commit -q -m ${message}`;
};
/**
each of `paths`, a directory whole, removed from `repository` and its removal committed: gone from the tree for good
*/
const removed = async (repository: string, ...paths: readonly string[]): Promise<void> => {
  await Bun.$`${GIT} -C ${repository} rm -q -r -f ${paths}`;
  await commit(repository, 'remove');
};
/**
a scratch HOME (homeAt) with the pi walker installed under its state directory, and a committed repository at repo/
holding `files`, the test's own
*/
const rig = async (files: Record<string, string | Uint8Array>): Promise<Rig> => {
  const root = scratchDirectory();
  const environment = await homeAt(root);
  await Bun.$`cp -R ${INSTALLED_STATE} ${environment.XDG_STATE_HOME}`;
  const repository = `${root}/repo`;
  await Promise.all(
    Object.entries(files).map(async ([name, body]) => Bun.write(`${repository}/${name}`, body)),
  );
  // no template: its sample hooks are copied to no use
  await Bun.$`${GIT} init -q -b main --template= ${repository} && ${GIT} -C ${repository} add -A`;
  await commit(repository, 'seed');
  return { env: environment, repository, root, state: `${root}/state/line-walk` };
};
/**
a skill directory under `root` whose ladder is two rungs beside `directory` and one walk, so a deepening is short;
its pins are the skill's own
*/
const shortSkill = async (root: string): Promise<string> => {
  const skill = `${root}/skill`;
  const ladder = [
    '## The ladder',
    '| rung | asks | home |\n| --- | --- | --- |\n| line | l | — |\n| file | f | — |\n| directory | d | — |',
    '| walk | asks |\n| --- | --- |\n| stack | s |',
  ].join('\n\n');
  await Promise.all([
    Bun.write(`${skill}/SKILL.md`, `${ladder}\n`),
    Bun.write(`${skill}/brief.md`, Bun.file(`${SKILL}/brief.md`)),
    Bun.write(`${skill}/lessons.md`, Bun.file(`${SKILL}/lessons.md`)),
  ]);
  await process.getBuiltinModule('node:fs/promises').symlink(`${SKILL}/local`, `${skill}/local`);
  return skill;
};
// the short ladder `invoke` walks by default, made once for the run
const SHORT = await shortSkill(RUN);
/**
the driver on `argv` in-process under `environment`, its clock read at `now`, on the short ladder (shortSkill) unless
given a skill: the skill's own ladder walks each scope twenty times, each walk a process, which a test about something
else pays for in time a loaded machine multiplies past bun's 5 s
*/
const invoke = async (
  environment: Environment,
  argv: readonly string[],
  {
    now = Date.now,
    signal,
    skill = SHORT,
  }: { now?: () => number; signal?: AbortSignal; skill?: string } = {},
): Promise<Run> => {
  const [stdout, stderr] = [stream(), stream()];
  const io = { env: environment, now, signal, skill, stderr: banner(stderr), stdout: stdout.write };
  const code = await run(argv, io);
  return { code, stderr: stderr.text(), stdout: stdout.text() };
};
/**
each unit of `repository`'s tree as it now stands, under `scopes`, that `isWalked` names, recorded walked clean in a round begun on it,
plain and under every focus of `ladder`, the short one unless given, or `only` one of the two (its foci alone begin no round), in the ledger of its Git directory, so a run over it walks only what the
test is about: from an empty ledger to its first idle, then again after an edit, is dozens of processes a loaded machine
stretches past bun's 5 s ⁅measured 2026-12-23 · three files: 38 walks, 5.1 s at load 20⁆
*/
const settled = async (
  { env, repository }: Pick<Rig, 'env' | 'repository'>,
  {
    gitDirectory = `${repository}/.git`,
    isWalked = (): boolean => true,
    ladder = { files: ['line', 'file'], ranks: [], text: '', walks: ['stack'] },
    only,
    scopes = ['.'],
  }: {
    gitDirectory?: string;
    isWalked?: (unit: string) => boolean;
    ladder?: Parameters<typeof unitsOf>[0]['ladder'];
    only?: 'foci' | 'plain';
    scopes?: readonly string[];
  } = {},
): Promise<void> => {
  const said = stream().write;
  const { tree, units } = await unitsOf({
    io: { env, now: Date.now, skill: SHORT, stderr: said, stdout: said },
    ladder,
    repository,
    scopes,
    timeout: GIT_TIMEOUT,
  });
  const state = await ledgerOf(gitDirectory);
  // one more than the rounds begun before it, in another scope
  const before = fs.readdirSync(`${state}/rounds`).length;
  const last = { digest: '', findings: [], round: before, unit: '' };
  if (only !== 'foci') {
    await begin({ repository, scopes, state }, tree, { records: [last], rounds: [] });
  }
  const walked = { findings: [], round: before + 1, written: 1 };
  await Promise.all(
    units
      .filter(({ unit }) => isWalked(unit))
      .flatMap((unit) =>
        [...(only === 'foci' ? [] : [undefined]), ...(only === 'plain' ? [] : fociOf(unit))].map(
          async (focus) => save(state, { digest: unit.digest, focus, unit: unit.unit, ...walked }),
        ),
      ),
  );
};
/**
each call the fake walkers logged under `root`
*/
const calls = async (
  root: string,
): Promise<{ argv: string[]; cwd: string; environment: string[]; pid: number }[]> => {
  const text = await Bun.file(`${root}/calls`).text();
  return text
    .trim()
    .split('\n')
    .map((line) => parse(JSON.parse(line), callShape));
};
/**
the lines a fake logs to `file` from now on, as they come: through a FIFO its log (fake-log.ts) writes to as well, never
a file event, which macOS delivers seconds late while its fseventsd is busy, and never in a new watch's first
milliseconds ⁅measured 2026-12-23⁆
*/
const toldOf = async (file: string): Promise<Stream> => {
  const told = `${file}.told`;
  await Bun.$`rm -f ${told} && mkfifo ${told}`;
  // opened to write as well, so it never reads an end between two lines
  const reader = Bun.spawn(['/bin/sh', '-c', 'exec /bin/cat <> "$0"', told], { stdout: 'pipe' });
  onTestFinished(() => {
    reader.kill();
  });
  const lines = stream();
  const decoder = new TextDecoder();
  void reader.stdout.pipeTo(
    new WritableStream({
      write: (chunk): void => {
        lines.write(decoder.decode(chunk, { stream: true }));
      },
    }),
  );
  return lines;
};
/**
the disk's file events as a test tells them, in the OS's place: `watch` for a run's io, and `tell`, what changed at each
path, at once and in that order, to every watch the OS would tell, one not recursive hearing only what lies directly in
its directory; a throw when none hears it
*/
const teller = (): { tell: (...paths: readonly string[]) => void; watch: Watch } => {
  const watches = new Map<symbol, (path: string) => boolean>();
  return {
    tell: (...paths): void => {
      for (const path of paths) {
        const heard = watches.values().map((hear) => hear(path));
        // every watch told, in the order made
        if (!heard.toArray().includes(true)) {
          throw new Error(`no watch hears ${path}`);
        }
      }
    },
    watch: (directory, { onEvent, recursive }) => {
      const key = Symbol(directory);
      watches.set(key, (path) => {
        const name = path.slice(directory.length + 1);
        const isHeard = path.startsWith(`${directory}/`) && (recursive || !name.includes('/'));
        if (isHeard) {
          onEvent(name);
        }
        return isHeard;
      });
      return () => {
        watches.delete(key);
      };
    },
  };
};
const recordFile = (repository: string, unit: string): Bun.BunFile =>
  Bun.file(`${repository}/.git/line-walk/units/${sha256(unit)}.json`);
const recordOf = async (repository: string, unit: string): Promise<UnitRecord | undefined> =>
  load(`${repository}/.git/line-walk`, unit);
const claimsIn = async (repository: string): Promise<string[]> => {
  const glob = new Bun.Glob('*');
  return Array.fromAsync(glob.scan({ cwd: `${repository}/.git/line-walk/claims` }));
};
const count = (text: string, part: string): number => text.split(part).length - 1;
/**
the pids of the run watchdogs (walker.ts) this process leads: its shells running the watchdog's script
*/
const watchdogs = (): number[] => {
  const argv = ['pgrep', '-P', String(process.pid), '-f', "trap '' HUP INT TERM; groups="];
  return Bun.spawnSync(argv).stdout.toString().split('\n').filter(Boolean).map(Number);
};

export {
  FAKE,
  GIT,
  PI_FLAGS,
  ROSTER,
  type Run,
  SKILL,
  banner,
  calls,
  claimsIn,
  commit,
  count,
  holding,
  installed,
  invoke,
  recordFile,
  recordOf,
  rejectionOf,
  removed,
  rig,
  scratchDirectory,
  settled,
  shortSkill,
  stream,
  takes,
  teller,
  toldOf,
  watchdogs,
};
