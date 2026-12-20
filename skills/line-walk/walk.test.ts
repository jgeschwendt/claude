// End-to-end checks on the walker against a scratch HOME and Git repository: fake.ts stands in for `claude` on a scratch
// PATH and for pi, which install.ts installs in-process from stub tools (mise, uv, npm, node) with fake-omlx.ts as
// oMLX. The driver runs in-process through `run`, its argv and io, so coverage reaches it; walk.ts, its entry,
// runs as a process: killed mid --forever, then on a corrupt ledger.
import { expect, test } from 'bun:test';
import { boolean, list, object, parse, string } from 'verax';
import { invocationOf } from './invocation';
import { ladderOf } from './ladder';
import { type Finding, type UnitRecord, load, sha256 } from './ledger';
import { rosterOf, snapshotOf } from './local';
import { run } from './run';
import { install } from './setup';
import type { Environment } from './units';

const ENTRY = `${import.meta.dir}/walk.ts`;
const INSTALL = `${import.meta.dir}/install.ts`;
const FAKE = `${import.meta.dir}/fake.ts`;
const FAKE_OMLX = `${import.meta.dir}/fake-omlx.ts`;
const SKILL = import.meta.dir;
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
const SKILL_TEXT = await Bun.file(`${SKILL}/SKILL.md`).text();
const { walks: WALKS = [] } = ladderOf(SKILL_TEXT) ?? {};
const FILE_RUNGS = 'expression, line, block, function, type, file';
// a NUL early makes it binary
const BINARY = Buffer.from('PNG\0data');
// a `finding` file's three findings, its line findings at lines 3 and 6
const FOUND = 3;
const LINE = 3;
const LATER_LINE = 6;
// units beyond the walks: three files and three directories in the first test, four changed by its edit, seven files
// and the top in the error test
const FIRST_UNITS = 6;
const CHANGED_UNITS = 4;
const ERROR_UNITS = 8;
const ERRORS = 6;
const JOBS = '4';
// the first test's third write, one walk at a time: src/lib/plain.ts's, after README.md and src/finding.ts
const PLAIN_WRITTEN = 3;
// a mode's permission digits, in octal
const OCTAL = 8;
const PERMISSIONS = 3;
// what install.ts sets oMLX's idle unload to
const IDLE_SECONDS = 900;
const GIB = 1_073_741_824;
// each walker's default --jobs
const OPUS_JOBS = 8;
const PI_JOBS = 2;
// a test asserting the order of the calls walks one unit at a time, so they append in order; the rest spend JOBS
const SEQUENTIAL = '1';
// each walker's argv before the brief
const PREFIXES = {
  opus: ['-p', '--model', 'opus', '--tools', 'Read,Grep,Glob', '--output-format', 'json'],
  pi: ['-p', '--no-session', '--no-mcp', '--no-approve', '--tools', 'read,grep,find,ls'],
};
const callShape = object('call', { argv: list(string()), cwd: string() });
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
  const io = { env: environment, skill, stderr: banner(stderr), stdout: stdout.write };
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
a scratch HOME with the claude and tool stubs on its bin/, each roster model's snapshot in its hub cache, the pi
walker installed under its state directory, and a committed repository at repo/ holding `files`; `env` is HOME, a
PATH finding the stubs and the directories install.ts and a pi run read
*/
const rig = async (files: Record<string, string | Uint8Array>): Promise<Rig> => {
  const fs = process.getBuiltinModule('node:fs');
  const made = await Bun.$`mktemp -d`.text();
  const root = fs.realpathSync(made.trim());
  const stubs = {
    ...Object.fromEntries(
      Object.entries(STUBS).map(([name, body]) => [`bin/${name}`, `#!/bin/sh\n${body}\n`]),
    ),
    'bin/claude': `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" "$@"\n`,
    'stubs/cli.js': `#!/usr/bin/env node\nawait import(${JSON.stringify(FAKE)});\n`,
    'stubs/omlx': `#!/bin/sh\nexec "${process.execPath}" "${FAKE_OMLX}" "$@"\n`,
  };
  await Promise.all(
    Object.entries(stubs).map(async ([name, body]) => Bun.write(`${root}/${name}`, body)),
  );
  await Bun.$`chmod 755 ${Object.keys(stubs).map((name) => `${root}/${name}`)}`;
  const environment = {
    HF_HUB_CACHE: `${root}/hub`,
    HOME: root,
    LW_STUBS: `${root}/stubs`,
    PATH: `${root}/bin:/usr/bin:/bin`,
    TMPDIR: `${root}/tmp`,
    XDG_STATE_HOME: `${root}/state`,
  };
  await Promise.all([
    ...ROSTER.map(async (model) =>
      Bun.write(`${snapshotOf(environment.HF_HUB_CACHE, model)}/config.json`, '{}'),
    ),
    fs.promises.mkdir(environment.TMPDIR),
  ]);
  expect(await installed(environment)).toMatchObject({ code: 0, stderr: '' });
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
the driver on `argv` in-process under `environment`
*/
const invoke = async (
  environment: Environment,
  argv: readonly string[],
  { signal, skill = SKILL }: { signal?: AbortSignal; skill?: string } = {},
): Promise<Run> => {
  const [stdout, stderr] = [stream(), stream()];
  const io = { env: environment, signal, skill, stderr: banner(stderr), stdout: stdout.write };
  const code = await run(argv, io);
  return { code, stderr: stderr.text(), stdout: stdout.text() };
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
const calls = async (root: string): Promise<{ argv: string[]; cwd: string }[]> => {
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
const walkLines = (scope: string): string[] =>
  WALKS.map((walk) => `walk ${walk}:${scope} ${Number(walk === 'stack')} findings`);

test.each(Object.entries(PREFIXES))(
  '%s walks files, directories deepest first, then the walks; a rerun walks nothing; a change re-walks its ancestors',
  async (walker, prefix) => {
    const { env, repository, root } = await rig({
      'README.md': '# r\n',
      'logo.bin': BINARY,
      'src/finding.ts': 'a\nb\nc\n',
      'src/lib/plain.ts': 'plain\n',
    });
    const first = await invoke(env, [repository, '--walker', walker, '--jobs', SEQUENTIAL]);
    expect(first).toEqual({
      code: 0,
      stderr: '',
      stdout: [
        'file README.md 0 findings',
        `file src/finding.ts ${FOUND} findings`,
        'file src/lib/plain.ts 0 findings',
        'directory src/lib 0 findings',
        'directory src 0 findings',
        'directory . 0 findings',
        ...walkLines('.'),
        `fixed point after 2 passes: ${WALKS.length + FIRST_UNITS} walked, 0 errors`,
        '',
      ].join('\n'),
    });
    const made = await calls(root);
    expect(made).toHaveLength(WALKS.length + FIRST_UNITS);
    for (const { argv, cwd } of made) {
      expect(argv.slice(0, -1)).toEqual(prefix);
      expect(cwd).toBe(repository);
      expect(argv.at(-1)).not.toContain('{{');
    }
    const prompt = made[1]?.argv.at(-1) ?? '';
    expect(prompt).toContain('Unit: src/finding.ts (file)');
    expect(prompt).toContain(`Walk only these, in order: ${FILE_RUNGS}. Every other rung and walk`);
    expect(prompt).toContain('| cochange  |');
    expect(prompt).toContain("A rung's findings are about its own unit");
    expect(prompt).toContain("Weigh these earlier walks' lessons");
    expect(prompt).toContain('# Lessons');
    expect(prompt).toContain(`"rung": "<exactly one of: ${FILE_RUNGS.replaceAll(', ', ' | ')}>"`);
    expect(made.at(-1)?.argv.at(-1)).toContain('Walk only these, in order: ui.');
    // a walk answers under its own name, never a containment rung (bifrost: control answered "block")
    expect(made.at(-1)?.argv.at(-1)).toContain('"rung": "<exactly one of: ui>"');
    expect(await recordOf(repository, 'src/lib/plain.ts')).toEqual({
      digest: sha256('plain\n'),
      findings: [],
      unit: 'src/lib/plain.ts',
      written: PLAIN_WRITTEN,
    });
    expect(await claimsIn(repository)).toEqual([]);

    const again = await invoke(env, [repository]);
    expect(again.stdout).toBe('fixed point after 1 pass: 0 walked, 0 errors\n');

    await Bun.write(`${repository}/src/lib/plain.ts`, 'plainer\n');
    const changed = await invoke(env, [repository, '--walker', walker, '--jobs', SEQUENTIAL]);
    expect(changed.stdout.split('\n').slice(0, CHANGED_UNITS)).toEqual([
      'file src/lib/plain.ts 0 findings',
      'directory src/lib 0 findings',
      'directory src 0 findings',
      'directory . 0 findings',
    ]);
    expect(changed.stdout).not.toContain('README.md');
    expect(changed.stdout).toContain(
      `fixed point after 2 passes: ${WALKS.length + CHANGED_UNITS} walked`,
    );
  },
);

test("a rung or walk added to SKILL.md's ladder reaches the brief and the walk units", async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const skill = `${root}/skill`;
  const grown = SKILL_TEXT.replace('| expression |', '| token | t | — |\n| expression |').replace(
    '| ui        |',
    '| zzz | z |\n| ui        |',
  );
  await Promise.all([
    Bun.write(`${skill}/SKILL.md`, grown),
    Bun.write(`${skill}/brief.md`, Bun.file(`${SKILL}/brief.md`)),
    Bun.write(`${skill}/lessons.md`, Bun.file(`${SKILL}/lessons.md`)),
  ]);
  const walked = await invoke(env, [repository, 'a.ts', '--jobs', SEQUENTIAL], { skill });
  expect(walked.stdout).toContain('walk zzz:a.ts 0 findings\n');
  const [first] = await calls(root);
  expect(first?.argv.at(-1)).toContain(`Walk only these, in order: token, ${FILE_RUNGS}.`);
});

test('reports open proposals walks first, records a verdict, refuses an unknown unit or index, forgets an open record that left the tree', async () => {
  const { env, repository } = await rig({
    'src/deep/finding.ts': 'd\n',
    'src/finding.ts': 'a\nb\nc\n',
  });
  await invoke(env, [repository, 'src', '--jobs', JOBS]);
  const next = 'next: walk.ts <repo> --verdict <unit> <n> accept|reject "<reason>"';
  expect(await invoke(env, [repository, '--report'])).toEqual({
    code: 0,
    stderr: '',
    stdout: [
      'proposals 7 · 3 units',
      'stack:src #1 [stack] w3 → p3 (y3)',
      'src/deep/finding.ts #2 [file] w2 → p2 (y2)',
      'src/finding.ts #2 [file] w2 → p2 (y2)',
      'src/deep/finding.ts #1 [line] 3 w1 → p1 (y1)',
      'src/deep/finding.ts #3 [line] 6 w4 → p4 (y4)',
      'src/finding.ts #1 [line] 3 w1 → p1 (y1)',
      'src/finding.ts #3 [line] 6 w4 → p4 (y4)',
      next,
      '',
    ].join('\n'),
  });
  const verdict = [repository, '--verdict', 'src/finding.ts', '1', 'accept', 'fewer tokens'];
  const accepted = await invoke(env, verdict);
  expect(accepted).toEqual({ code: 0, stderr: '', stdout: 'src/finding.ts #1 accept\n' });
  const rejected = await invoke(env, [repository, '--verdict', 'stack:src', '1', 'reject', 'moot']);
  expect(rejected.code).toBe(0);
  expect(await recordOf(repository, 'src/finding.ts')).toMatchObject({
    findings: [
      { line: LINE, reason: 'fewer tokens', rung: 'line', verdict: 'accept' },
      { rung: 'file' },
      { line: LATER_LINE, rung: 'line' },
    ],
  });
  const after = await invoke(env, [repository, '--report']);
  expect(after.stdout).toStartWith('proposals 5 · 2 units\nsrc/deep/finding.ts #2 [file]');
  expect(after.stdout).not.toContain('src/finding.ts #1');

  const unknown = await invoke(env, [repository, '--verdict', 'nowhere.ts', '1', 'accept', 'r']);
  expect(unknown.code).toBe(1);
  expect(unknown.stderr).toContain('nowhere.ts has no finding #1 (0 findings)');
  const past = await invoke(env, [repository, '--verdict', 'src/finding.ts', '4', 'accept', 'r']);
  expect(past.code).toBe(1);
  expect(past.stderr).toContain('no finding #4 (3 findings)');
  expect(await claimsIn(repository)).toEqual([]);

  const fs = process.getBuiltinModule('node:fs/promises');
  await fs.rm(`${repository}/src`, { recursive: true });
  await invoke(env, [repository, 'src', '--jobs', JOBS]);
  expect(await recordFile(repository, 'src/deep/finding.ts').exists()).toBe(false);
  expect(await recordFile(repository, 'src').exists()).toBe(false);
  expect(await recordFile(repository, 'src/finding.ts').exists()).toBe(true);
  expect(await recordFile(repository, 'stack:src').exists()).toBe(true);

  const { env: bareEnvironment, repository: bare } = await rig({ 'a.ts': 'a\n' });
  const empty = await invoke(bareEnvironment, [bare, '--report']);
  expect(empty.stdout).toBe('proposals 0 · 0 units\n');
});

test("a re-walk at a new digest is briefed with the unit's judged history, the newest 30, never its open findings; a unit gone keeps it", async () => {
  const { env, repository, root } = await rig({ 'finding.ts': 'a\nb\nc\n' });
  const skill = await shortSkill(root);
  const walk = async (body: string): Promise<string> => {
    await Bun.write(`${repository}/finding.ts`, body);
    await invoke(env, [repository, '--jobs', SEQUENTIAL], { skill });
    const made = await calls(root);
    const prompts = made.map(({ argv }) => argv.at(-1) ?? '');
    return prompts.findLast((prompt) => prompt.includes('Unit: finding.ts (file)')) ?? '';
  };
  const earlier = "This unit's earlier proposals, open or judged; propose none of them again:";
  // a unit with no history is briefed with nothing extra
  expect(await walk('a\nb\nc\n')).not.toContain(earlier);
  const reason = "deny.toml's default, per the tool's source";
  await invoke(env, [repository, '--verdict', 'finding.ts', '1', 'reject', reason], { skill });
  const rejected: Finding = {
    line: LINE,
    proposal: 'p1',
    reason,
    rung: 'line',
    verdict: 'reject',
    what: 'w1',
    why: 'y1',
  };

  // the rejection carries with its reason; the two open findings do not
  expect(await walk('a\nb\nc\nd\n')).toContain(
    `${earlier}\n\n- [line] 3 w1 → p1 (reject: ${reason})\n\nThe rungs and walks`,
  );
  const carried = await recordOf(repository, 'finding.ts');
  expect(carried?.history).toEqual([rejected]);
  expect(carried?.findings.map(({ verdict }) => verdict)).toEqual([
    undefined,
    undefined,
    undefined,
  ]);

  // thirty in history and one judged since: the oldest drops
  const HISTORY = 30;
  const history = Array.from({ length: HISTORY }, (_unused, at) => ({
    ...rejected,
    proposal: `h${at}`,
    what: `h${at}`,
  }));
  await Bun.write(recordFile(repository, 'finding.ts'), JSON.stringify({ ...carried, history }));
  await invoke(env, [repository, '--verdict', 'finding.ts', '1', 'reject', 'again'], { skill });
  const capped = await walk('a\n');
  expect(capped).not.toContain('- [line] 3 h0 → h0');
  expect(capped).toContain(`- [line] 3 h1 → h1 (reject: ${reason})\n`);
  expect(capped).toContain('- [line] 3 w1 → p1 (reject: again)\n\nThe rungs');
  const full = await recordOf(repository, 'finding.ts');
  expect(full?.history).toHaveLength(HISTORY);

  const fs = process.getBuiltinModule('node:fs/promises');
  await fs.rm(`${repository}/finding.ts`);
  await invoke(env, [repository, '--jobs', SEQUENTIAL], { skill });
  expect(await recordFile(repository, 'finding.ts').exists()).toBe(true);
});

test('a failed or malformed walk is stored as an error, reported, and walked again only by the next run', async () => {
  const { env, repository } = await rig({
    'astray.ts': 'a\n',
    'bad.ts': 'b\n',
    'fail.ts': 'f\n',
    'ok.ts': 'o\n',
    'prose.ts': 'p\n',
    'shaped.ts': 's\n',
    'wrong.ts': 'w\n',
  });
  const first = await invoke(env, [repository, '--walker', 'pi', '--jobs', JOBS]);
  expect(first.code).toBe(1);
  const lines = first.stderr
    .trim()
    .split('\n')
    .toSorted((left, right) => left.localeCompare(right, 'en'));
  expect(lines).toHaveLength(ERRORS);
  const [astray, bad, fail, prose, shaped, wrong] = lines;
  // `structure` is a deepening's focus, never a plain walk's rung
  expect(shaped).toStartWith(
    'line-walk: shaped.ts: malformed walk (findings.0.rung: Expected Rung: ',
  );
  expect(astray).toStartWith(
    `line-walk: astray.ts: malformed walk (findings.0.rung: Expected Rung: ${FILE_RUNGS.replaceAll(', ', ' | ')}, received "stack"): `,
  );
  expect(bad).toStartWith('line-walk: bad.ts: malformed walk (findings.0.line: ');
  expect(fail).toBe('line-walk: fail.ts: pi exited 3: fake: asked to fail');
  expect(prose).toStartWith('line-walk: prose.ts: malformed walk (');
  expect(prose).toEndWith('): Looks fine to me.');
  expect(wrong).toStartWith(
    'line-walk: wrong.ts: malformed walk (unit: Expected Unit: wrong.ts, received "elsewhere"): ',
  );
  expect(first.stdout).toContain('file fail.ts error\n');
  expect(first.stdout).toContain(
    `fixed point after 2 passes: ${WALKS.length + ERROR_UNITS} walked, ${ERRORS} errors`,
  );
  const failed = await recordOf(repository, 'fail.ts');
  expect(failed).toMatchObject({ findings: [] });
  expect(JSON.stringify(failed)).toContain('asked to fail');

  const second = await invoke(env, [repository, '--walker', 'pi', '--jobs', JOBS]);
  expect(second.code).toBe(1);
  expect(second.stdout.match(/ error$/gmu)).toHaveLength(ERRORS);
  expect(second.stdout).toContain(`fixed point after 2 passes: ${ERRORS} walked, ${ERRORS} errors`);
});

test('opus, the default walker: an envelope that does not parse or reports an error is a walk error; its result is held to the contract', async () => {
  const { env, repository, root } = await rig({
    'erring.ts': 'e\n',
    'fail.ts': 'f\n',
    'finding.ts': 'a\nb\nc\n',
    'prose.ts': 'p\n',
    'raw.ts': 'r\n',
  });
  // opus takes no thinking level: its argv is the same with --breadth
  const walked = await invoke(env, [repository, '--jobs', JOBS, '--breadth', 'high']);
  expect(walked.code).toBe(1);
  const [erring, fail, prose, raw] = walked.stderr
    .trim()
    .split('\n')
    .toSorted((left, right) => left.localeCompare(right, 'en'));
  expect(erring).toBe(
    'line-walk: erring.ts: claude reported an error (is_error true): API Error: overloaded',
  );
  expect(fail).toBe('line-walk: fail.ts: claude exited 3: fake: asked to fail');
  expect(prose).toStartWith('line-walk: prose.ts: malformed walk (');
  expect(prose).toEndWith('): Looks fine to me.');
  expect(raw).toBe('line-walk: raw.ts: claude answered no JSON envelope: Looks fine to me.');
  expect(walked.stdout).toContain(`file finding.ts ${FOUND} findings\n`);
  const [first] = await calls(root);
  expect(first?.argv.slice(0, -1)).toEqual(PREFIXES.opus);
});

/**
fake-omlx.ts's log for the rig at `state`: its start record, then its chats and `term`
*/
const omlxCalls = async (state: string): Promise<unknown[]> => {
  const file = Bun.file(`${state}/base/calls`);
  const text = (await file.exists()) ? await file.text() : '';
  return text
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line): unknown => JSON.parse(line));
};

