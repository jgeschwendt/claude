// End-to-end checks on the walker in the scratch world rig.ts makes: the driver in-process through `run`, so coverage
// reaches it; walk.ts, its entry, run as a process where a signal, a kill or an exit is the point.
import { expect, jest, spyOn, test } from 'bun:test';
import { int, object, parse } from 'verax';
import { WAKE_MS } from './bound';
import { CLEAR_SCREEN, CSI, ESC } from './characters';
import { type Finding, type UnitRecord, load, recordName, save, sha256 } from './ledger';
import {
  PI_FLAGS,
  type Run,
  SKILL,
  banner,
  calls,
  claimsIn,
  count,
  holding,
  invoke,
  recordFile,
  recordOf,
  rejectionOf,
  removed,
  rig,
  settled,
  shortSkill,
  stream,
  takes,
  teller,
  toldOf,
} from './rig';
import { run } from './run';
import { byCodeUnit } from './units';
import { killGroup } from './walker';

const ENTRY = `${SKILL}/walk.ts`;
// the walks of the short ladder (rig.ts's shortSkill) that `invoke` walks unless given a skill: stack
const SHORT_WALKS = 1;
// a NUL early makes it binary
const BINARY = Buffer.from('PNG\0data');
// a `finding` file's three findings, its line findings at lines 3 and 6
const FOUND = 3;
const LINE = 3;
const LATER_LINE = 6;
// units beyond the walks: three files and three directories in the first test, six files and the top in the error test
const FIRST_UNITS = 6;
const ERROR_UNITS = 7;
const ERRORS = 5;
const JOBS = '4';
// a `finding` file's three findings as an answer lists them, the first weighed as its test asks, the rest no fault
const lineFinding = (weight: 'fault' | 'structure'): Finding => ({
  line: LINE,
  proposal: 'p1',
  rung: 'line',
  weight,
  what: 'w1',
  why: 'y1',
  ...(weight === 'fault' && { witness: 'n1' }),
});
const lesser: readonly Finding[] = [
  { proposal: 'p2', rung: 'file', weight: 'structure', what: 'w2', why: 'y2' },
  { line: LATER_LINE, proposal: 'p4', rung: 'line', weight: 'structure', what: 'w4', why: 'y4' },
];
/**
`unit` answered `findings` by the fake walkers from now on
*/
const answering = async (
  root: string,
  unit: string,
  findings: readonly Finding[],
): Promise<unknown> =>
  Bun.write(`${root}/answers.json`, JSON.stringify({ [unit]: JSON.stringify({ findings, unit }) }));
// for the skill's own ladder deepened, a file's six foci
const WIDE_JOBS = '8';
// the first test's third write, one walk at a time: src/lib/plain.ts's, after README.md and src/finding.ts
const PLAIN_WRITTEN = 3;
// a conflicted path's merge stages: base, ours, theirs
const STAGES = 3;
// a test asserting the order of the calls walks one unit at a time, so they append in order; the rest spend JOBS
const SEQUENTIAL = '1';
// each walker's argv before the brief: opus read-only for real, no MCP server, hook, plugin, skill or settings file of the owner's loaded, and in a permission mode that never asks, so a write is denied
const PREFIXES = {
  opus: [
    '-p',
    '--model',
    'opus',
    '--safe-mode',
    '--setting-sources',
    '',
    '--strict-mcp-config',
    '--disable-slash-commands',
    '--permission-mode',
    'dontAsk',
    '--tools',
    'Read,Grep,Glob',
    '--output-format',
    'json',
  ],
  pi: PI_FLAGS,
};
// --report's last line while a proposal is open
const NEXT =
  'next: walk.ts <repo> --verdict <unit> <n>@<id> accept|reject "<reason>" | dup <unit> <m>@<id>';
// the identity prefix --report prints beside a fake finding's number, its hex: its mark names its what and proposal
const IDENTITY_SHOWN = 8;
const idOf = (mark: string, rung: string, line?: number): string =>
  sha256(JSON.stringify([rung, line, `w${mark}`, `p${mark}`])).slice(0, IDENTITY_SHOWN);
// a `finding` file's three findings and the stack walk's one, by their marks
const ID = {
  file: idOf('2', 'file'),
  later: idOf('4', 'line', LATER_LINE),
  line: idOf('1', 'line', LINE),
  stack: idOf('3', 'stack'),
};
// what each walker is given of the rig's environment and GIVEN, and nothing else
const EVERY = ['HOME', 'LANG', 'LC_ALL', 'LOGNAME', 'PATH', 'TMPDIR', 'USER'];
const LOGIN = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_BASE_URL',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CONFIG_DIR',
];
const GIVEN = Object.fromEntries(
  ['LANG', 'LC_ALL', 'LOGNAME', ...LOGIN].map((name) => [name, 'C']),
);
const ENVIRONMENTS = {
  opus: [...LOGIN, ...EVERY],
  pi: [...EVERY, 'OMLX_API_KEY', 'PI_CODING_AGENT_DIR', 'PI_OFFLINE', 'PI_PACKAGE_DIR'].toSorted(
    byCodeUnit,
  ),
};
// what a pass prints, the walks' own lines left out
const unitLines = (stdout: string): string[] =>
  stdout.split('\n').filter((line) => !line.startsWith('walk '));

const TREE = {
  'README.md': '# r\n',
  'logo.bin': BINARY,
  'src/finding.ts': 'a\nb\nc\n',
  'src/lib/plain.ts': 'plain\n',
};
test.each(Object.entries(PREFIXES))(
  '%s walks files, directories deepest first, then the walks; a rerun walks nothing',
  async (walker, prefix) => {
    const { env, repository, root } = await rig(TREE);
    // the order on the short ladder, one walk at a time; the skill's own is ladder.test.ts's
    const skill = await shortSkill(root);
    const flags = ['--walker', walker, '--jobs', SEQUENTIAL];
    const first = await invoke({ ...env, ...GIVEN }, [repository, ...flags], { skill });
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
        'walk stack:. 1 findings',
        `${FIRST_UNITS + 1} walked, 0 errors`,
        `round 1 not settled: ${FOUND + 1} to judge · . · 0 files changed since`,
        '',
      ].join('\n'),
    });
    const made = await calls(root);
    expect(made).toHaveLength(FIRST_UNITS + 1);
    // the rig's other variables (a session's plugin directories, the stubs' knobs, XDG and Hugging Face homes) withheld
    const allowed = ENVIRONMENTS[walker === 'pi' ? 'pi' : 'opus'];
    for (const { argv, cwd, environment } of made) {
      expect(argv.slice(0, -1)).toEqual(prefix);
      expect(environment).toEqual(allowed);
      expect(cwd).toBe(repository);
      expect(argv.at(-1)).not.toContain('{{');
    }
    expect(await recordOf(repository, 'src/lib/plain.ts')).toEqual({
      digest: sha256('plain\n'),
      findings: [],
      round: 1,
      rungs: ['line', 'file'],
      unit: 'src/lib/plain.ts',
      written: PLAIN_WRITTEN,
    });
    expect(await claimsIn(repository)).toEqual([]);

    const again = await invoke(env, [repository], { skill });
    expect(again.stdout).toBe(
      `0 walked, 0 errors\nround 1 not settled: ${FOUND + 1} to judge · . · 0 files changed since\n`,
    );
  },
);

test.each(Object.keys(PREFIXES))(
  '%s walks every file and walk again once one file changed, no directory',
  async (walker) => {
    const { env, repository, root } = await rig(TREE);
    const skill = await shortSkill(root);
    await settled({ env, repository }, { only: 'plain' });
    await Bun.write(`${repository}/src/lib/plain.ts`, 'plainer\n');
    // walked at once, so in any order: the order is the first run's to show
    const changed = await invoke(env, [repository, '--walker', walker, '--jobs', JOBS], { skill });
    const lines = changed.stdout.split('\n');
    expect(lines.filter((line) => line.endsWith(' findings')).toSorted(byCodeUnit)).toEqual([
      'file README.md 0 findings',
      `file src/finding.ts ${FOUND} findings`,
      'file src/lib/plain.ts 0 findings',
      'walk stack:. 1 findings',
    ]);
    expect(changed.stdout).toEndWith(
      `4 walked, 0 errors\nround 2 not settled: ${FOUND + 1} to judge · . · 0 files changed since\n`,
    );
  },
);

