// End-to-end checks on the walker against a scratch HOME and Git repository: fake.ts stands in for `cortex` on a
// scratch PATH. The driver runs in-process through `run`, its argv and io, so coverage reaches it; walk.ts, its entry,
// runs as a process: killed mid --forever, then on a corrupt ledger.
import { expect, test } from 'bun:test';
import { list, object, parse, string } from 'verax';
import { ladderOf } from './ladder';
import { type UnitRecord, load, sha256 } from './ledger';
import { run } from './run';
import type { Environment } from './units';

const ENTRY = `${import.meta.dir}/walk.ts`;
const FAKE = `${import.meta.dir}/fake.ts`;
const SKILL = import.meta.dir;
const SKILL_TEXT = await Bun.file(`${SKILL}/SKILL.md`).text();
const { walks: WALKS = [] } = ladderOf(SKILL_TEXT) ?? {};
const FILE_RUNGS = 'expression, line, block, function, type, file';
// a NUL early makes it binary
const BINARY = Buffer.from('PNG\0data');
// a `finding` file's three findings, its line findings at lines 3 and 6
const FOUND = 3;
const LINE = 3;
const LATER_LINE = 6;
// units beyond the walks: three files and three directories in the first test, four changed by its edit, six files
// and the top in the error test
const FIRST_UNITS = 6;
const CHANGED_UNITS = 4;
const ERROR_UNITS = 7;
const ERRORS = 5;
const JOBS = '4';
// a test asserting the order of the calls walks one unit at a time, so they append in order; the rest spend JOBS
const SEQUENTIAL = '1';
const callShape = object('call', { argv: list(string()), cwd: string() });
type Stream = {
  text: () => string;
  until: (isDone: (text: string) => boolean) => Promise<void>;
  write: (text: string) => void;
};
type Run = { code: number; stderr: string; stdout: string };
type Rig = { env: Environment; repository: string; root: string };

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
a scratch HOME with the cortex stub on its bin/ and a committed repository at repo/ holding `files`; `env` is HOME
and a PATH finding the stub
*/
const rig = async (files: Record<string, string | Uint8Array>): Promise<Rig> => {
  const fs = process.getBuiltinModule('node:fs');
  const made = await Bun.$`mktemp -d`.text();
  const root = fs.realpathSync(made.trim());
  await Bun.write(`${root}/bin/cortex`, `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" "$@"\n`);
  await Bun.$`chmod 755 ${root}/bin/cortex`;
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
  return { env: { HOME: root, PATH: `${root}/bin:/usr/bin:/bin` }, repository, root };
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
const walkLines = (scope: string): string[] =>
  WALKS.map((walk) => `walk ${walk}:${scope} ${Number(walk === 'stack')} findings`);

test('walks files, directories deepest first, then the walks; a rerun walks nothing; a change re-walks its ancestors', async () => {
  const { env, repository, root } = await rig({
    'README.md': '# r\n',
    'logo.bin': BINARY,
    'src/finding.ts': 'a\nb\nc\n',
    'src/lib/plain.ts': 'plain\n',
  });
  const first = await invoke(env, [repository, '--jobs', SEQUENTIAL]);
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
    expect(argv.slice(0, -1)).toEqual([
      'code',
      '-p',
      '--no-session',
      '--no-mcp',
      '--tools',
      'read,grep,find,ls',
    ]);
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
  expect(made.at(-1)?.argv.at(-1)).toContain('Walk only these, in order: ui.');
  expect(await recordOf(repository, 'src/lib/plain.ts')).toEqual({
    digest: sha256('plain\n'),
    findings: [],
    unit: 'src/lib/plain.ts',
  });
  expect(await claimsIn(repository)).toEqual([]);

  const again = await invoke(env, [repository]);
  expect(again.stdout).toBe('fixed point after 1 pass: 0 walked, 0 errors\n');

  await Bun.write(`${repository}/src/lib/plain.ts`, 'plainer\n');
  const changed = await invoke(env, [repository, '--jobs', SEQUENTIAL]);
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
});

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

test('a failed or malformed walk is stored as an error, reported, and walked again only by the next run', async () => {
  const { env, repository } = await rig({
    'astray.ts': 'a\n',
    'bad.ts': 'b\n',
    'fail.ts': 'f\n',
    'ok.ts': 'o\n',
    'prose.ts': 'p\n',
    'wrong.ts': 'w\n',
  });
  const first = await invoke(env, [repository, '--jobs', JOBS]);
  expect(first.code).toBe(1);
  const lines = first.stderr
    .trim()
    .split('\n')
    .toSorted((left, right) => left.localeCompare(right, 'en'));
  expect(lines).toHaveLength(ERRORS);
  const [astray, bad, fail, prose, wrong] = lines;
  expect(astray).toStartWith(
    `line-walk: astray.ts: malformed walk (findings.0.rung: Expected Rung: ${FILE_RUNGS.replaceAll(', ', ' | ')}, received "stack"): `,
  );
  expect(bad).toStartWith('line-walk: bad.ts: malformed walk (findings.0.line: ');
  expect(fail).toBe('line-walk: fail.ts: cortex exited 3: fake: asked to fail');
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

  const second = await invoke(env, [repository, '--jobs', JOBS]);
  expect(second.code).toBe(1);
  expect(second.stdout.match(/ error$/gmu)).toHaveLength(ERRORS);
  expect(second.stdout).toContain(`fixed point after 2 passes: ${ERRORS} walked, ${ERRORS} errors`);
});

test('a walk past its timeout is killed and stored as an error', async () => {
  const { env, repository } = await rig({ 'hang.ts': 'h\n' });
  const hung = await invoke(env, [repository, 'hang.ts', '--timeout', '1', '--jobs', JOBS]);
  expect(hung.code).toBe(1);
  expect(hung.stderr).toStartWith('line-walk: hang.ts: cortex ended by SIGTERM (timeout 1 s)');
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
    const argv = [repository, 'hang.ts', '--forever', '--jobs', SEQUENTIAL];
    const aborted = await invoke(env, argv, { signal: stop.signal });
    expect(aborted.code).toBe(1);
    expect(aborted.stderr).toStartWith(
      'line-walk: hang.ts: cortex ended by SIGTERM (the run aborted)',
    );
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

test('a missing cortex is an error per unit, and --passes bounds a run short of its fixed point', async () => {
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

test("--forever re-walks a changed file, reports a failed round, keeps an erring summary's code through a quiet round, and ends on its signal", async () => {
  const { env, repository } = await rig({ 'a.ts': 'a\n', 'fail.ts': 'f\n' });
  const [stdout, stderr] = [stream(), stream()];
  const stop = new AbortController();
  const running = run([repository, '--forever', '--jobs', JOBS], {
    env,
    signal: stop.signal,
    skill: SKILL,
    stderr: banner(stderr),
    stdout: stdout.write,
  });
  const { watch } = process.getBuiltinModule('node:fs');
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
    const orphan = { digest: 'd', findings: [], unit: 'gone.ts' };
    await Bun.write(recordFile(repository, orphan.unit), JSON.stringify(orphan));
    const forgotten = stream();
    using watching = new DisposableStack();
    const watcher = watch(`${repository}/.git/line-walk/units`, () => {
      // a BunFile caches its existence, so each look takes a fresh one
      void recordFile(repository, orphan.unit)
        .exists()
        .then((isThere) => {
          forgotten.write(isThere ? '' : 'gone');
        });
    });
    watching.defer(() => {
      watcher.close();
    });
    await Bun.write(`${repository}/untracked.txt`, 'u\n');
    await forgotten.until((text) => text !== '');
  } finally {
    stop.abort();
  }
  expect(await running).toBe(1);
});

test('walk.ts runs as a process: safe to kill mid --forever, and a throw no mode caught is one bannered line', async () => {
  const { env, repository } = await rig({ 'a.ts': 'a\n' });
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
    await out.until((text) => text.includes('fixed point'));
    child.kill('SIGKILL');
    await reading;
  } finally {
    child.kill('SIGKILL');
    await child.exited;
  }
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