test("install.ts is safe to rerun: the key kept, a stale model unlinked, oMLX's own settings kept; it refuses missing weights or an empty roster, and fails loudly on a tool", async () => {
  const { env, root, state } = await rig({ 'a.ts': 'a\n' });
  const fs = process.getBuiltinModule('node:fs');
  const [incumbent] = ROSTER;
  const key = await Bun.file(`${state}/key`).text();
  expect(key).toMatch(/^[\da-f]{64}\n$/u);
  for (const name of ['key', 'pins', 'base/settings.json']) {
    expect(fs.statSync(`${state}/${name}`).mode.toString(OCTAL).slice(-PERMISSIONS)).toBe('600');
  }
  expect(fs.readlinkSync(`${state}/models/${incumbent.id}`)).toBe(
    snapshotOf(`${root}/hub`, incumbent),
  );
  expect(fs.readlinkSync(`${state}/bin/node`)).toBe(process.execPath);
  await Bun.write(`${state}/base/settings.json`, JSON.stringify({ own: 1, server: { port: 1 } }));
  fs.symlinkSync('/nowhere', `${state}/models/stale`);
  const again = await installed(env);
  expect(again.code).toBe(0);
  expect(again.stdout).toEndWith(`next: bun ${SKILL}/walk.ts <repo> --walker pi\n`);
  expect(await Bun.file(`${state}/key`).text()).toBe(key);
  expect(fs.readdirSync(`${state}/models`)).toEqual([incumbent.id]);
  expect(await Bun.file(`${state}/base/settings.json`).json()).toEqual({
    idle_timeout: { idle_timeout_seconds: IDLE_SECONDS },
    own: 1,
    server: { cors_origins: [], port: 1 },
  });

  const { repo, revision } = incumbent;
  expect(await installed({ ...env, HF_HUB_CACHE: `${root}/empty` })).toEqual({
    code: 1,
    stderr: `line-walk: no weights at ${snapshotOf(`${root}/empty`, incumbent)}: hf download ${repo} --revision ${revision}\n`,
    stdout: '',
  });
  // pi's directory gone, so npm runs again; a failing npm leaves no pi directory, and a rerun converges
  fs.rmSync(`${state}/pi`, { force: true, recursive: true });
  expect(await rejectionOf(installed({ ...env, LW_FAIL: 'npm' }))).toMatch(
    /npm ci --prefix \S+ --no-audit --no-fund exited 3: npm: asked to fail/u,
  );
  const [part = '', ...others] = fs.readdirSync(`${state}/pi`);
  expect([part.endsWith('.part'), others]).toEqual([true, []]);
  const converged = await installed(env);
  expect(converged.code).toBe(0);
  const empty = `${root}/empty-skill`;
  await Bun.write(`${empty}/local/roster.json`, '[]');
  expect(await rejectionOf(installed(env, empty))).toBe(
    `Error: ${empty}/local/roster.json lists no model`,
  );
  // the entry: one bannered line and exit 1 on a throw
  const failed = Bun.spawn([process.execPath, INSTALL], {
    env: { ...env, LW_FAIL: 'uv' },
    stderr: 'pipe',
  });
  const [code, stderr] = await Promise.all([failed.exited, failed.stderr.text()]);
  expect(code).toBe(1);
  expect(stderr).toMatch(
    /^line-walk install: Error: uv sync --locked .+ exited 3: uv: asked to fail\n$/u,
  );
});