test(".gitattributes' linguist-generated and linguist-vendored files get no unit, nor a directory of them alone, whose record stays; a change to one is one since the round, and they are named to the directories above; =false and unspecified mark nothing", async () => {
  const MARKED_SHOWN = 50;
  const vendored = Array.from({ length: MARKED_SHOWN + 1 })
    .keys()
    .map((at) => `vendor/v${String(at).padStart(2, '0')}.ts`)
    .toArray();
  const { env, repository, root } = await rig({
    '.gitattributes':
      'gen.ts linguist-generated\noff.ts linguist-generated=false\nsrc/vendor/** linguist-vendored\nvendor/** linguist-vendored\n',
    'gen.ts': 'g\n',
    'off.ts': 'o\n',
    'plain.ts': 'p\n',
    // beside a file of ours, a directory is one to walk, told of the vendored below it
    'src/ours.ts': 's\n',
    'src/vendor/v.ts': 'v\n',
    ...Object.fromEntries(vendored.map((path) => [path, 'v\n'])),
  });
  const skill = await shortSkill(root);
  // a vendored directory's record from when it was walked: still in the tree, so its open proposal stays to be judged
  const walked: Pick<UnitRecord, 'digest' | 'findings'> = {
    digest: 'd',
    findings: [{ proposal: 'p', rung: 'directory', weight: 'structure', what: 'w', why: 'y' }],
  };
  await Bun.write(recordFile(repository, 'vendor'), JSON.stringify({ ...walked, unit: 'vendor' }));
  const first = await invoke(env, [repository, '--jobs', SEQUENTIAL], { skill });
  const units = [
    'file .gitattributes 0 findings',
    'file off.ts 0 findings',
    'file plain.ts 0 findings',
    'file src/ours.ts 0 findings',
    'directory src 0 findings',
    'directory . 0 findings',
  ];
  // and the short ladder's one walk
  expect(unitLines(first.stdout)).toEqual([
    ...units,
    `${units.length + 1} walked, 0 errors`,
    // the walk's, and the vendored directory's from before
    'round 1 not settled: 2 to judge · . · 0 files changed since',
    '',
  ]);
  const heading = 'Generated or vendored, by .gitattributes: not ours to edit';
  const made = await calls(root);
  const prompts = made.map(({ argv }) => argv.at(-1) ?? '');
  const briefOf = (unit: string): string =>
    prompts.find((prompt) => prompt.includes(`Unit: ${unit}\n`)) ?? '';
  expect(briefOf('plain.ts (file)')).not.toContain(heading);
  const source = briefOf('src (directory)');
  expect(source).toContain(`${heading}, never propose a change to them:\n\n- src/vendor/v.ts\n`);
  expect(source).not.toContain('gen.ts');
  const top = briefOf('. (directory)');
  expect(top).toContain(
    `${heading}, never propose a change to them:\n\n- gen.ts\n- src/vendor/v.ts\n- vendor/v00.ts\n`,
  );
  expect(top).toContain('- vendor/v47.ts\n- … 3 more, each marked in .gitattributes\n');
  expect(top).not.toContain('- off.ts');
  expect(briefOf(`stack:. (walk)`)).toContain('\n- gen.ts\n');

  await Bun.write(`${repository}/src/vendor/v.ts`, 'vendored again\n');
  const changed = await invoke(env, [repository, '--jobs', SEQUENTIAL, '--rewalk-open'], { skill });
  expect(unitLines(changed.stdout)).toEqual([
    ...units.filter((line) => line.startsWith('file ')),
    `${units.length - 1} walked, 0 errors`,
    'round 2 not settled: 2 to judge · . · 0 files changed since',
    '',
  ]);
  expect(await recordOf(repository, 'vendor')).toEqual({ ...walked, unit: 'vendor' });
});

test('reports open proposals walks first, records a verdict, refuses an unknown unit or index, forgets a record that left the tree but one judged or with a fault to judge', async () => {
  const { env, repository, root } = await rig({
    'src/deep/finding.ts': 'd\n',
    'src/finding.ts': 'a\nb\nc\n',
  });
  const skill = await shortSkill(root);
  const at = async (argv: readonly string[]): Promise<Run> => invoke(env, argv, { skill });
  await at([repository, 'src', '--jobs', JOBS]);
  expect(await at([repository, '--report'])).toEqual({
    code: 0,
    stderr: '',
    stdout: [
      'proposals 7 · 3 units',
      'round 1 not settled: 7 to judge · src · 0 files changed since',
      `stack:src #1@${ID.stack} [stack] fault x.ts:1 "w3" → "p3" ("y3") witness "n3"`,
      `src/deep/finding.ts #2@${ID.file} [file] fault "w2" → "p2" ("y2") witness "n2"`,
      `src/finding.ts #2@${ID.file} [file] fault "w2" → "p2" ("y2") witness "n2"`,
      `src/deep/finding.ts #1@${ID.line} [line] fault 3 "w1" → "p1" ("y1") witness "n1"`,
      `src/deep/finding.ts #3@${ID.later} [line] fault 6 "w4" → "p4" ("y4") witness "n4"`,
      `src/finding.ts #1@${ID.line} [line] fault 3 "w1" → "p1" ("y1") witness "n1"`,
      `src/finding.ts #3@${ID.later} [line] fault 6 "w4" → "p4" ("y4") witness "n4"`,
      NEXT,
      '',
    ].join('\n'),
  });
  const verdict = [
    repository,
    '--verdict',
    'src/finding.ts',
    `1@${ID.line}`,
    'accept',
    'fewer tokens',
  ];
  const accepted = await at(verdict);
  expect(accepted).toEqual({ code: 0, stderr: '', stdout: 'src/finding.ts #1 accept\n' });
  const stack = ['--verdict', 'stack:src', `1@${ID.stack}`, 'reject', 'moot'];
  const rejected = await at([repository, ...stack]);
  expect(rejected.code).toBe(0);
  expect(await recordOf(repository, 'src/finding.ts')).toMatchObject({
    findings: [
      { line: LINE, reason: 'fewer tokens', rung: 'line', verdict: 'accept' },
      { rung: 'file' },
      { line: LATER_LINE, rung: 'line' },
    ],
  });
  const after = await at([repository, '--report']);
  const [listed = '', landing] = after.stdout.split('to land 1\n', 2);
  expect(listed).toStartWith('proposals 5 · 2 units\nround 1 not settled: 5 to judge · src · ');
  expect(listed).not.toContain('src/finding.ts #1');
  // the accepted fault, named as --verdict takes it
  expect(landing).toBe(
    `src/finding.ts #1@${ID.line} [line] fault 3 "w1" → "p1" ("y1") witness "n1"\nnext: walk.ts <repo> --verdict <unit> <n>@<id> landed, each once its fix is in\n`,
  );

  const unknown = await at([repository, '--verdict', 'nowhere.ts', '1@abcd', 'accept', 'r']);
  expect(unknown.code).toBe(1);
  expect(unknown.stderr).toContain('nowhere.ts has no finding #1 (0 findings)');
  const past = await at([repository, '--verdict', 'src/finding.ts', '4@abcd', 'accept', 'r']);
  expect(past.code).toBe(1);
  expect(past.stderr).toContain('no finding #4 (3 findings)');
  expect(await claimsIn(repository)).toEqual([]);

  await removed(repository, 'src');
  await at([repository, 'src', '--jobs', JOBS]);
  // its faults not judged, it stays for their verdicts
  expect(await recordFile(repository, 'src/deep/finding.ts').exists()).toBe(true);
  expect(await recordFile(repository, 'src').exists()).toBe(false);
  expect(await recordFile(repository, 'src/finding.ts').exists()).toBe(true);
  expect(await recordFile(repository, 'stack:src').exists()).toBe(true);

  // a repository never walked
  const bare = `${root}/bare`;
  await Bun.$`git init -q ${bare}`;
  const empty = await at([bare, '--report']);
  expect(empty.stdout).toBe('proposals 0 · 0 units\n');
});

test("--report prints a walker's what, proposal and why escaped, so its newlines and terminal escapes can neither forge a row nor reach the terminal", async () => {
  const { env, repository, root } = await rig({ 'sly.ts': 's\n' });
  const skill = await shortSkill(root);
  await invoke(env, [repository, 'sly.ts', '--jobs', JOBS], { skill });
  const report = await invoke(env, [repository, '--report'], { skill });
  // the identity's JSON holds an absent line as null
  const id = sha256(
    `["file",null,${JSON.stringify(`w\nsly.ts #9@deadbeef [file] forged${CLEAR_SCREEN}`)},${JSON.stringify(`p${CSI}31m`)}]`,
  ).slice(0, IDENTITY_SHOWN);
  expect(report.stdout).toBe(
    [
      'proposals 2 · 2 units',
      'round 1 not settled: 2 to judge · sly.ts · 0 files changed since',
      `stack:sly.ts #1@${ID.stack} [stack] fault x.ts:1 "w3" → "p3" ("y3") witness "n3"`,
      `sly.ts #1@${id} [file] fault ${String.raw`"w\nsly.ts #9@deadbeef [file] forged\u001b[2J"`} → ${String.raw`"p\u009b31m" ("y\u2028z") witness "n\u001b[2J"`}`,
      NEXT,
      '',
    ].join('\n'),
  );
});

test("every driver line prints a unit's name as is, or escaped when it holds what JSON escapes, so a path's newline or terminal escape can neither forge a line nor reach the terminal", async () => {
  const directory = `e${CLEAR_SCREEN}\nx`;
  const [failing, odd] = [`${directory}/fail.ts`, `${directory}/odd.ts`];
  const [gone, sly] = [`${directory}/finding.js`, `${directory}/finding.ts`];
  const shown = JSON.stringify;
  const { env, repository, root } = await rig(
    Object.fromEntries([failing, gone, odd, sly].map((unit) => [unit, 'a\nb\nc\n'])),
  );
  const claims = `${repository}/.git/line-walk/claims`;
  // no fault of it, so its record goes with it
  await answering(root, gone, [lineFinding('structure'), ...lesser]);
  // a FIFO takes no flock, so odd.ts's walk throws under its claim
  await Bun.$`mkdir -p ${claims} && mkfifo ${`${claims}/${sha256(odd)}`}`;
  const runs = [await invoke(env, [repository, '--jobs', JOBS])];
  const report = await invoke(env, [repository, '--report']);
  const refOf = (unit: string, number: string): string =>
    `${number}@${report.stdout.split(`\n${shown(unit)} #${number}@`)[1]?.split(' ', 1)[0] ?? ''}`;
  const first = refOf(sly, '1');
  const judged = async (...words: readonly string[]): Promise<Run> =>
    invoke(env, [repository, '--verdict', sly, ...words]);
  runs.push(
    report,
    await judged(first, 'accept', 'r'),
    await judged(refOf(sly, '2'), 'dup', sly, first),
    await judged('1@0000', 'accept', 'r'),
    await judged(first, 'reject', 'r'),
    await judged(refOf(sly, '3'), 'dup', gone, refOf(gone, '1')),
    await judged('9@abcd', 'accept', 'r'),
  );
  await removed(repository, gone);
  runs.push(await invoke(env, [repository, '--jobs', JOBS]));
  await using live = await holding(`${claims}/${sha256(sly)}`);
  runs.push(await judged(first, 'accept', 'r'));
  const told = runs.map(({ stderr, stdout }) => `${stdout}${stderr}`).join('');
  expect(told).not.toContain(ESC);
  expect(
    [
      `file ${shown(failing)} error\n`,
      `line-walk: ${shown(failing)}: claude exited 3`,
      `line-walk: ${shown(odd)}: Error: flock ${claims}/`,
      `${shown(sly)} #1 accept\n`,
      `${shown(sly)} #2 accept · duplicate of ${shown(sly)} #1: r\n`,
      `line-walk: ${shown(sly)} #1 is now #${first} [line] fault 3 "w1" → "p1", not @0000: see --report\n`,
      `line-walk: ${shown(sly)} #1 is the original of ${shown(sly)} #2; re-judge them first\n`,
      `line-walk: ${shown(gone)} #1 is not judged; judge it before its duplicates\n`,
      `line-walk: ${shown(sly)} has no finding #9 (3 findings): see --report\n`,
      `forgot ${shown(gone)}: 3 open proposals, its unit left the tree\n`,
      `line-walk: ${shown(sly)} is held by a walk or another verdict; judge it after\n`,
    ].filter((line) => !told.includes(line)),
  ).toEqual([]);
  expect(live.killed).toBe(false);
});

