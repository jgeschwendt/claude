// rig: the scratch world walk.test.ts drives the walker in — a scratch HOME with fake.ts as `claude` on its PATH, the pi
// walker installed in-process from stub tools (mise, uv, npm, node) with fake-omlx.ts as oMLX, a committed repository,
// and the driver run in-process through `run`, its argv and io, so coverage reaches it.
import { expect } from 'bun:test';
import { list, object, parse, string } from 'verax';
import { invocationOf } from './invocation';
import { type UnitRecord, load, sha256 } from './ledger';
import { rosterOf, snapshotOf } from './local';
import { run } from './run';
import { install } from './setup';
import type { Environment } from './units';

const SKILL = import.meta.dir;
const FAKE = `${SKILL}/fake.ts`;
const FAKE_OMLX = `${SKILL}/fake-omlx.ts`;
const ROSTER = await rosterOf(SKILL);
// the tools install.ts runs under `mise x -C <local> --`, each a stub: uv installs fake-omlx.ts as the venv's omlx,
// npm fake.ts as pi's cli.js, node is bun; `$LW_FAIL` names the one to fail
const STUBS = {
  mise: 'shift 4\nexec "$@"',
  node: `exec "${process.execPath}" "$@"`,
  npm: [
    '[ "$LW_FAIL" != npm ] || { echo "npm: asked to fail" >&2; exit 3; }',
    'cli="$3/node_modules/@earendil-works/pi-coding-agent/dist/bundle"',
    'mkdir -p "$cli" && cp "$LW_STUBS/cli.js" "$cli/cli.js"',
  ].join('\n'),
  uv: [
    '[ "$LW_FAIL" != uv ] || { echo "uv: asked to fail" >&2; exit 3; }',
    'mkdir -p "$UV_PROJECT_ENVIRONMENT/bin" && cp "$LW_STUBS/omlx" "$UV_PROJECT_ENVIRONMENT/bin/omlx"',
  ].join('\n'),
};
const callShape = object('call', {
  argv: list(string()),
  cwd: string(),
  environment: list(string()),
});
type Stream = {
  text: () => string;
  until: (isDone: (text: string) => boolean) => Promise<void>;
  write: (text: string) => void;
};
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
    write: (text) => {
      box.text += text;
      for (const wake of box.wakes) {
        wake();
      }
    },
  };
};
/**
walk.ts's stderr into `to`: each message one `line-walk: ` line
*/
const banner =
  (to: Stream) =>
  (text: string): void => {
    to.write(`line-walk: ${text}\n`);
  };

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
a scratch HOME with the claude and tool stubs on its bin/ and each roster model's snapshot in its hub cache; its root,
and as `environment` HOME, a PATH finding the stubs and the directories install.ts and a pi run read
*/
const scratch = async (): Promise<{
  environment: Environment & { XDG_STATE_HOME: string };
  root: string;
}> => {
  const fs = process.getBuiltinModule('node:fs');
  const made = await Bun.$`mktemp -d`.text();
  const root = fs.realpathSync(made.trim());
  const stubs = {
    ...Object.fromEntries(
      Object.entries(STUBS).map(([name, body]) => [`bin/${name}`, `#!/bin/sh\n${body}\n`]),
    ),
    // the fakes run by bun's own shebang: an exec here costs about 2 ms per KiB of argv, and a brief is ~20 KiB, so a
    // shell or env in between doubles each walk ⁅measured 2026-12-21 · 20 KiB argv: sh then bun 165 ms, bun alone 74⁆
    'bin/claude': `#!${process.execPath}\nawait import(${JSON.stringify(FAKE)});\n`,
    'bin/vm_stat': [
      '#!/bin/sh',
      'echo "Mach Virtual Memory Statistics: (page size of 16384 bytes)"',
      'echo "Pages free:                   $LW_FREE."',
      'echo "Pages active:                 1."',
      'echo "Pages inactive:               0."',
      'echo "Pages speculative:            0."',
      '',
    ].join('\n'),
    'stubs/cli.js': `#!${process.execPath}\nawait import(${JSON.stringify(FAKE)});\n`,
    'stubs/omlx': `#!/bin/sh\nexec "${process.execPath}" "${FAKE_OMLX}" "$@"\n`,
  };
  await Promise.all(
    Object.entries(stubs).map(async ([name, body]) => Bun.write(`${root}/${name}`, body)),
  );
  await Bun.$`chmod 755 ${Object.keys(stubs).map((name) => `${root}/${name}`)}`;
  // a session's plugin directories, which a walker must not inherit; the free pages of 16 KiB the vm_stat stub
  // reports, a terabyte
  const environment = {
    CLAUDE_CODE_PLUGIN_DIRS: `${root}/plugins`,
    HF_HUB_CACHE: `${root}/hub`,
    HOME: root,
    LW_FREE: '67108864',
    LW_STUBS: `${root}/stubs`,
    PATH: `${root}/bin:/usr/bin:/bin`,
    TMPDIR: `${root}/tmp`,
    USER: 'lw',
    XDG_STATE_HOME: `${root}/state`,
  };
  await Promise.all([
    ...ROSTER.map(async (model) =>
      Bun.write(`${snapshotOf(environment.HF_HUB_CACHE, model)}/config.json`, '{}'),
    ),
    fs.promises.mkdir(environment.TMPDIR),
  ]);
  return { environment, root };
};
/**
the state directory of a scratch HOME the pi walker is installed into
*/
const installedStateOf = async (): Promise<string> => {
  const { environment } = await scratch();
  const done = await installed(environment);
  if (done.code !== 0) {
    throw new Error(`the rig's install failed: ${done.stderr}`);
  }
  return environment.XDG_STATE_HOME;
};
// installed once for the run, which each rig copies: install.ts costs 300 ms a rig, a copy 10 ⁅measured 2026-12-21 ·
// install 250–310 ms a rig⁆. Its links lead into that HOME, which no test writes.
const INSTALLED_STATE = await installedStateOf();
/**
a scratch HOME (scratch) with the pi walker installed under its state directory, and a committed repository at repo/
holding `files`
*/
const rig = async (files: Record<string, string | Uint8Array>): Promise<Rig> => {
  const { environment, root } = await scratch();
  await Bun.$`cp -R ${INSTALLED_STATE} ${environment.XDG_STATE_HOME}`;
  const repository = `${root}/repo`;
  await Promise.all(
    Object.entries(files).map(async ([name, body]) => Bun.write(`${repository}/${name}`, body)),
  );
  const git = [
    'git',
    '-c',
    'user.name=lw',
    '-c',
    'user.email=lw@example.invalid',
    '-C',
    repository,
  ];
  await Bun.$`git init -q ${repository} && ${git} add -A && ${git} commit -q -m seed`;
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
const shortRoot = await Bun.$`mktemp -d`.text();
// the short ladder `invoke` walks by default, made once for the run
const SHORT = await shortSkill(shortRoot.trim());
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
each call the fake walkers logged under `root`
*/
const calls = async (
  root: string,
): Promise<{ argv: string[]; cwd: string; environment: string[] }[]> => {
  const text = await Bun.file(`${root}/calls`).text();
  return text
    .trim()
    .split('\n')
    .map((line) => parse(JSON.parse(line), callShape));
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
// a walk's --jobs as `flags` resolve it, or why they are refused
const jobsOf = (...flags: readonly string[]): number | string => {
  const invocation = invocationOf(['repo', ...flags]);
  if (typeof invocation === 'string') {
    return invocation;
  }
  return invocation.mode === 'walk' ? invocation.jobs : invocation.mode;
};

export {
  ROSTER,
  type Run,
  SKILL,
  banner,
  calls,
  claimsIn,
  count,
  holding,
  installed,
  invoke,
  jobsOf,
  recordFile,
  recordOf,
  rejectionOf,
  rig,
  shortSkill,
  stream,
  takes,
};