test('a pi run serves its own oMLX: refused until installed from these pins; the key by environment; warmed, then TERMed when the run ends, its agent directory gone', async () => {
  const { env, repository, root, state } = await rig({ 'a.ts': 'a\n' });
  const os = process.getBuiltinModule('node:os');
  const fs = process.getBuiltinModule('node:fs');
  const walked = await invoke(env, [repository, 'a.ts', '--walker', 'pi', '--jobs', JOBS]);
  expect(walked).toMatchObject({ code: 0, stderr: '' });
  const [started, ...rest] = await omlxCalls(state);
  const startShape = object('Start', { argv: list(string()), home: string(), isKeyed: boolean() });
  const { argv, home, isKeyed } = parse(started, startShape);
  const at = (flag: string): string => argv[argv.indexOf(flag) + 1] ?? '';
  expect(argv).toEqual([
    'serve',
    '--model-dir',
    `${state}/models`,
    '--no-hf-cache',
    '--base-path',
    `${state}/base`,
    '--host',
    '127.0.0.1',
    '--port',
    at('--port'),
    '--headless',
    '--memory-guard-gb',
    at('--memory-guard-gb'),
    '--paged-ssd-cache-max-size',
    '20GB',
  ]);
  const guard = Number(at('--memory-guard-gb'));
  expect(Number.isSafeInteger(guard) && guard > 0 && guard < os.totalmem() / GIB).toBe(true);
  expect([home, isKeyed]).toEqual([`${state}/home`, true]);
  const key = await Bun.file(`${state}/key`).text();
  expect(argv.join(' ')).not.toContain(key.trim());
  // the warm's one token, a chat per walk at the roster's output cap, then the drain
  const made = await calls(root);
  const chats = made.map(() => `chat ${ROSTER[0].maxTokens}`);
  expect(rest).toEqual(['chat 1', ...chats, 'term']);
  expect(fs.readdirSync(`${root}/tmp`)).toEqual([]);

  await Bun.write(`${state}/pins`, 'stale');
  expect(await invoke(env, [repository, '--walker', 'pi'])).toEqual({
    code: 1,
    stderr: `line-walk: ${state} is not installed from ${SKILL}/local: run bun ${SKILL}/install.ts\n`,
    stdout: '',
  });
  expect(await omlxCalls(state)).toHaveLength(rest.length + 1);
});