test('a record removed between the ledger listing it and reading it is skipped; one unreadable otherwise throws, naming it', async () => {
  const { env, repository } = await rig({ 'finding.ts': 'a\nb\nc\n', 'plain.ts': 'p\n' });
  await invoke(env, [repository, 'finding.ts', 'plain.ts', '--jobs', JOBS]);
  const units = `${repository}/.git/line-walk/units`;
  const gone = `${units}/${sha256('plain.ts')}.json`;
  // the units listed whole, then plain.ts's record removed before any is read, as a forget racing the listing would
  const spy = spyOn(Bun.Glob.prototype, 'scan');
  const scan = spy.getMockImplementation() ?? spy;
  spy.mockImplementation(function scanned(this: Bun.Glob, options) {
    const listed = scan.call(this, options);
    return (async function* raced(): AsyncGenerator<string> {
      const names = await Array.fromAsync(listed);
      if (names.includes(`${sha256('plain.ts')}.json`)) {
        process.getBuiltinModule('node:fs').rmSync(gone);
      }
      yield* names;
    })();
  });
  try {
    const report = await invoke(env, [repository, '--report']);
    expect(report.code).toBe(0);
    expect(report.stdout).toStartWith(`proposals ${FOUND + 1} · 2 units\n`);
  } finally {
    spy.mockRestore();
  }
  // a record it may not read is no record gone: thrown, its path named
  const locked = `${units}/${sha256('finding.ts')}.json`;
  await Bun.$`chmod 000 ${locked}`;
  try {
    expect(await rejectionOf(invoke(env, [repository, '--report']))).toBe(
      `Error: EACCES: permission denied, open '${locked}'`,
    );
  } finally {
    await Bun.$`chmod 600 ${locked}`;
  }
});

test('a path an unresolved merge left conflicted, listed by Git once per stage, is one unit walked once', async () => {
  const { env, repository } = await rig({ 'c.ts': 'base\n' });
  const git = [
    'git',
    '-c',
    'user.name=lw',
    '-c',
    'user.email=lw@example.invalid',
    '-C',
    repository,
  ];
  await Bun.$`${git} checkout -q -b theirs && echo theirs > ${repository}/c.ts && ${git} commit -q -am theirs`;
  await Bun.$`${git} checkout -q - && echo ours > ${repository}/c.ts && ${git} commit -q -am ours`;
  const merged = await Bun.$`${git} merge -q theirs`.nothrow().quiet();
  expect(merged.exitCode).toBe(1);
  const stages = await Bun.$`${git} ls-files -s c.ts`.text();
  expect(stages.trim().split('\n')).toHaveLength(STAGES);
  const walked = await invoke(env, [repository, 'c.ts', '--jobs', JOBS]);
  expect(walked).toMatchObject({ code: 0, stderr: '' });
  expect(count(walked.stdout, 'file c.ts ')).toBe(1);
  // the file and the walks, none contending with a twin of itself for its claim
  expect(walked.stdout).toEndWith(
    `\n${SHORT_WALKS + 1} walked, 0 errors\nround 1 not settled: 1 to judge · c.ts · 0 files changed since\n`,
  );
});

test("a duplicate takes its root original's verdict and reason, linked by identity; an original with duplicates is not re-judged; history carries them", async () => {
  const { env, repository, root } = await rig({
    'a/finding.ts': 'a\nb\nc\n',
    'b/finding.ts': 'a\nb\nc\n',
  });
  const skill = await shortSkill(root);
  await invoke(env, [repository, '--jobs', JOBS], { skill });
  // each finding named by its number in a `finding` file and its identity, a number past them by any prefix
  const IDS = [ID.line, ID.file, ID.later];
  const judge = async (...words: readonly string[]): Promise<Run> =>
    invoke(
      env,
      [
        repository,
        '--verdict',
        ...words.map((word) =>
          /^\d$/u.test(word) ? `${word}@${IDS[Number(word) - 1] ?? 'abcd'}` : word,
        ),
      ],
      { skill },
    );
  const [copy, original] = ['a/finding.ts', 'b/finding.ts'];
  expect(await judge(copy, '1', 'dup', original, '1')).toEqual({
    code: 1,
    stderr: `line-walk: ${original} #1 is not judged; judge it before its duplicates\n`,
    stdout: '',
  });
  const unknown = await judge(copy, '1', 'dup', original, '9');
  expect(unknown.stderr).toBe(
    `line-walk: ${original} has no finding #9 (3 findings): see --report\n`,
  );
  await judge(original, '1', 'reject', 'moot');
  const reason = `duplicate of ${original} #1: moot`;
  expect(await judge(copy, '1', 'dup', original, '1')).toEqual({
    code: 0,
    stderr: '',
    stdout: `${copy} #1 reject · ${reason}\n`,
  });
  // a duplicate of a duplicate, or of itself, links the root original
  const chained = await judge(copy, '2', 'dup', copy, '1');
  expect(chained.stdout).toBe(`${copy} #2 reject · ${reason}\n`);
  const again = await judge(copy, '1', 'dup', copy, '1');
  expect(again.code).toBe(0);
  const identity = sha256(JSON.stringify(['line', LINE, 'w1', 'p1']));
  const duplicate = { duplicateOf: { identity, unit: original }, reason, verdict: 'reject' };
  const linked = await recordOf(repository, copy);
  expect(linked?.findings).toMatchObject([duplicate, duplicate, {}]);
  const report = await invoke(env, [repository, '--report'], { skill });
  expect(report.stdout).toStartWith('proposals 4 · 3 units\n');
  expect(report.stdout).not.toContain(`${copy} #1`);

  await judge(original, '2', 'accept', 'fewer');
  const itself = await judge(original, '2', 'dup', original, '2');
  expect(itself.stderr).toBe(`line-walk: ${original} #2 cannot be a duplicate of itself\n`);
  expect(await judge(original, '1', 'accept', 'changed')).toEqual({
    code: 1,
    stderr: `line-walk: ${original} #1 is the original of ${copy} #1, ${copy} #2; re-judge them first\n`,
    stdout: '',
  });
  // a duplicate re-judged drops its link
  await judge(copy, '2', 'accept', 'own');
  const rejudged = await recordOf(repository, copy);
  const [, own] = rejudged?.findings ?? [];
  expect(own).toMatchObject({ reason: 'own', verdict: 'accept' });
  expect(own?.duplicateOf).toBeUndefined();

  // a re-walk briefs the duplicate like any verdict and carries it in history, where it holds no original
  await Bun.write(`${repository}/${copy}`, 'a\nb\n');
  await invoke(env, [repository, copy, '--jobs', SEQUENTIAL, '--rewalk-open'], { skill });
  const made = await calls(root);
  const prompts = made.map(({ argv }) => argv.at(-1) ?? '');
  expect(prompts.findLast((prompt) => prompt.includes(`Unit: ${copy} (file)`))).toContain(
    `- [line] 3 w1 → p1 (reject: ${reason})\n`,
  );
  const carried = await recordOf(repository, copy);
  expect(carried?.history).toMatchObject([duplicate, { reason: 'own' }]);
  expect(await judge(original, '1', 'accept', 'changed')).toMatchObject({ code: 0 });
});