test('a pi run fails loudly, never retrying, when its oMLX exits before it starts, does not start, answers health or the warm other than 200 (the memory guard named), or dies mid-run', async () => {
  const { env, repository, root, state } = await rig({ 'a.ts': 'a\n', 'b.ts': 'b\n' });
  const walk = async (mode: string, signal?: AbortSignal): Promise<Run> => {
    await Bun.write(`${state}/base/mode`, mode);
    return invoke(env, [repository, '--walker', 'pi', '--jobs', SEQUENTIAL], { signal });
  };
  expect(await walk('crash')).toEqual({
    code: 1,
    stderr: 'line-walk: oMLX exited 5 before it started: boom\n',
    stdout: '',
  });
  expect(await walk('sick')).toEqual({
    code: 1,
    stderr: 'line-walk: oMLX answered its health with 503: {}\n',
    stdout: '',
  });
  expect(await walk('refuse')).toEqual({
    code: 1,
    stderr: `line-walk: oMLX's memory guard refused ${ROSTER[0].id} (507): another model holds the memory, rift's perhaps; free it, then walk again\n`,
    stdout: '',
  });
  // one warm a run, never a second
  const logged = await omlxCalls(state);
  expect(logged.filter((line) => line === 'chat 1')).toHaveLength(1);
  expect(await Bun.file(`${root}/calls`).exists()).toBe(false);

  const stop = new AbortController();
  const { watch } = process.getBuiltinModule('node:fs');
  {
    using watching = new DisposableStack();
    // the mute oMLX's start record: it is running, and will never say it started
    const watcher = watch(`${state}/base`, (_event, name) => {
      if (name === 'calls') {
        stop.abort();
      }
    });
    watching.defer(() => {
      watcher.close();
    });
    const mute = await walk('mute', stop.signal);
    expect(mute.code).toBe(1);
    expect(mute.stderr).toStartWith('line-walk: oMLX did not start in 120 s, or the run aborted: ');
  }
  // a run aborted before it began waits for no start
  const early = await walk('mute', AbortSignal.abort());
  expect(early.stderr).toStartWith('line-walk: oMLX did not start in 120 s, or the run aborted: ');
  const died = await walk('die');
  expect(died.code).toBe(1);
  expect(died.stderr).toContain('line-walk: oMLX exited 9 mid-run: ');
});

test("walk.ts killed mid pi run: its oMLX's watchdog reads the driver's death and TERMs it", async () => {
  const { env, repository, state } = await rig({ 'a.ts': 'a\n' });
  const term = stream();
  const { watch } = process.getBuiltinModule('node:fs');
  using watching = new DisposableStack();
  const watcher = watch(`${state}/base`, () => {
    void omlxCalls(state).then((lines) => {
      term.write(lines.includes('term') ? 'term' : '');
    });
  });
  watching.defer(() => {
    watcher.close();
  });
  const argv = [ENTRY, repository, '--walker', 'pi', '--forever', '--jobs', SEQUENTIAL];
  const child = Bun.spawn([process.execPath, ...argv], { env, stdout: 'pipe' });
  const out = stream();
  const decoder = new TextDecoder();
  const reading = child.stdout.pipeTo(
    new WritableStream({
      write: (chunk): void => {
        out.write(decoder.decode(chunk));
      },
    }),
  );
  // a walk done: oMLX is serving
  await out.until((text) => text.includes(' findings'));
  child.kill('SIGKILL');
  await Promise.all([reading, child.exited, term.until((text) => text.includes('term'))]);
  const logged = await omlxCalls(state);
  expect(logged.at(-1)).toBe('term');
});

test('--jobs defaults to the walker: opus 8, pi 2; an explicit --jobs wins', () => {
  expect([
    jobsOf(),
    jobsOf('--walker', 'opus'),
    jobsOf('--walker', 'pi'),
    jobsOf('--walker', 'pi', '--jobs', JOBS),
  ]).toEqual([OPUS_JOBS, OPUS_JOBS, PI_JOBS, Number(JOBS)]);
});

test('a walk past its timeout is killed and stored as an error', async () => {
  const { env, repository } = await rig({ 'hang.ts': 'h\n' });
  const hung = await invoke(env, [repository, 'hang.ts', '--timeout', '1', '--jobs', JOBS]);
  expect(hung.code).toBe(1);
  expect(hung.stderr).toStartWith('line-walk: hang.ts: claude ended by SIGTERM (timeout 1 s)');
  expect(hung.stdout).toContain('walk stack:hang.ts 1 findings');
  expect(hung.stdout).not.toContain('directory');
});

test('an abort kills the walk in flight, and a --forever run ends on a signal aborted before it began', async () => {
  const { env, repository, root } = await rig({ 'hang.ts': 'h\n' });
  const stop = new AbortController();
  const { watch } = process.getBuiltinModule('node:fs');
  {
    using watching = new DisposableStack();
    // the first call appended is hang.ts's, its child then running
    const watcher = watch(root, (_event, name) => {
      if (name === 'calls') {
        stop.abort();
      }
    });
    watching.defer(() => {
      watcher.close();
    });
    const argv = [repository, 'hang.ts', '--forever', '--walker', 'pi', '--jobs', SEQUENTIAL];
    const aborted = await invoke(env, argv, { signal: stop.signal });
    expect(aborted.code).toBe(1);
    expect(aborted.stderr).toStartWith('line-walk: hang.ts: pi ended by SIGTERM (the run aborted)');
  }
  const early = await invoke(env, [repository, 'hang.ts', '--forever'], {
    signal: AbortSignal.abort(),
  });
  expect(early.code).toBe(1);
});