test('a verdict names its finding by number and identity: after a re-walk renumbered the unit, the old name is refused, naming what the number holds now', async () => {
  const { env, repository, root } = await rig({ 'finding.ts': 'a\nb\nc\n', 'other.ts': 'o\n' });
  const skill = await shortSkill(root);
  const listed = [lineFinding('structure'), ...lesser];
  await answering(root, 'finding.ts', listed);
  await invoke(env, [repository, 'finding.ts', '--jobs', JOBS], { skill });
  const reported = await invoke(env, [repository, '--report'], { skill });
  expect(reported.stdout).toContain(
    `finding.ts #1@${ID.line} [line] structure 3 "w1" → "p1" ("y1")\n`,
  );
  await Bun.write(`${repository}/finding.ts`, 'swap\n');
  await answering(root, 'finding.ts', listed.toReversed());
  await invoke(env, [repository, 'finding.ts', '--jobs', JOBS, '--rewalk-open'], { skill });
  const verdict = async (...words: readonly string[]): Promise<Run> =>
    invoke(env, [repository, '--verdict', 'finding.ts', ...words], { skill });
  expect(await verdict(`1@${ID.line}`, 'accept', 'r')).toEqual({
    code: 1,
    stderr: `line-walk: finding.ts #1 is now #1@${ID.later} [line] structure 6 "w4" → "p4", not @${ID.line}: see --report\n`,
    stdout: '',
  });
  // a dup's original is named the same way; the full identity is a prefix too
  expect(await verdict(`3@${ID.line}`, 'reject', 'moot')).toMatchObject({ code: 0 });
  const dup = await verdict(`1@${ID.later}`, 'dup', 'finding.ts', `1@${ID.line}`);
  expect(dup.stderr).toBe(
    `line-walk: finding.ts #1 is now #1@${ID.later} [line] structure 6 "w4" → "p4", not @${ID.line}: see --report\n`,
  );
  const full = sha256(JSON.stringify(['line', LINE, 'w1', 'p1']));
  expect(await verdict(`1@${ID.later}`, 'dup', 'finding.ts', `3@${full}`)).toMatchObject({
    code: 0,
  });
});

test("a stale record's open proposals are never walked over: the unit waits for their verdicts, counted, in a pass and --forever alike, unless --rewalk-open; a gone unit's faults wait on", async () => {
  const { env, repository, root } = await rig({ 'finding.ts': 'a\nb\nc\n' });
  const skill = await shortSkill(root);
  const scope = [repository, 'finding.ts', '--jobs', JOBS];
  await invoke(env, scope, { skill });
  const before = await recordOf(repository, 'finding.ts');
  await Bun.write(`${repository}/finding.ts`, 'a\n');
  // finding.ts and the stack walk, the short ladder's one, hold open proposals: no round follows theirs, so nothing is walked
  const quiet = `0 walked, 0 errors\nround 1 not settled: ${FOUND + 1} to judge · finding.ts · 1 files changed since: finding.ts\n`;
  const waited = await invoke(env, scope, { skill });
  expect(waited).toEqual({ code: 0, stderr: '', stdout: quiet });
  expect(await recordOf(repository, 'finding.ts')).toEqual(before);

  const [stdout, stderr] = [stream(), stream()];
  const stop = new AbortController();
  const running = run([...scope, '--walker', 'pi', '--forever'], {
    env,
    now: Date.now,
    signal: stop.signal,
    skill,
    stderr: banner(stderr),
    stdout: stdout.write,
  });
  await stdout.until((text) => text.includes('idle'));
  stop.abort();
  expect(await running).toBe(0);
  expect(stdout.text()).toStartWith(quiet);
  expect(await recordOf(repository, 'finding.ts')).toEqual(before);

  const forced = await invoke(env, [...scope, '--rewalk-open'], { skill });
  expect(forced.stdout).toContain(`file finding.ts ${FOUND} findings\n`);
  expect(forced.stdout).toContain('\n2 walked, 0 errors\nround 2 not settled: ');

  // gone from the worktree alone, as mid-save or mid-checkout, it is still tracked: its proposals stay
  const fs = process.getBuiltinModule('node:fs/promises');
  await fs.rm(`${repository}/finding.ts`);
  const missing = await invoke(env, [repository, '--jobs', JOBS], { skill });
  expect(missing.stdout).not.toContain('forgot');
  expect(await recordOf(repository, 'finding.ts')).toMatchObject({ unit: 'finding.ts' });
  // once its removal is committed too, as each may be a fault: the run is refused, with nothing to walk or forget
  await removed(repository, 'finding.ts');
  const gone = await invoke(env, [repository, '--jobs', JOBS], { skill });
  expect(gone).toMatchObject({ code: 1, stdout: '' });
  const report = await invoke(env, [repository, '--report'], { skill });
  expect(report.stdout).toStartWith(`proposals ${FOUND + 1} · 2 units\n`);
});

test("a re-walk at a new digest is briefed with the unit's judged history, the newest 30, never an open finding but a fault; a unit gone keeps it", async () => {
  const { env, repository, root } = await rig({ 'finding.ts': 'a\nb\nc\n' });
  const skill = await shortSkill(root);
  await answering(root, 'finding.ts', [lineFinding('fault'), ...lesser]);
  const walk = async (body: string): Promise<string> => {
    await Bun.write(`${repository}/finding.ts`, body);
    await invoke(env, [repository, '--jobs', SEQUENTIAL, '--rewalk-open'], { skill });
    const made = await calls(root);
    const prompts = made.map(({ argv }) => argv.at(-1) ?? '');
    return prompts.findLast((prompt) => prompt.includes('Unit: finding.ts (file)')) ?? '';
  };
  const earlier =
    "This unit's earlier proposals, open or judged; propose none of them again, but an accepted fault you still see in the code, whose fix failed or was reverted:";
  // a unit with no history is briefed with nothing extra
  expect(await walk('a\nb\nc\n')).not.toContain(earlier);
  const reason = "deny.toml's default, per the tool's source";
  const first = `1@${ID.line}`;
  await invoke(env, [repository, '--verdict', 'finding.ts', first, 'reject', reason], { skill });
  const rejected: Finding = {
    line: LINE,
    proposal: 'p1',
    reason,
    rung: 'line',
    verdict: 'reject',
    weight: 'fault',
    what: 'w1',
    why: 'y1',
    witness: 'n1',
  };

  // the rejection carries with its reason; the two open findings do not
  expect(await walk('a\nb\nc\nd\n')).toContain(
    `${earlier}\n\n- [line] 3 w1 → p1 (reject: ${reason})\n\nThe rungs and walks`,
  );
  const carried = await recordOf(repository, 'finding.ts');
  // its ages beside it: the write count of the walk that proposed it, and the one it was judged at, after its three walks
  const JUDGED = 4;
  expect(carried?.history).toEqual([{ ...rejected, judged: JUDGED, written: 1 }]);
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
  await invoke(env, [repository, '--verdict', 'finding.ts', first, 'reject', 'again'], { skill });
  const capped = await walk('a\n');
  expect(capped).not.toContain('- [line] 3 h0 → h0');
  expect(capped).toContain(`- [line] 3 h1 → h1 (reject: ${reason})\n`);
  expect(capped).toContain('- [line] 3 w1 → p1 (reject: again)\n\nThe rungs');
  const full = await recordOf(repository, 'finding.ts');
  expect(full?.history).toHaveLength(HISTORY);

  // findings of any size: each line cut to 1024 chars and the list to 16 KiB, the newest kept, so the brief's argv stays bounded
  const LINE_CHARS = 1024;
  const EARLIER_CHARS = 16_384;
  // the newest lines that fit, each but the last with its newline
  const KEPT = Math.floor((EARLIER_CHARS - LINE_CHARS) / (LINE_CHARS + 1)) + 1;
  const huge = history.map((finding, at) =>
    Object.assign(structuredClone(finding), { what: `${at}`.padEnd(LINE_CHARS, 'x') }),
  );
  const heavy = JSON.stringify({ ...full, findings: [], history: huge });
  await Bun.write(recordFile(repository, 'finding.ts'), heavy);
  const bounded = await walk('a\nb\n');
  const listed = bounded.slice(
    bounded.indexOf(earlier) + earlier.length + 2,
    bounded.indexOf('\n\nThe rungs'),
  );
  const rows = listed.split('\n');
  expect(rows[0]).toBe(
    `- … ${HISTORY - KEPT} older cut (${(HISTORY - KEPT) * (LINE_CHARS + 1) - 1} chars)`,
  );
  expect(rows.slice(1).map((row) => [row.length, row.replaceAll(/x{2,}/gu, '')])).toEqual(
    Array.from({ length: KEPT }, (_unused, at) => [
      LINE_CHARS,
      `- [line] 3 ${HISTORY - KEPT + at}… (reject: ${reason})`,
    ]),
  );

  await removed(repository, 'finding.ts');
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
    'wrong.ts': 'w\n',
  });
  const first = await invoke(env, [repository, '--walker', 'pi', '--jobs', JOBS]);
  expect(first.code).toBe(1);
  const lines = first.stderr
    .trim()
    .split('\n')
    .toSorted((left, right) => left.localeCompare(right, 'en'));
  expect(lines).toHaveLength(ERRORS);
  const [astray, bad, fail, prose, wrong] = lines;
  // the short ladder's file rungs
  expect(astray).toStartWith(
    'line-walk: astray.ts: malformed walk (findings.0.rung: Expected Rung: line | file, received "stack"): ',
  );
  expect(bad).toMatch(
    /^line-walk: bad\.ts: malformed walk \(findings\.0\.line: [^;]+; findings\.0\.why: [^;]+\): /u,
  );
  expect(fail).toBe('line-walk: fail.ts: pi exited 3: fake: asked to fail');
  expect(prose).toStartWith('line-walk: prose.ts: malformed walk (');
  expect(prose).toEndWith('): Looks fine to me.');
  expect(wrong).toStartWith(
    'line-walk: wrong.ts: malformed walk (unit: Expected Unit: wrong.ts, received "elsewhere"): ',
  );
  expect(first.stdout).toContain('file fail.ts error\n');
  expect(first.stdout).toContain(
    `\n${SHORT_WALKS + ERROR_UNITS} walked, ${ERRORS} errors\nround 1 not settled: ${ERRORS} to walk · `,
  );
  const failed = await recordOf(repository, 'fail.ts');
  expect(failed).toMatchObject({ findings: [] });
  expect(JSON.stringify(failed)).toContain('asked to fail');

  const second = await invoke(env, [repository, '--walker', 'pi', '--jobs', JOBS]);
  expect(second.code).toBe(1);
  expect(second.stdout.match(/ error$/gmu)).toHaveLength(ERRORS);
  expect(second.stdout).toContain(
    `\n${ERRORS} walked, ${ERRORS} errors\nround 1 not settled: ${ERRORS} to walk · `,
  );
});