test("a live walker's claim is skipped, a dead one's taken over, an unreadable one reported; a verdict waits", async () => {
  const { env, repository } = await rig({ 'dead.ts': 'd\n', 'live.ts': 'l\n', 'odd.ts': 'o\n' });
  // killed when the test ends, passed or failed
  await using live = Bun.spawn(['cat'], { stdin: 'pipe' });
  const dead = Bun.spawn(['true']);
  await dead.exited;
  const claims = `${repository}/.git/line-walk/claims`;
  await Bun.write(`${claims}/${sha256('live.ts')}`, String(live.pid));
  await Bun.write(`${claims}/${sha256('dead.ts')}`, String(dead.pid));
  await Bun.write(`${claims}/${sha256('odd.ts')}/x`, '');
  const walked = await invoke(env, [repository, 'dead.ts', 'live.ts', 'odd.ts', '--jobs', JOBS]);
  expect(walked.code).toBe(1);
  expect(walked.stdout).toContain('file dead.ts 0 findings');
  expect(walked.stdout).not.toContain('file live.ts');
  expect(walked.stderr).toStartWith('line-walk: odd.ts: ');
  expect(await claimsIn(repository)).toEqual([sha256('live.ts')]);
  const held = await invoke(env, [repository, '--verdict', 'live.ts', '1', 'accept', 'r']);
  expect(held).toEqual({
    code: 1,
    stderr: 'line-walk: live.ts is being walked; judge it after\n',
    stdout: '',
  });
});

test('refuses bad argv with the usage, a SKILL.md without its ladder, a non-repository, a hung git, a scope outside it', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const usages = [
    [],
    ['--bogus'],
    [repository, '--jobs', '0'],
    [repository, '--timeout', 'soon'],
    [repository, '--report', 'extra'],
    [repository, '--report', '--verdict'],
    [repository, '--report', '--forever'],
    [repository, '--report', '--walker', 'opus'],
    [repository, '--walker', 'gpt'],
    [repository, '--breadth', 'deep'],
    [repository, '--depth', 'high'],
    [repository, '--report', '--depth', 'high'],
    [repository, '--verdict', 'a.ts', '1', 'accept'],
    [repository, '--verdict', 'a.ts', 'x', 'accept', 'r'],
    [repository, '--verdict', 'a.ts', '1', 'maybe', 'r'],
    [repository, '--verdict', 'a.ts', '1', 'accept', 'r', '--jobs', '2'],
  ];
  const refused = await Promise.all(usages.map(async (argv) => invoke(env, argv)));
  for (const { code, stderr } of refused) {
    expect(code).toBe(2);
    expect(stderr).toContain('usage: walk.ts <repo>');
  }
  expect(refused[1]?.stderr).toStartWith("line-walk: Unknown option '--bogus'.");
  expect(refused.find(({ stderr }) => stderr.includes('--walker takes'))?.stderr).toStartWith(
    'line-walk: --walker takes opus or pi, not gpt\n',
  );
  expect(refused.find(({ stderr }) => stderr.includes('take off'))?.stderr).toStartWith(
    'line-walk: --breadth and --depth take off, minimal, low, medium, high, xhigh, max, not deep\n',
  );
  expect(refused.find(({ stderr }) => stderr.includes('--depth is'))?.stderr).toStartWith(
    'line-walk: --depth is the deepening --forever runs; give it with --forever\n',
  );
  const plain = await invoke(env, [root]);
  expect(plain.code).toBe(1);
  expect(plain.stderr).toContain('not a git repository');
  await Bun.write(`${root}/hung/git`, '#!/bin/sh\nexec sleep 60\n');
  await Bun.$`chmod 755 ${root}/hung/git`;
  const hung = await invoke({ ...env, PATH: `${root}/hung:/usr/bin:/bin` }, [
    repository,
    '--timeout',
    '1',
  ]);
  expect(hung).toEqual({
    code: 1,
    stderr: `line-walk: ${repository}: ended by SIGTERM (timeout 1 s)\n`,
    stdout: '',
  });
  const outside = await invoke(env, [repository, '../elsewhere']);
  expect(outside).toEqual({
    code: 1,
    stderr: `line-walk: ../elsewhere is outside ${repository}\n`,
    stdout: '',
  });
  // no section, and a section with its rungs table alone
  const ladders = ['# no ladder\n', '## The ladder\n\n| rung |\n| --- |\n| line |\n'];
  const bare = await Promise.all(
    ladders.map(async (text, at) => {
      const skill = `${root}/skill${at}`;
      await Bun.write(`${skill}/SKILL.md`, text);
      return { run: await invoke(env, [repository], { skill }), skill };
    }),
  );
  for (const { run: refusal, skill } of bare) {
    expect(refusal).toEqual({
      code: 1,
      stderr: `line-walk: ${skill}/SKILL.md has no "## The ladder" section with its rungs and walks tables\n`,
      stdout: '',
    });
  }
});

test('a missing walker is an error per unit, and --passes bounds a run short of its fixed point', async () => {
  const { env, repository } = await rig({ 'a.ts': 'a\n' });
  const missing = await invoke({ ...env, PATH: '/usr/bin:/bin' }, [repository, 'a.ts']);
  expect(missing.code).toBe(1);
  expect(missing.stderr).toContain('line-walk: a.ts: Error: Executable not found');
  const bounded = await invoke(env, [repository, '--passes', '1', '--jobs', JOBS]);
  expect(bounded).toMatchObject({
    code: 1,
    stderr: 'line-walk: no fixed point after 1 pass: raise --passes, or stop what keeps changing\n',
  });
});