test('opus, the default walker: an envelope that does not parse or reports an error is a walk error; its result is held to the contract', async () => {
  const { env, repository, root } = await rig({
    'erring.ts': 'e\n',
    'fail.ts': 'f\n',
    'finding.ts': 'a\nb\nc\n',
    'limited.ts': 'l\n',
    'prose.ts': 'p\n',
    'raw.ts': 'r\n',
  });
  // opus takes no thinking level: its argv is the same with --breadth
  const walked = await invoke(env, [repository, '--jobs', JOBS, '--breadth', 'high']);
  expect(walked.code).toBe(1);
  const [erring, fail, limited, prose, raw] = walked.stderr
    .trim()
    .split('\n')
    .toSorted((left, right) => left.localeCompare(right, 'en'));
  expect(erring).toBe(
    'line-walk: erring.ts: claude reported an error (is_error true): API Error: overloaded',
  );
  expect(fail).toBe('line-walk: fail.ts: claude exited 3: fake: asked to fail');
  // a non-zero exit's reason is in its envelope, read ahead of stderr's terse tag
  expect(limited).toBe(
    'line-walk: limited.ts: claude exited 1: claude reported an error (is_error true): Claude AI usage limit reached: [claude-code:limited]',
  );
  expect(prose).toStartWith('line-walk: prose.ts: malformed walk (');
  expect(prose).toEndWith('): Looks fine to me.');
  expect(raw).toBe('line-walk: raw.ts: claude answered no JSON envelope: Looks fine to me.');
  expect(walked.stdout).toContain(`file finding.ts ${FOUND} findings\n`);
  const [first] = await calls(root);
  expect(first?.argv.slice(0, -1)).toEqual(PREFIXES.opus);
  // pi's stdout, its own text, read the same way
  const pi = await invoke(env, [repository, 'limited.ts', '--walker', 'pi']);
  expect(pi.stderr).toBe(
    'line-walk: limited.ts: pi exited 1: Claude AI usage limit reached: [claude-code:limited]\n',
  );
});

test("a window full of object starts costs the answer's search a bounded count of parses, never one per brace: only a start whose object closes is parsed", async () => {
  const { env, repository } = await rig({ 'braces.ts': 'b\n' });
  const parses = spyOn(JSON, 'parse');
  try {
    const walked = await invoke(env, [repository, 'braces.ts', '--walker', 'pi']);
    expect(walked.stderr).toStartWith('line-walk: braces.ts: malformed walk (');
    const tried = parses.mock.calls.filter(([text]) => text.startsWith('{"a":'));
    // of the ATTEMPTS starts scanned, the last alone, `{"a":}`, closes
    expect(tried).toEqual([['{"a":}']]);
  } finally {
    parses.mockRestore();
  }
});

// --timeout 60 as the signal takes it
const MINUTE_MS = 60_000;
test('a walk past its timeout is killed and stored as an error', async () => {
  const { env, repository, root } = await rig({ 'hang.ts': 'h\n' });
  // fired here once hang.ts's walker runs, never by a clock a loaded machine's other walk would lose to
  const late = new AbortController();
  const timeouts = spyOn(AbortSignal, 'timeout').mockReturnValueOnce(late.signal);
  try {
    const pids = await toldOf(`${root}/hang-pids`);
    const walking = invoke(env, [repository, 'hang.ts', '--timeout', '60', '--jobs', SEQUENTIAL]);
    await pids.until((text) => text !== '');
    late.abort();
    const hung = await walking;
    expect(hung.code).toBe(1);
    expect(hung.stderr).toStartWith('line-walk: hang.ts: claude ended by SIGKILL (timeout 60 s)');
    expect(hung.stdout).toContain('walk stack:hang.ts 1 findings');
    expect(hung.stdout).not.toContain('directory');
    // each walk its own
    expect(timeouts.mock.calls).toEqual([[MINUTE_MS], [MINUTE_MS]]);
  } finally {
    timeouts.mockRestore();
  }
  const record = await recordOf(repository, 'hang.ts');
  expect(record?.error).toStartWith('claude ended by SIGKILL (timeout 60 s)');
});

test.each(['SIGTERM', 'SIGINT', 'SIGHUP'] as const)(
  'walk.ts stopped by %s kills its walker and what the walker spawned, leaves its unit unwalked, and exits 0 once drained',
  async (name) => {
    const { env, repository, root } = await rig({ 'hang.ts': 'h\n' });
    // the walker and its child hold the FIFO open: `cat` reads its end, and exits, once both are dead
    await Bun.$`mkfifo ${`${root}/death`}`;
    const reader = Bun.spawn(['/bin/cat', `${root}/death`], { stdout: 'ignore' });
    const pids = await toldOf(`${root}/hang-pids`);
    const argv = [ENTRY, repository, 'hang.ts', '--jobs', SEQUENTIAL];
    const child = Bun.spawn([process.execPath, ...argv], { env, stderr: 'pipe', stdout: 'pipe' });
    await pids.until((text) => text !== '');
    child.kill(name);
    const [code, stdout, stderr] = await Promise.all([
      child.exited,
      child.stdout.text(),
      child.stderr.text(),
    ]);
    // exited by itself, not by the signal, the walk in flight stopped, not erred, and nothing saved
    expect(child.signalCode).toBeNull();
    const stopping = `line-walk: ${name}: stopping, the walks in flight ended\n`;
    expect([code, stderr]).toEqual([0, stopping]);
    expect(stdout).toMatch(
      /^0 walked, (?<left>\d+) left unwalked: the run ended, 0 errors\nround 1 not settled: \k<left> to walk · hang\.ts · 0 files changed since\n$/u,
    );
    expect(await recordOf(repository, 'hang.ts')).toBeUndefined();
    // bounded by the test's own timeout, far short of the minute the fake hangs
    expect(await reader.exited).toBe(0);
  },
);

test("walk.ts SIGKILLed mid walk: the run's watchdog reads the driver's death and kills the walker and what it spawned", async () => {
  const { env, repository, root } = await rig({ 'hang.ts': 'h\n' });
  // the walker and its child hold the FIFO open: `cat` reads its end, and exits, once both are dead
  await Bun.$`mkfifo ${`${root}/death`}`;
  const reader = Bun.spawn(['/bin/cat', `${root}/death`], { stdout: 'ignore' });
  const pids = await toldOf(`${root}/hang-pids`);
  const child = Bun.spawn([process.execPath, ENTRY, repository, 'hang.ts', '--jobs', SEQUENTIAL], {
    env,
    stdout: 'ignore',
  });
  await pids.until((text) => text !== '');
  child.kill('SIGKILL');
  // bounded by the test's own timeout, far short of the minute the fake hangs
  await child.exited;
  expect([child.signalCode, await reader.exited]).toEqual(['SIGKILL', 0]);
});

test("a walker's group is killed once it exits: a child it left holding its stdout neither outlives it nor holds the walk", async () => {
  const { env, repository, root } = await rig({ 'stray.ts': 's\n' });
  // the stray's child holds the FIFO open: `cat` reads its end, and exits, once it is dead
  await Bun.$`mkfifo ${`${root}/death`}`;
  const reader = Bun.spawn(['/bin/cat', `${root}/death`], { stdout: 'ignore' });
  const walked = await invoke(env, [repository, 'stray.ts', '--jobs', SEQUENTIAL]);
  expect(walked.stdout).toStartWith('file stray.ts 0 findings\n');
  // bounded by the test's own timeout, far short of the minute the child sleeps
  expect(await reader.exited).toBe(0);
});

test('an abort kills the walk in flight, and a --forever run ends on a signal aborted before it began', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n', 'hang.ts': 'h\n' });
  const stop = new AbortController();
  const pids = await toldOf(`${root}/hang-pids`);
  const deep = [repository, 'hang.ts', '--forever', '--walker', 'pi', '--jobs', SEQUENTIAL];
  const aborting = invoke(env, deep, { signal: stop.signal });
  // hang.ts's walker and its child then running
  await pids.until((text) => text !== '');
  stop.abort();
  expect(await aborting).toEqual({
    code: 0,
    stderr: '',
    stdout:
      '0 walked, 2 left unwalked: the run ended, 0 errors\nround 1 not settled: 2 to walk · hang.ts · 0 files changed since\n',
  });
  expect(await recordOf(repository, 'hang.ts')).toBeUndefined();
  const early = await invoke(env, [repository, 'hang.ts', '--forever', '--walker', 'pi'], {
    signal: AbortSignal.abort(),
  });
  expect(early).toEqual({
    code: 0,
    stderr: '',
    stdout: 'stopped before oMLX was ready: nothing walked\n',
  });
  // an abort just after a walker exited, before Bun told its exit: the group gone, the kill finds nothing to end and the walk stands
  const late = new AbortController();
  const called = await toldOf(`${root}/calls`);
  const standing = invoke(env, [repository, 'a.ts', '--jobs', SEQUENTIAL], { signal: late.signal });
  await called.until((text) => text.includes('\n'));
  // the JS thread held until the walker has exited, so its exit stays untold
  const made = await calls(root);
  Bun.spawnSync(['/usr/bin/caffeinate', '-w', String(made.at(-1)?.pid)]);
  late.abort();
  const stood = await standing;
  expect(stood.stderr).toBe('');
  expect(stood.stdout).toStartWith('file a.ts 0 findings\n');
  expect(() => {
    killGroup(NaN);
  }).toThrow();
});