test('--forever deepens past the fixed point, oldest unit first, one focus at a time with its earlier proposals and the depth level; idles, then a change reopens the foci', async () => {
  const { env, repository, root } = await rig({
    'finding.ts': 'a\nb\nc\n',
    'shallow.ts': 's\n',
  });
  const skill = await shortSkill(root);
  const flags = ['--walker', 'pi', '--jobs', SEQUENTIAL, '--breadth', 'low'];
  // finding.ts's walks after its change: the plain walk, then its two rungs and structure
  const FOCI_AFTER = 4;
  await invoke(env, [repository, ...flags], { skill });
  await invoke(env, [repository, '--verdict', 'finding.ts', '1', 'accept', 'fewer tokens'], {
    skill,
  });
  // a record written before the write count, finding.ts's as an older ledger holds it, reads as the oldest
  const plain = await recordOf(repository, 'finding.ts');
  await Bun.write(
    recordFile(repository, 'finding.ts'),
    JSON.stringify({ ...plain, written: undefined }),
  );
  const [stdout, stderr] = [stream(), stream()];
  const stop = new AbortController();
  const running = run([repository, ...flags, '--forever', '--depth', 'high'], {
    env,
    signal: stop.signal,
    skill,
    stderr: banner(stderr),
    stdout: stdout.write,
  });
  const whileRunning = async (): Promise<void> => {
    await stdout.until((text) => text.includes('idle'));
    expect(stdout.text()).toBe(
      [
        'fixed point after 1 pass: 0 walked, 0 errors',
        'file finding.ts [line] 1 findings',
        'file finding.ts [file] 1 findings',
        'file finding.ts [structure] 1 findings',
        'file shallow.ts [line] error',
        'file shallow.ts [file] error',
        'file shallow.ts [structure] error',
        'directory . [directory] 0 findings',
        'directory . [structure] 0 findings',
        'walk stack:. [stack] 1 findings',
        'idle: nothing left to deepen',
        '',
      ].join('\n'),
    );
    expect(stderr.text()).toContain('line-walk: shallow.ts [line]: pi exited 3: fake: too deep\n');
    const made = await calls(root);
    // the first run's four plain walks at the breadth level, every deepening at the depth level
    const PLAIN_CALLS = 4;
    for (const [at, { argv }] of made.entries()) {
      expect(argv.slice(PREFIXES.pi.length, -1)).toEqual([
        '--thinking',
        at < PLAIN_CALLS ? 'low' : 'high',
      ]);
    }
    const prompts = made.map(({ argv }) => argv.at(-1) ?? '');
    const structure = prompts.find((prompt) =>
      prompt.includes('Unit: finding.ts (file)\n\nWalk only this: structure.'),
    );
    expect(structure).toContain(
      [
        "This unit's earlier proposals, open or judged; propose none of them again:",
        '',
        '- [line] 3 w1 → p1 (accept: fewer tokens)',
        '- [file] w2 → p2 (open)',
        '- [line] 6 w4 → p4 (open)',
        '- [line] wline → pline (open)',
        '- [file] wfile → pfile (open)',
        '',
      ].join('\n'),
    );
    expect(
      prompts.find((prompt) => prompt.includes('Unit: shallow.ts (file)\n\nWalk only this: line.')),
    ).toContain('propose none of them again:\n\n- none\n');

    const report = await invoke(env, [repository, '--report'], { skill });
    expect(report.stdout).toBe(
      [
        'proposals 7 · 2 units',
        'stack:. #1 [stack] w3 → p3 (y3)',
        'stack:. #2 [stack] w3 → p3 (y3)',
        'finding.ts #6 [structure] wstructure → pstructure (ystructure)',
        'finding.ts #2 [file] w2 → p2 (y2)',
        'finding.ts #5 [file] wfile → pfile (yfile)',
        'finding.ts #3 [line] 6 w4 → p4 (y4)',
        'finding.ts #4 [line] wline → pline (yline)',
        'next: walk.ts <repo> --verdict <unit> <n> accept|reject "<reason>"',
        '',
      ].join('\n'),
    );
    // two foci written at one count, as two walkers of a fleet can, number by focus name
    const state = `${repository}/.git/line-walk`;
    const [line, file] = await Promise.all([
      load(state, 'finding.ts', 'line'),
      load(state, 'finding.ts', 'file'),
    ]);
    await Bun.write(
      recordFile(repository, 'finding.ts\0file'),
      JSON.stringify({ ...file, written: line?.written }),
    );
    const tied = await invoke(env, [repository, '--report'], { skill });
    expect(tied.stdout).toContain('finding.ts #4 [file] wfile');
    expect(tied.stdout).toContain('finding.ts #5 [line] wline');
    const judged = await invoke(
      env,
      [repository, '--verdict', 'finding.ts', '6', 'reject', 'moot'],
      {
        skill,
      },
    );
    expect(judged.stdout).toBe('finding.ts #6 reject\n');
    expect(await load(`${repository}/.git/line-walk`, 'finding.ts', 'structure')).toMatchObject({
      findings: [{ reason: 'moot', rung: 'structure', verdict: 'reject' }],
      focus: 'structure',
    });

    await Bun.write(`${repository}/finding.ts`, 'changed\n');
    await stdout.until((text) => count(text, 'idle') === 2);
    const after = stdout.text();
    expect(count(after, 'file finding.ts [structure] 1 findings')).toBe(2);
    expect(count(after, 'walk stack:. [stack] 1 findings')).toBe(2);
    expect(count(after, 'file shallow.ts [line]')).toBe(1);
    // the plain re-walk and each deepening after the change are briefed with the judged history, a focus's included
    const remade = await calls(root);
    const rewalks = remade
      .map(({ argv }) => argv.at(-1) ?? '')
      .filter((prompt) => prompt.includes('Unit: finding.ts (file)'))
      .slice(-FOCI_AFTER);
    for (const prompt of rewalks) {
      expect(prompt).toContain('- [line] 3 w1 → p1 (accept: fewer tokens)');
      expect(prompt).toContain('- [structure] wstructure → pstructure (reject: moot)');
    }
  };
  try {
    await whileRunning();
  } finally {
    stop.abort();
  }
  expect(await running).toBe(0);
});

test('--forever holds no history: as many promises live at its last deepening round as at an early one', async () => {
  const FILES = 12;
  const { env, repository, root } = await rig(
    Object.fromEntries(Array.from({ length: FILES }, (_unused, at) => [`f${at}.ts`, `${at}\n`])),
  );
  const skill = await shortSkill(root);
  const { heapStats } = await import('bun:jsc');
  // the rounds sampled, each told by its one deepening line: an early one, and the last, after each file's foci (its
  // two rungs and structure), the directory's two and the walk's one
  const EARLY = 5;
  const FOCI = 3;
  const LAST = FILES * FOCI + FOCI;
  // JSC's collector scans the stack conservatively, so a stale pointer can keep a dead promise alive at either sample;
  // a held history would add one a round, 34 here ⁅measured 2026-12-19 · 81 → 115 with each round awaiting the next;
  // 77 → 76 without it, under the gate⁆
  const STACK_NOISE = 2;
  const seen = { rounds: 0, samples: new Map<number, number>() };
  const [stdout, stderr] = [stream(), stream()];
  const stop = new AbortController();
  const running = run([repository, '--forever', '--walker', 'pi', '--jobs', SEQUENTIAL], {
    env,
    signal: stop.signal,
    skill,
    stderr: banner(stderr),
    stdout: (text) => {
      const isDeepened = text.includes(' [');
      seen.rounds += Number(isDeepened);
      if (isDeepened && (seen.rounds === EARLY || seen.rounds === LAST)) {
        Bun.gc(true);
        seen.samples.set(seen.rounds, heapStats().objectTypeCounts['Promise'] ?? 0);
      }
      stdout.write(text);
    },
  });
  await stdout.until((text) => text.includes('idle'));
  stop.abort();
  expect(await running).toBe(0);
  expect(seen.rounds).toBe(LAST);
  const [early = 0, late = Infinity] = [seen.samples.get(EARLY), seen.samples.get(LAST)];
  expect(late).toBeLessThanOrEqual(early + STACK_NOISE);
});