test("a claim is a lock its holder's process holds: a held one is skipped and counted, a file a dead holder left taken over, one that cannot be locked reported; a verdict is refused", async () => {
  const { env, repository, root } = await rig({
    'dead.ts': 'x\n',
    'live.ts': 'x\n',
    'odd.ts': 'o\n',
  });
  const skill = await shortSkill(root);
  const claims = `${repository}/.git/line-walk/claims`;
  await process.getBuiltinModule('node:fs/promises').mkdir(claims, { recursive: true });
  await using live = await holding(`${claims}/${sha256('live.ts')}`);
  // a holder killed mid-walk leaves its file and pid, never its lock
  await Bun.write(`${claims}/${sha256('dead.ts')}`, '1');
  // what killed runs left: stale claims of units not walked, one named as no claim is now yet still a claim, and part
  // files, a dead writer's (no pid reaches 999999) and a live one's
  const units = `${repository}/.git/line-walk/units`;
  const left = {
    claim: `${claims}/${sha256('elsewhere.ts')}`,
    dead: [
      `${units}/a.json.999999.part`,
      `${claims}/a.${process.pid}.reaped`,
      `${claims}/a.999999.part`,
    ],
    live: [`${units}/b.json.${process.pid}.part`, `${claims}/b.1.part`],
  };
  await Promise.all(
    [left.claim, ...left.dead, ...left.live].map(async (path) => Bun.write(path, '1')),
  );
  const walked = await invoke(env, [repository, 'dead.ts', 'live.ts', '--jobs', JOBS], { skill });
  const swept = [left.claim, ...left.dead, ...left.live];
  const found = await Promise.all(swept.map(async (path) => Bun.file(path).exists()));
  expect(swept.filter((_path, at) => found[at] === true)).toEqual(left.live);
  const fs = process.getBuiltinModule('node:fs/promises');
  await Promise.all(left.live.map(async (path) => fs.rm(path)));
  expect(walked).toMatchObject({ code: 0, stderr: '' });
  expect(walked.stdout).toContain('file dead.ts 0 findings');
  expect(walked.stdout).not.toContain('file live.ts');
  // dead.ts and the one walk
  expect(walked.stdout).toEndWith(
    '\n2 walked, 1 claimed elsewhere, 0 errors\nround 1 not settled: 1 to walk · dead.ts live.ts · 0 files changed since\n',
  );
  expect(await claimsIn(repository)).toEqual([sha256('live.ts')]);
  const held = await invoke(env, [repository, '--verdict', 'live.ts', '1@abcd', 'accept', 'r']);
  expect(held).toEqual({
    code: 1,
    stderr: 'line-walk: live.ts is held by a walk or another verdict; judge it after\n',
    stdout: '',
  });
  // a FIFO takes no flock
  await Bun.$`mkfifo ${`${claims}/${sha256('odd.ts')}`}`;
  const odd = await invoke(env, [repository, 'odd.ts', '--jobs', JOBS], { skill });
  expect(odd.code).toBe(1);
  expect(odd.stderr).toStartWith(`line-walk: odd.ts: Error: flock ${claims}/`);
  expect(odd.stderr).toContain(' failed with errno 45\n');
  expect(live.killed).toBe(false);
});

test('a claim is let go whatever throws once it is locked: its pid write refused, its unlink refused', async () => {
  const { env, repository, root } = await rig({ 'jam.ts': 'j\n' });
  const skill = await shortSkill(root);
  const claims = `${repository}/.git/line-walk/claims`;
  const [jam, stuck] = [`${claims}/${sha256('jam.ts')}`, `${claims}/${sha256('stuck.ts')}`];
  await Bun.write(stuck, '1');
  // append-only: locked, then its truncation for the pid refused, as by a full disk
  await Bun.$`chflags uappnd ${stuck}`;
  expect(await rejectionOf(invoke(env, [repository], { skill }))).toStartWith(
    'Error: EPERM: operation not permitted, ftruncate',
  );
  await Bun.$`chflags nouappnd ${stuck}`;
  // each lock let go: another process takes it
  await takes(stuck);
  // the walker makes its claim append-only, so the holder's unlink is refused after its walk
  const walked = await invoke(env, [repository, 'jam.ts', '--jobs', SEQUENTIAL], { skill });
  await Bun.$`chflags nouappnd ${jam}`;
  expect(walked.stderr).toStartWith(
    'line-walk: jam.ts: Error: EPERM: operation not permitted, unlink',
  );
  await takes(jam);
});

test('contenders in many processes for one claim never hold it at once', async () => {
  const { root } = await rig({ 'a.ts': 'a\n' });
  // each contender's tries; a held claim is skipped, as a fleet skips a unit, and tried again
  const ROUNDS = 40;
  const CONTENDERS = 8;
  // how long a holder holds, so a second holder would overlap it
  const HOLD_MS = 20;
  const contender = [
    `import { held } from ${JSON.stringify(`${SKILL}/claim.ts`)};`,
    "const fs = process.getBuiltinModule('node:fs');",
    'const tally = { held: 0, overlaps: 0 };',
    `for (let round = 0; round < ${ROUNDS}; round += 1) {`,
    `  await held(${JSON.stringify(`${root}/claim`)}, async () => {`,
    '    tally.held += 1;',
    // a second holder at any instant finds the mark there
    `    try { fs.mkdirSync(${JSON.stringify(`${root}/mark`)}); } catch { tally.overlaps += 1; return; }`,
    `    await Bun.sleep(${HOLD_MS});`,
    `    fs.rmdirSync(${JSON.stringify(`${root}/mark`)});`,
    // the claim left as a killed holder leaves it, its pid long dead, which a pid-reaping claim raced to take over
    // ⁅measured 2026-12-21 · the reaping claim.ts: 3 to 5 overlaps a run of 8 contenders; this one: 0⁆
    `    fs.writeFileSync(${JSON.stringify(`${root}/claim`)}, '99999 Thu Jan  1 00:00:00 1970');`,
    '  });',
    '}',
    'process.stdout.write(JSON.stringify(tally));',
  ].join('\n');
  const tallies = await Promise.all(
    Array.from({ length: CONTENDERS }, async () => {
      const child = Bun.spawn([process.execPath, '-e', contender], { stdout: 'pipe' });
      const [text, code] = await Promise.all([child.stdout.text(), child.exited]);
      expect(code).toBe(0);
      return parse(JSON.parse(text), object('Tally', { held: int(), overlaps: int() }));
    }),
  );
  expect(tallies.reduce((sum, { overlaps }) => sum + overlaps, 0)).toBe(0);
  expect(tallies.reduce((sum, tally) => sum + tally.held, 0)).toBeGreaterThan(0);
  expect(await Bun.file(`${root}/claim`).exists()).toBe(false);
});

test('refuses bad argv with the usage, a SKILL.md without its ladder, a non-repository, a hung git, a scope outside it', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const usages = [
    [],
    ['--bogus'],
    [''],
    [repository, 'a.ts', ''],
    [repository, '--jobs', '0'],
    [repository, '--jobs', '33'],
    [repository, '--timeout', 'soon'],
    [repository, '--report', 'extra'],
    [repository, '--report', '--verdict'],
    [repository, '--report', '--forever'],
    [repository, '--report', '--walker', 'opus'],
    [repository, '--walker', 'gpt'],
    [repository, '--breadth', 'deep'],
    [repository, '--depth', 'high'],
    [repository, '--report', '--depth', 'high'],
    [repository, '--report', '--until', '06:00'],
    [repository, '--forever'],
    [repository, '--forever', '--walker', 'opus'],
    [repository, '--until', '06:00'],
    [repository, '--walks', '9'],
    [repository, '--forever', '--walker', 'pi', '--until', '24:00'],
    [repository, '--forever', '--walker', 'pi', '--walks', '0'],
    [repository, '--verdict', 'a.ts', '1@abcd', 'accept'],
    [repository, '--verdict', 'a.ts', '1@abcd', 'accept', ''],
    [repository, '--verdict', 'a.ts', '1@abcd', 'reject', ' \n'],
    [repository, '--verdict', 'a.ts', 'x@abcd', 'accept', 'r'],
    [repository, '--verdict', 'a.ts', '1', 'accept', 'r'],
    [repository, '--verdict', 'a.ts', '1@abcd', 'maybe', 'r'],
    [repository, '--verdict', 'a.ts', '1@abcd', 'dup', 'b.ts'],
    [repository, '--verdict', 'a.ts', '1@abcd', 'dup', 'b.ts', '1'],
    [repository, '--verdict', 'a.ts', '1@abcd', 'accept', 'r', '--jobs', '2'],
  ];
  const refused = await Promise.all(usages.map(async (argv) => invoke(env, argv)));
  for (const { code, stderr } of refused) {
    expect(code).toBe(2);
    expect(stderr).toContain('usage: walk.ts <repo>');
  }
  expect(refused[1]?.stderr).toStartWith("line-walk: Unknown option '--bogus'.");
  expect(refused.find(({ stderr }) => stderr.includes('to 32'))?.stderr).toStartWith(
    'line-walk: --jobs takes a whole number from 1 to 32, not 33\n',
  );
  expect(refused.find(({ stderr }) => stderr.includes('--walker takes'))?.stderr).toStartWith(
    'line-walk: --walker takes opus or pi, not gpt\n',
  );
  expect(refused.find(({ stderr }) => stderr.includes('alone, not'))?.stderr).toStartWith(
    'line-walk: --verdict takes accept, reject, dup or landed alone, not maybe\n',
  );
  // a missing reason, an empty one, a blank one, a bad <n>, an <n> without its identity, a missing <m> and an <m> without its identity
  const MISFORMED = 7;
  const forms = refused.filter(({ stderr }) =>
    stderr.startsWith('line-walk: --verdict takes <unit> <n>@<id> accept|reject <reason>, '),
  );
  expect(forms).toHaveLength(MISFORMED);
  expect(refused.find(({ stderr }) => stderr.includes('take off'))?.stderr).toStartWith(
    'line-walk: --breadth and --depth take off, minimal, low, medium, high, xhigh, max, not deep\n',
  );
  expect(refused.find(({ stderr }) => stderr.includes('--depth is'))?.stderr).toStartWith(
    'line-walk: --depth is the deepening --forever runs; give it with --forever\n',
  );
  const said = (start: string): number =>
    refused.filter(({ stderr }) => stderr.startsWith(`line-walk: ${start}`)).length;
  // an empty repository or path; --forever on opus, named or by default; --until or --walks without --forever; a bad time; a bad cap
  expect([
    said('a repository or path is empty\n'),
    said('--forever walks without end on --walker pi alone: opus walks on demand\n'),
    said('--until and --walks bound --forever; give them with it\n'),
    said('--until takes a local time HH:MM, not 24:00\n'),
    said('--walks takes a whole number from 1, not 0\n'),
  ]).toEqual([2, 2, 2, 1, 1]);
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
  const above = ['..', '../elsewhere'];
  const outside = await Promise.all(above.map(async (scope) => invoke(env, [repository, scope])));
  expect(outside).toEqual(
    above.map((scope) => ({
      code: 1,
      stderr: `line-walk: ${scope} is outside ${repository}\n`,
      stdout: '',
    })),
  );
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

test('a missing walker is an error per unit', async () => {
  const { env, repository } = await rig({ 'a.ts': 'a\n' });
  const missing = await invoke({ ...env, PATH: '/usr/bin:/bin' }, [repository, 'a.ts']);
  expect(missing.code).toBe(1);
  expect(missing.stderr).toContain(
    'line-walk: a.ts: Error: Executable not found in $PATH: "claude"\n',
  );
});

test("a record is flushed to the drive before its rename, F_FULLFSYNC, and a flush refused is the walk's error, never a record renamed in", async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const skill = await shortSkill(root);
  const units = `${repository}/.git/line-walk/units`;
  // the part file this process would write a.ts's record to, a link to a device no flush reaches
  const part = `${units}/${sha256('a.ts')}.json.${process.pid}.part`;
  await process.getBuiltinModule('node:fs/promises').mkdir(units, { recursive: true });
  await process.getBuiltinModule('node:fs/promises').symlink('/dev/null', part);
  const walked = await invoke(env, [repository, 'a.ts', '--jobs', SEQUENTIAL], { skill });
  expect(walked.stderr).toStartWith(
    `line-walk: a.ts: Error: F_FULLFSYNC ${part} failed with errno 19\n`,
  );
  // the names alone: a link to a device renamed in is no file to Bun
  const names = await process.getBuiltinModule('node:fs/promises').readdir(units);
  expect(names).not.toContain(`${sha256('a.ts')}.json`);
});

test('a walk that threw leaves no record, yet is walked once a run: a read-only ledger costs one walker call a unit', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const skill = await shortSkill(root);
  const units = `${repository}/.git/line-walk/units`;
  const fs = process.getBuiltinModule('node:fs/promises');
  const READ_ONLY = 0o555;
  await fs.mkdir(units, { recursive: true });
  await fs.chmod(units, READ_ONLY);
  // a.ts, the top directory and the one walk
  const UNITS = 3;
  const walked = await invoke(env, [repository, '--jobs', JOBS], { skill });
  expect(walked.code).toBe(1);
  expect(walked.stdout).toBe(
    `${UNITS} walked, ${UNITS} errors\nround 1 not settled: ${UNITS} to walk · . · 0 files changed since\n`,
  );
  expect(count(walked.stderr, 'EACCES')).toBe(UNITS);
  expect(await calls(root)).toHaveLength(UNITS);
});