test("--forever re-walks a changed file, reports a failed round, keeps an erring summary's code through a quiet round, and ends on its signal", async () => {
  const { env, repository } = await rig({ 'a.ts': 'a\n', 'fail.ts': 'f\n' });
  const [stdout, stderr, forgotten] = [stream(), stream(), stream()];
  const stop = new AbortController();
  const orphan = { digest: 'd', findings: [], unit: 'gone.ts' };
  // the ledger's units watched before the run starts: on macOS, a watch begun mid-run beside the run's recursive one
  // lost the untracked file's event, so the quiet round never came ⁅measured 2026-12-19 · 3 of 15 runs hung with the
  // watch begun mid-run, 0 of 50 with it begun first⁆
  const look = { isArmed: false };
  const fs = process.getBuiltinModule('node:fs');
  fs.mkdirSync(`${repository}/.git/line-walk/units`, { recursive: true });
  using watching = new DisposableStack();
  const watcher = fs.watch(`${repository}/.git/line-walk/units`, () => {
    // a BunFile caches its existence, so each look takes a fresh one
    void recordFile(repository, orphan.unit)
      .exists()
      .then((isThere) => {
        forgotten.write(!isThere && look.isArmed ? 'gone' : '');
      });
  });
  watching.defer(() => {
    watcher.close();
  });
  const running = run([repository, '--forever', '--jobs', JOBS], {
    env,
    signal: stop.signal,
    skill: SKILL,
    stderr: banner(stderr),
    stdout: stdout.write,
  });
  // the rounds that print one: the first, the change's, the change's after the corrupt index's (which prints none)
  const SUMMARIES = 3;
  try {
    await stdout.until((text) => text.includes('fixed point'));
    expect(stdout.text()).toEndWith(', 1 errors\n');
    await Bun.write(`${repository}/.git/noise`, 'ignored\n');
    await Bun.write(`${repository}/a.ts`, 'changed\n');
    await stdout.until((text) => count(text, 'fixed point') === 2);
    expect(count(stdout.text(), 'file a.ts 0 findings')).toBe(2);
    const index = await Bun.file(`${repository}/.git/index`).bytes();
    await Bun.write(`${repository}/.git/index`, 'corrupt');
    await Bun.write(`${repository}/a.ts`, 'again\n');
    await stderr.until((text) => text.includes('line-walk: Error: git ls-files: '));
    await Bun.write(`${repository}/.git/index`, index);
    await Bun.write(`${repository}/fail.ts`, 'failing\n');
    await stdout.until((text) => count(text, 'fixed point') === SUMMARIES);
    expect(stdout.text()).toEndWith(', 1 errors\n');
    // an untracked file walks nothing: a quiet round, seen in flight by the open record of a unit outside the tree
    // that it forgets
    await Bun.write(recordFile(repository, orphan.unit), JSON.stringify(orphan));
    look.isArmed = true;
    await Bun.write(`${repository}/untracked.txt`, 'u\n');
    await forgotten.until((text) => text !== '');
  } finally {
    stop.abort();
  }
  expect(await running).toBe(1);
});

test('walk.ts runs as a process: safe to kill mid deepening, and a throw no mode caught is one bannered line', async () => {
  const { env, repository } = await rig({ 'a.ts': 'a\n' });
  // --forever in-process until it idles, then its signal
  const untilIdle = async (): Promise<Run> => {
    const [stdout, stderr] = [stream(), stream()];
    const stop = new AbortController();
    const running = run([repository, '--forever', '--jobs', JOBS], {
      env,
      signal: stop.signal,
      skill: SKILL,
      stderr: banner(stderr),
      stdout: stdout.write,
    });
    await stdout.until((text) => text.includes('idle'));
    stop.abort();
    return { code: await running, stderr: stderr.text(), stdout: stdout.text() };
  };
  const child = Bun.spawn([process.execPath, ENTRY, repository, '--forever', '--jobs', JOBS], {
    env,
    stdout: 'pipe',
  });
  try {
    const out = stream();
    const decoder = new TextDecoder();
    const reading = (async (): Promise<void> => {
      for await (const chunk of child.stdout) {
        out.write(decoder.decode(chunk));
      }
    })();
    // the first focus walked, others still in flight under their claims
    await out.until((text) => text.includes(' ['));
    child.kill('SIGKILL');
    await reading;
  } finally {
    child.kill('SIGKILL');
    await child.exited;
  }
  const resumed = await untilIdle();
  expect(resumed).toMatchObject({ code: 0, stderr: '' });
  expect(await claimsIn(repository)).toEqual([]);
  const records = await Promise.all(
    [...FILE_RUNGS.split(', '), 'structure'].map(async (focus) =>
      load(`${repository}/.git/line-walk`, 'a.ts', focus),
    ),
  );
  for (const record of records) {
    expect(record?.digest).toBe(sha256('a\n'));
  }
  expect(await untilIdle()).toEqual({
    code: 0,
    stderr: '',
    stdout: 'fixed point after 1 pass: 0 walked, 0 errors\nidle: nothing left to deepen\n',
  });
  const rerun = await invoke(env, [repository]);
  expect(rerun.stdout).toBe('fixed point after 1 pass: 0 walked, 0 errors\n');

  await Bun.write(`${repository}/.git/line-walk/units/${sha256('torn')}.json`, '{');
  const torn = Bun.spawn([process.execPath, ENTRY, repository, '--report'], {
    env,
    stderr: 'pipe',
  });
  const [code, stderr] = await Promise.all([torn.exited, torn.stderr.text()]);
  expect(code).toBe(1);
  expect(stderr).toMatch(/^line-walk: SyntaxError: [^\n]+\n$/u);
});