test('--forever holds no history: as many promises live at its last deepening round as at an early one', async () => {
  // four files' 9 rounds, the last 7 past the early sample, well clear of the noise
  const FILES = 4;
  const { env, repository, root, state } = await rig(
    Object.fromEntries(Array.from({ length: FILES }, (_unused, at) => [`f${at}.ts`, `${at}\n`])),
  );
  await settled({ env, repository }, { only: 'plain' });
  // a walker that costs a shell, since the rounds are what is counted; pi's link leads to the one every rig shares
  const pi = `${state}/bin/pi`;
  await Bun.$`rm ${pi}`;
  const answer = `printf '{"findings": [], "unit": "%s"}' "\${unit%% (*}"`;
  await Bun.write(pi, `#!/bin/sh\nfor brief; do :; done\nunit=\${brief#*Unit: }\n${answer}\n`);
  await Bun.$`chmod 755 ${pi}`;
  const skill = await shortSkill(root);
  const { heapStats } = await import('bun:jsc');
  // the rounds sampled, each told by its one deepening line: an early one, and the last, after each file's foci (its
  // two rungs) and the walk's one
  const EARLY = 2;
  const FOCI = 2;
  const LAST = FILES * FOCI + 1;
  // JSC's collector scans the stack conservatively, so a stale pointer can keep a dead promise alive at either sample;
  // a held history would add one a round, 7 here ⁅measured 2026-12-19 · at twelve files, 81 → 115 with each round
  // awaiting the next; 77 → 76 without it, under the gate⁆
  const STACK_NOISE = 2;
  const seen = { rounds: 0, samples: new Map<number, number>() };
  const [stdout, stderr] = [stream(), stream()];
  const stop = new AbortController();
  const running = run([repository, '--forever', '--walker', 'pi', '--jobs', SEQUENTIAL], {
    env,
    now: Date.now,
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

test("--forever re-walks a changed file, reports a failed round, keeps an erring round's code through clean ones, and ends on its signal", async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n', 'fail.ts': 'f\n' });
  // no top directory to walk each round, plain and on two foci: each walk is a process a loaded machine stretches
  const scopes = ['a.ts', 'fail.ts'];
  await settled({ env, repository }, { scopes });
  await recordFile(repository, 'fail.ts').delete();
  const skill = await shortSkill(root);
  const [stdout, stderr] = [stream(), stream()];
  const stop = new AbortController();
  const { tell, watch } = teller();
  const running = run([repository, ...scopes, '--forever', '--walker', 'pi', '--jobs', JOBS], {
    env,
    now: Date.now,
    signal: stop.signal,
    skill,
    stderr: banner(stderr),
    stdout: stdout.write,
    watch,
  });
  // the rounds that print one: the first, the change's, the change's after the corrupt index's (which prints none)
  const SUMMARIES = 3;
  try {
    await stdout.until((text) => text.includes(' errors\n'));
    expect(stdout.text()).toContain(', 1 errors\n');
    await Bun.write(`${repository}/.git/noise`, 'ignored\n');
    await Bun.write(`${repository}/a.ts`, 'changed\n');
    tell(`${repository}/.git/noise`, `${repository}/a.ts`);
    // fail.ts, erred this run and not walked again in it, keeps no change waiting, nor its round from standing unsettled
    await stdout.until((text) => count(text, ' errors\n') === 2);
    expect(count(stdout.text(), 'file a.ts 0 findings')).toBe(1);
    await stdout.until((text) => text.includes('round 2 not settled: 1 to walk · '));
    const index = await Bun.file(`${repository}/.git/index`).bytes();
    await Bun.write(`${repository}/.git/index`, 'corrupt');
    await Bun.write(`${repository}/a.ts`, 'again\n');
    tell(`${repository}/.git/index`, `${repository}/a.ts`);
    await stderr.until((text) => text.includes('line-walk: Error: git ls-files: '));
    await Bun.write(`${repository}/.git/index`, index);
    await Bun.write(`${repository}/fail.ts`, 'failing\n');
    tell(`${repository}/.git/index`, `${repository}/fail.ts`);
    await stdout.until((text) => count(text, ' errors\n') === SUMMARIES);
    expect(count(stdout.text(), ', 1 errors\n')).toBe(2);
    // a round seen in flight by the open record of a unit outside the tree that it forgets
    const findings: Finding[] = [
      { proposal: 'p', rung: 'file', weight: 'structure', what: 'w', why: 'y' },
    ];
    await save(`${repository}/.git/line-walk`, { digest: 'd', findings, unit: 'a.ts/gone.ts' });
    await Bun.write(`${repository}/a.ts`, 'once more\n');
    const record = `.git/line-walk/units/${recordName({ unit: 'a.ts/gone.ts' })}`;
    tell(`${repository}/${record}`, `${repository}/a.ts`);
    await stdout.until((text) => text.includes('forgot a.ts/gone.ts: '));
  } finally {
    stop.abort();
  }
  expect(await running).toBe(1);
});

test('--forever digests the tree once, then re-reads only the tracked paths its watch saw change, dropping events for untracked ones', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const skill = await shortSkill(root);
  const { tell, watch } = teller();
  // a tracked link to a file outside the tree: a change there raises no event in it, so only a whole re-read sees it
  await Bun.write(`${root}/outside`, 'o\n');
  const fs = process.getBuiltinModule('node:fs/promises');
  await fs.symlink(`${root}/outside`, `${repository}/link.ts`);
  const git = [
    'git',
    '-c',
    'user.name=lw',
    '-c',
    'user.email=lw@example.invalid',
    '-C',
    repository,
  ];
  await Bun.$`${git} add link.ts && ${git} commit -q -m link`;
  const scopes = ['a.ts', 'link.ts'];
  await settled({ env, repository }, { scopes });
  const [stdout, stderr] = [stream(), stream()];
  const stop = new AbortController();
  const running = run([repository, ...scopes, '--forever', '--walker', 'pi', '--jobs', JOBS], {
    env,
    now: Date.now,
    signal: stop.signal,
    skill,
    stderr: banner(stderr),
    stdout: stdout.write,
    watch,
  });
  try {
    await stdout.until((text) => text.includes('idle'));
    await Bun.write(`${root}/outside`, 'changed\n');
    await Bun.write(`${repository}/untracked.txt`, 'u\n');
    await Bun.write(`${repository}/a.ts`, 'changed\n');
    tell(`${repository}/untracked.txt`, `${repository}/a.ts`);
    await stdout.until((text) => text.includes('round 2 '));
  } finally {
    stop.abort();
  }
  expect(await running).toBe(0);
  expect(count(stdout.text(), 'file a.ts 0 findings')).toBe(1);
  expect(stdout.text()).not.toContain('file link.ts');
});

test("--forever walks a file newly tracked, woken by the Git index alone, in a linked worktree whose Git directory lies outside it, and one the main Git directory's info/attributes unmarks", async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n', 'gen.ts': 'g\n' });
  const attributes = `${repository}/.git/info/attributes`;
  await Bun.write(attributes, 'gen.ts linguist-generated\n');
  const skill = await shortSkill(root);
  const worktree = `${root}/worktree`;
  await Bun.$`git -C ${repository} worktree add -q --detach ${worktree}`;
  const gitDirectory = `${repository}/.git/worktrees/worktree`;
  await settled({ env, repository: worktree }, { gitDirectory });
  const [stdout, stderr] = [stream(), stream()];
  const stop = new AbortController();
  const { tell, watch } = teller();
  const running = run([worktree, '--forever', '--walker', 'pi', '--jobs', JOBS], {
    env,
    now: Date.now,
    signal: stop.signal,
    skill,
    stderr: banner(stderr),
    stdout: stdout.write,
    watch,
  });
  try {
    await stdout.until((text) => text.includes('idle'));
    // its write an untracked path's event, dropped; then only the index changes
    await Bun.write(`${worktree}/new.ts`, 'n\n');
    await Bun.$`git -C ${worktree} add new.ts`;
    tell(`${worktree}/new.ts`, `${gitDirectory}/index`);
    await stdout.until((text) => text.includes('file new.ts 0 findings'));
    expect(stdout.text()).not.toContain('file gen.ts');
    await Bun.write(attributes, '');
    tell(attributes);
    await stdout.until((text) => text.includes('file gen.ts 0 findings'));
  } finally {
    stop.abort();
  }
  expect(await running).toBe(0);
  expect(stderr.text()).toBe('');
});

test('--forever ends by itself, cleanly, at its walk cap, no walk past it, its code 1 when a walk erred', async () => {
  const { env, repository, root } = await rig({
    'a.ts': 'a\n',
    'b.ts': 'b\n',
    'fail.ts': 'f\n',
    'later.ts': 'l\n',
  });
  const CAP = 3;
  const flags = ['--forever', '--walker', 'pi', '--jobs', SEQUENTIAL];
  expect(await invoke(env, [repository, ...flags, '--walks', String(CAP)])).toEqual({
    code: 1,
    stderr: 'line-walk: fail.ts: pi exited 3: fake: asked to fail\n',
    stdout: [
      'file a.ts 0 findings',
      'file b.ts 0 findings',
      'file fail.ts error',
      // later.ts, the top and the walk
      `${CAP} walked, 3 left unwalked: the run ended, 1 errors`,
      'round 1 not settled: 4 to walk · . · 0 files changed since',
      `ended: the walk cap, ${CAP} walks`,
      '',
    ].join('\n'),
  });
  expect(await calls(root)).toHaveLength(CAP);
});

test('--forever idle past --until, its timer stalled as by a sleeping Mac, ends at the next watch event, dropped or not, or the next wake of its timer', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  await settled({ env, repository });
  const skill = await shortSkill(root);
  const zone = Temporal.Now.timeZoneId();
  const start =
    Temporal.PlainDateTime.from('2026-01-01T09:00').toZonedDateTime(zone).epochMilliseconds;
  // the run's clock, from 09:00 as the timers run, plus the sleep `wakeBy` tells it of
  const HOUR_MS = 3_600_000;
  const { tell, watch } = teller();
  const ended = 'idle: nothing left to deepen\nended: --until 10:00\n';
  const untilSlept = async (
    wakeBy: (clock: { slept: number }) => Promise<void> | void,
  ): Promise<Run> => {
    const clock = { origin: Date.now(), slept: 0 };
    const [stdout, stderr] = [stream(), stream()];
    const argv = [repository, '--forever', '--walker', 'pi', '--jobs', JOBS, '--until', '10:00'];
    const running = run(argv, {
      env,
      now: () => start + Date.now() - clock.origin + clock.slept,
      skill,
      stderr: banner(stderr),
      stdout: stdout.write,
      watch,
    });
    await stdout.until((text) => text.includes('idle'));
    await wakeBy(clock);
    return { code: await running, stderr: stderr.text(), stdout: stdout.text() };
  };
  // an untracked file's event, which the watch drops
  const dropped = await untilSlept(async (clock) => {
    clock.slept = HOUR_MS;
    await Bun.write(`${repository}/untracked.txt`, 'u\n');
    tell(`${repository}/untracked.txt`);
  });
  expect(dropped).toMatchObject({ code: 0, stderr: '' });
  expect(dropped.stdout).toEndWith(ended);
  jest.useFakeTimers();
  try {
    // a wake a minute awake re-arms the timer; the one after the sleep ends the run, no event told
    const woken = await untilSlept((clock) => {
      jest.advanceTimersByTime(WAKE_MS);
      clock.slept = HOUR_MS;
      jest.advanceTimersByTime(WAKE_MS);
      clock.slept = 0;
    });
    expect(woken).toMatchObject({ code: 0, stderr: '' });
    expect(woken.stdout).toEndWith(ended);
  } finally {
    jest.useRealTimers();
  }
});

test('a driver SIGKILLed mid deepening: a rerun takes over its claims and finishes every focus, then rests', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  await settled({ env, repository }, { only: 'plain', scopes: ['a.ts'] });
  const skill = await shortSkill(root);
  const argv = [repository, 'a.ts', '--forever', '--walker', 'pi', '--jobs', WIDE_JOBS];
  // --forever in-process until it idles, then its signal
  const untilIdle = async (): Promise<Run> => {
    const [stdout, stderr] = [stream(), stream()];
    const stop = new AbortController();
    const running = run(argv, {
      env,
      now: Date.now,
      signal: stop.signal,
      skill,
      stderr: banner(stderr),
      stdout: stdout.write,
    });
    await stdout.until((text) => text.includes('idle'));
    stop.abort();
    return { code: await running, stderr: stderr.text(), stdout: stdout.text() };
  };
  // the driver in a process of its own, as walk.ts runs it, but on the short ladder: walk.ts's own walks twenty times as many units, each walk a process, which a loaded machine stretched past bun's 5 s
  const driver = `import { run } from ${JSON.stringify(`${SKILL}/run.ts`)};
process.exitCode = await run(${JSON.stringify(argv)}, {
  env: Bun.env,
  now: Date.now,
  skill: ${JSON.stringify(skill)},
  stderr: (text) => process.stderr.write(text),
  stdout: (text) => process.stdout.write(text),
});`;
  const child = Bun.spawn([process.execPath, '-e', driver], { env, stdout: 'pipe' });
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
  // the short ladder's file rungs
  const records = await Promise.all(
    ['line', 'file'].map(async (focus) => load(`${repository}/.git/line-walk`, 'a.ts', focus)),
  );
  expect(new Set(records.map((record) => record?.digest))).toEqual(new Set([sha256('a\n')]));
  // the walk's own deepening answered one finding
  const quiet =
    '0 walked, 0 errors\nround 1 not settled: 1 to judge · a.ts · 0 files changed since\n';
  expect(await untilIdle()).toEqual({
    code: 0,
    stderr: '',
    stdout: `${quiet}idle: nothing left to deepen\n`,
  });
  const rerun = await invoke(env, [repository, 'a.ts'], { skill });
  expect(rerun.stdout).toBe(quiet);
});

test('a torn record refuses every mode, walk.ts in one bannered line, named, never skipped', async () => {
  const { env, repository } = await rig({ 'a.ts': 'a\n' });
  const tornPath = `${repository}/.git/line-walk/units/${sha256('torn')}.json`;
  await Bun.write(tornPath, '{');
  const modes = [['--report'], ['a.ts'], ['--verdict', 'a.ts', '1@abcd', 'accept', 'r']];
  const refusals = await Promise.all(
    modes.map(async (mode) => {
      const torn = Bun.spawn([process.execPath, ENTRY, repository, ...mode], {
        env,
        stderr: 'pipe',
      });
      const [code, stderr] = await Promise.all([torn.exited, torn.stderr.text()]);
      return { code, stderr };
    }),
  );
  expect(await rejectionOf(invoke(env, [repository, '--report']))).toStartWith(
    `Error: ${tornPath} is no whole record`,
  );
  const named = new RegExp(
    `^line-walk: Error: ${RegExp.escape(tornPath)} is no whole record; remove or restore it: SyntaxError: [^\\n]+\\n$`,
    'u',
  );
  for (const { code, stderr } of refusals) {
    expect(code).toBe(1);
    expect(stderr).toMatch(named);
  }
});
