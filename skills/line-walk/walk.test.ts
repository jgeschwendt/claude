// End-to-end checks on the walker in the scratch world rig.ts makes: the driver in-process through `run`, so coverage
// reaches it; walk.ts, its entry, runs as a process: killed mid --forever, then on a corrupt ledger.
import { expect, jest, spyOn, test } from 'bun:test';
import { boolean, int, list, object, parse, string } from 'verax';
import { WAKE_MS } from './bound';
import { type Finding, load, sha256 } from './ledger';
import { snapshotOf } from './local';
import {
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
} from './rig';
import { run } from './run';
import { byCodeUnit } from './units';
import { killGroup } from './walker';

const ENTRY = `${SKILL}/walk.ts`;
const INSTALL = `${SKILL}/install.ts`;
// the walks of the short ladder (rig.ts's shortSkill) that `invoke` walks unless given a skill: stack
const SHORT_WALKS = 1;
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
// for the skill's own ladder deepened, a unit's two dozen foci
const WIDE_JOBS = '8';
// the first test's third write, one walk at a time: src/lib/plain.ts's, after README.md and src/finding.ts
const PLAIN_WRITTEN = 3;
// a mode's permission digits, in octal
const OCTAL = 8;
const PERMISSIONS = 3;
// a conflicted path's merge stages: base, ours, theirs
const STAGES = 3;
// what install.ts sets oMLX's idle unload to
const IDLE_SECONDS = 900;
const GIB = 1_073_741_824;
// each walker's default --jobs
const OPUS_JOBS = 8;
const PI_JOBS = 2;
// a test asserting the order of the calls walks one unit at a time, so they append in order; the rest spend JOBS
const SEQUENTIAL = '1';
// each walker's argv before the brief: opus read-only for real, no MCP server, hook, plugin, skill or settings file of
// the owner's loaded, and in a permission mode that never asks, so a write is denied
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
  pi: ['-p', '--no-session', '--no-mcp', '--no-approve', '--tools', 'read,grep,find,ls'],
};
// --report's last line while a proposal is open
const NEXT =
  'next: walk.ts <repo> --verdict <unit> <n>@<id> accept|reject "<reason>" | dup <unit> <m>@<id>';
// the identity prefix --report prints beside a fake finding's number, its hex: its mark names its what and proposal
const IDENTITY_SHOWN = 8;
// long enough, the JS thread held, for a fake walker that has answered to exit and be reaped off-thread
const REAPED_MS = 300;
// omlx.ts's bound on oMLX's boot, its start and its health together
const BOOT_BOUND_MS = 120_000;
// what a pi run stopped while its oMLX boots or warms says
const BOOT_STOPPED = 'stopped before oMLX was ready: nothing walked\n';
const idOf = (mark: string, rung: string, line?: number): string =>
  sha256(JSON.stringify([rung, line, `w${mark}`, `p${mark}`])).slice(0, IDENTITY_SHOWN);
// a `finding` file's three findings and the stack walk's one, by their marks
const ID = {
  file: idOf('2', 'file'),
  later: idOf('4', 'line', LATER_LINE),
  line: idOf('1', 'line', LINE),
  stack: idOf('3', 'stack'),
};
// what each walker is given of the rig's environment, and nothing else
const ENVIRONMENTS = {
  opus: ['HOME', 'PATH', 'TMPDIR', 'USER'],
  pi: ['HOME', 'OMLX_API_KEY', 'PATH', 'PI_CODING_AGENT_DIR', 'PI_OFFLINE', 'TMPDIR', 'USER'],
};
// what a pass prints, the walks' own lines left out
const unitLines = (stdout: string): string[] =>
  stdout.split('\n').filter((line) => !line.startsWith('walk '));

test.each(Object.entries(PREFIXES))(
  '%s walks files, directories deepest first, then the walks; a rerun walks nothing; a change re-walks its ancestors',
  async (walker, prefix) => {
    const { env, repository, root } = await rig({
      'README.md': '# r\n',
      'logo.bin': BINARY,
      'src/finding.ts': 'a\nb\nc\n',
      'src/lib/plain.ts': 'plain\n',
    });
    // the order on the short ladder, one walk at a time; the skill's own ladder below, its walks at once
    const skill = await shortSkill(root);
    const flags = ['--walker', walker, '--jobs', SEQUENTIAL];
    const first = await invoke(env, [repository, ...flags], { skill });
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
        `fixed point after 2 passes: ${FIRST_UNITS + 1} walked, 0 errors`,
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
      unit: 'src/lib/plain.ts',
      written: PLAIN_WRITTEN,
    });
    expect(await claimsIn(repository)).toEqual([]);

    const again = await invoke(env, [repository], { skill });
    expect(again.stdout).toBe('fixed point after 1 pass: 0 walked, 0 errors\n');

    await Bun.write(`${repository}/src/lib/plain.ts`, 'plainer\n');
    // walked at once, so in any order: the order is the first run's to show
    const changed = await invoke(env, [repository, '--walker', walker, '--jobs', JOBS], { skill });
    expect(unitLines(changed.stdout).slice(0, CHANGED_UNITS).toSorted(byCodeUnit)).toEqual([
      'directory . 0 findings',
      'directory src 0 findings',
      'directory src/lib 0 findings',
      'file src/lib/plain.ts 0 findings',
    ]);
    expect(changed.stdout).not.toContain('README.md');
    // the stack walk's open proposal waits for its verdict
    expect(changed.stdout).toContain(
      `fixed point after 2 passes: ${CHANGED_UNITS} walked, 1 awaiting verdicts`,
    );
  },
);

test(".gitattributes' linguist-generated and linguist-vendored files get no unit, still stale their directories, and are named to them; =false and unspecified mark nothing", async () => {
  const MARKED_SHOWN = 50;
  const vendored = Array.from({ length: MARKED_SHOWN + 1 })
    .keys()
    .map((at) => `vendor/v${String(at).padStart(2, '0')}.ts`)
    .toArray();
  const { env, repository, root } = await rig({
    '.gitattributes':
      'gen.ts linguist-generated\noff.ts linguist-generated=false\nvendor/** linguist-vendored\n',
    'gen.ts': 'g\n',
    'off.ts': 'o\n',
    'plain.ts': 'p\n',
    ...Object.fromEntries(vendored.map((path) => [path, 'v\n'])),
  });
  const skill = await shortSkill(root);
  const first = await invoke(env, [repository, '--jobs', SEQUENTIAL], { skill });
  const units = [
    'file .gitattributes 0 findings',
    'file off.ts 0 findings',
    'file plain.ts 0 findings',
    'directory vendor 0 findings',
    'directory . 0 findings',
  ];
  // and the short ladder's one walk
  expect(unitLines(first.stdout)).toEqual([
    ...units,
    `fixed point after 2 passes: ${units.length + 1} walked, 0 errors`,
    '',
  ]);
  const heading = 'Generated or vendored, by .gitattributes: not ours to edit';
  const made = await calls(root);
  const prompts = made.map(({ argv }) => argv.at(-1) ?? '');
  const briefOf = (unit: string): string =>
    prompts.find((prompt) => prompt.includes(`Unit: ${unit}\n`)) ?? '';
  expect(briefOf('plain.ts (file)')).not.toContain(heading);
  const vendor = briefOf('vendor (directory)');
  expect(vendor).toContain(`${heading}, never propose a change to them:\n\n- vendor/v00.ts\n`);
  expect(vendor).toContain('- vendor/v49.ts\n- … 1 more, each marked in .gitattributes\n');
  expect(vendor).not.toContain('gen.ts');
  const top = briefOf('. (directory)');
  expect(top).toContain(
    `${heading}, never propose a change to them:\n\n- gen.ts\n- vendor/v00.ts\n`,
  );
  expect(top).toContain('- … 2 more,');
  expect(top).not.toContain('- off.ts');
  expect(briefOf(`stack:. (walk)`)).toContain('\n- gen.ts\n');

  await Bun.write(`${repository}/gen.ts`, 'regenerated\n');
  const changed = await invoke(env, [repository, '--jobs', SEQUENTIAL, '--rewalk-open'], { skill });
  expect(unitLines(changed.stdout)).toEqual([
    'directory . 0 findings',
    'fixed point after 2 passes: 2 walked, 0 errors',
    '',
  ]);
});

test('reports open proposals walks first, records a verdict, refuses an unknown unit or index, forgets an open record that left the tree', async () => {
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
      `stack:src #1@${ID.stack} [stack] "w3" → "p3" ("y3")`,
      `src/deep/finding.ts #2@${ID.file} [file] "w2" → "p2" ("y2")`,
      `src/finding.ts #2@${ID.file} [file] "w2" → "p2" ("y2")`,
      `src/deep/finding.ts #1@${ID.line} [line] 3 "w1" → "p1" ("y1")`,
      `src/deep/finding.ts #3@${ID.later} [line] 6 "w4" → "p4" ("y4")`,
      `src/finding.ts #1@${ID.line} [line] 3 "w1" → "p1" ("y1")`,
      `src/finding.ts #3@${ID.later} [line] 6 "w4" → "p4" ("y4")`,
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
  expect(after.stdout).toStartWith('proposals 5 · 2 units\nsrc/deep/finding.ts #2@');
  expect(after.stdout).not.toContain('src/finding.ts #1');

  const unknown = await at([repository, '--verdict', 'nowhere.ts', '1@abcd', 'accept', 'r']);
  expect(unknown.code).toBe(1);
  expect(unknown.stderr).toContain('nowhere.ts has no finding #1 (0 findings)');
  const past = await at([repository, '--verdict', 'src/finding.ts', '4@abcd', 'accept', 'r']);
  expect(past.code).toBe(1);
  expect(past.stderr).toContain('no finding #4 (3 findings)');
  expect(await claimsIn(repository)).toEqual([]);

  await Bun.$`git -C ${repository} rm -q -r src`;
  await at([repository, 'src', '--jobs', JOBS]);
  expect(await recordFile(repository, 'src/deep/finding.ts').exists()).toBe(false);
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
    `["file",null,${JSON.stringify('w\nsly.ts #9@deadbeef [file] forged\u{1B}[2J')},${JSON.stringify('p\u{9B}31m')}]`,
  ).slice(0, IDENTITY_SHOWN);
  expect(report.stdout).toBe(
    [
      'proposals 2 · 2 units',
      `stack:sly.ts #1@${ID.stack} [stack] "w3" → "p3" ("y3")`,
      `sly.ts #1@${id} [file] ${String.raw`"w\nsly.ts #9@deadbeef [file] forged\u001b[2J"`} → ${String.raw`"p\u009b31m" ("y\u2028z")`}`,
      NEXT,
      '',
    ].join('\n'),
  );
});

test("every driver line prints a unit's name as is, or escaped when it holds what JSON escapes, so a path's newline or terminal escape can neither forge a line nor reach the terminal", async () => {
  const directory = 'e\u{1B}[2J\nx';
  const [failing, odd] = [`${directory}/fail.ts`, `${directory}/odd.ts`];
  const [gone, sly] = [`${directory}/finding.js`, `${directory}/finding.ts`];
  const shown = JSON.stringify;
  const { env, repository } = await rig(
    Object.fromEntries([failing, gone, odd, sly].map((unit) => [unit, 'a\nb\nc\n'])),
  );
  const claims = `${repository}/.git/line-walk/claims`;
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
  await Bun.$`git -C ${repository} rm -q ${gone}`;
  runs.push(await invoke(env, [repository, '--jobs', JOBS]));
  await using live = await holding(`${claims}/${sha256(sly)}`);
  runs.push(await judged(first, 'accept', 'r'));
  const told = runs.map(({ stderr, stdout }) => `${stdout}${stderr}`).join('');
  expect(told).not.toContain('\u{1B}');
  expect(
    [
      `file ${shown(failing)} error\n`,
      `line-walk: ${shown(failing)}: claude exited 3`,
      `line-walk: ${shown(odd)}: Error: flock ${claims}/`,
      `${shown(sly)} #1 accept\n`,
      `${shown(sly)} #2 accept · duplicate of ${shown(sly)} #1: r\n`,
      `line-walk: ${shown(sly)} #1 is now #${first} [line] 3 "w1" → "p1", not @0000: see --report\n`,
      `line-walk: ${shown(sly)} #1 is the original of ${shown(sly)} #2; re-judge them first\n`,
      `line-walk: ${shown(gone)} #1 is not judged; judge it before its duplicates\n`,
      `line-walk: ${shown(sly)} has no finding #9 (3 findings): see --report\n`,
      `forgot ${shown(gone)}: 3 open proposals, its unit left the tree\n`,
      `line-walk: ${shown(sly)} is being walked; judge it after\n`,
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
    return (async function* removed(): AsyncGenerator<string> {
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
    `fixed point after 2 passes: ${SHORT_WALKS + 1} walked, 0 errors\n`,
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
  await invoke(env, [repository, 'finding.ts', '--jobs', JOBS], { skill });
  const reported = await invoke(env, [repository, '--report'], { skill });
  expect(reported.stdout).toContain(`finding.ts #1@${ID.line} [line] 3 "w1" → "p1" ("y1")\n`);
  await Bun.write(`${repository}/finding.ts`, 'swap\n');
  await invoke(env, [repository, 'finding.ts', '--jobs', JOBS, '--rewalk-open'], { skill });
  const verdict = async (...words: readonly string[]): Promise<Run> =>
    invoke(env, [repository, '--verdict', 'finding.ts', ...words], { skill });
  expect(await verdict(`1@${ID.line}`, 'accept', 'r')).toEqual({
    code: 1,
    stderr: `line-walk: finding.ts #1 is now #1@${ID.later} [line] 6 "w4" → "p4", not @${ID.line}: see --report\n`,
    stdout: '',
  });
  // a dup's original is named the same way; the full identity is a prefix too
  expect(await verdict(`3@${ID.line}`, 'reject', 'moot')).toMatchObject({ code: 0 });
  const dup = await verdict(`1@${ID.later}`, 'dup', 'finding.ts', `1@${ID.line}`);
  expect(dup.stderr).toBe(
    `line-walk: finding.ts #1 is now #1@${ID.later} [line] 6 "w4" → "p4", not @${ID.line}: see --report\n`,
  );
  const full = sha256(JSON.stringify(['line', LINE, 'w1', 'p1']));
  expect(await verdict(`1@${ID.later}`, 'dup', 'finding.ts', `3@${full}`)).toMatchObject({
    code: 0,
  });
});

test("a stale record's open proposals are never walked over: the unit waits for their verdicts, counted, in a pass and --forever alike, unless --rewalk-open; a gone unit's are told", async () => {
  const { env, repository, root } = await rig({ 'finding.ts': 'a\nb\nc\n' });
  const skill = await shortSkill(root);
  const scope = [repository, 'finding.ts', '--jobs', JOBS];
  await invoke(env, scope, { skill });
  const before = await recordOf(repository, 'finding.ts');
  await Bun.write(`${repository}/finding.ts`, 'a\n');
  // finding.ts and the stack walk, the short ladder's one, hold open proposals: nothing is walked
  const waited = await invoke(env, scope, { skill });
  expect(waited).toEqual({
    code: 0,
    stderr: '',
    stdout: 'fixed point after 1 pass: 0 walked, 2 awaiting verdicts (--rewalk-open), 0 errors\n',
  });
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
  expect(stdout.text()).toStartWith(
    'fixed point after 1 pass: 0 walked, 2 awaiting verdicts (--rewalk-open), 0 errors\n',
  );
  expect(await recordOf(repository, 'finding.ts')).toEqual(before);

  const forced = await invoke(env, [...scope, '--rewalk-open'], { skill });
  expect(forced.stdout).toContain(`file finding.ts ${FOUND} findings\n`);
  expect(forced.stdout).toEndWith('fixed point after 2 passes: 2 walked, 0 errors\n');

  // gone from the worktree alone, as mid-save or mid-checkout, it is still tracked: its proposals stay
  const fs = process.getBuiltinModule('node:fs/promises');
  await fs.rm(`${repository}/finding.ts`);
  const missing = await invoke(env, [repository, '--jobs', JOBS], { skill });
  expect(missing.stdout).not.toContain('forgot');
  expect(await recordOf(repository, 'finding.ts')).toMatchObject({ unit: 'finding.ts' });
  // once Git no longer lists it, they are told and dropped
  await Bun.$`git -C ${repository} rm -q finding.ts`;
  const gone = await invoke(env, [repository, '--jobs', JOBS], { skill });
  expect(gone.stdout).toStartWith(
    `forgot finding.ts: ${FOUND} open proposals, its unit left the tree\n`,
  );
});

test("a re-walk at a new digest is briefed with the unit's judged history, the newest 30, never its open findings; a unit gone keeps it", async () => {
  const { env, repository, root } = await rig({ 'finding.ts': 'a\nb\nc\n' });
  const skill = await shortSkill(root);
  const walk = async (body: string): Promise<string> => {
    await Bun.write(`${repository}/finding.ts`, body);
    await invoke(env, [repository, '--jobs', SEQUENTIAL, '--rewalk-open'], { skill });
    const made = await calls(root);
    const prompts = made.map(({ argv }) => argv.at(-1) ?? '');
    return prompts.findLast((prompt) => prompt.includes('Unit: finding.ts (file)')) ?? '';
  };
  const earlier = "This unit's earlier proposals, open or judged; propose none of them again:";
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
  await invoke(env, [repository, '--verdict', 'finding.ts', first, 'reject', 'again'], { skill });
  const capped = await walk('a\n');
  expect(capped).not.toContain('- [line] 3 h0 → h0');
  expect(capped).toContain(`- [line] 3 h1 → h1 (reject: ${reason})\n`);
  expect(capped).toContain('- [line] 3 w1 → p1 (reject: again)\n\nThe rungs');
  const full = await recordOf(repository, 'finding.ts');
  expect(full?.history).toHaveLength(HISTORY);

  // findings of any size: each line cut to 1024 chars and the list to 16 KiB, the newest kept, so the brief's argv
  // stays bounded
  const LINE_CHARS = 1024;
  const EARLIER_CHARS = 16_384;
  // the newest lines that fit, each but the last with its newline
  const KEPT = Math.floor((EARLIER_CHARS - LINE_CHARS) / (LINE_CHARS + 1)) + 1;
  const huge = history.map((finding, at) =>
    Object.assign(structuredClone(finding), { what: `${at}`.padEnd(LINE_CHARS, 'x') }),
  );
  await Bun.write(recordFile(repository, 'finding.ts'), JSON.stringify({ ...full, history: huge }));
  const bounded = await walk('a\nb\n');
  const listed = bounded.slice(
    bounded.indexOf(earlier) + earlier.length + 2,
    bounded.indexOf('\n\nThe rungs'),
  );
  const rows = listed.split('\n');
  expect(rows[0]).toBe(
    `- … ${HISTORY - KEPT} older cut (${(HISTORY - KEPT) * (LINE_CHARS + 1) - 1} chars)`,
  );
  expect(
    rows.slice(1).map((row) => [row.length, row.at(-1), row.slice(0, row.indexOf('xx'))]),
  ).toEqual(
    Array.from({ length: KEPT }, (_unused, at) => [
      LINE_CHARS,
      '…',
      `- [line] 3 ${HISTORY - KEPT + at}`,
    ]),
  );

  await Bun.$`git -C ${repository} rm -q -f finding.ts`;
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
  // the short ladder's file rungs
  expect(astray).toStartWith(
    'line-walk: astray.ts: malformed walk (findings.0.rung: Expected Rung: line | file, received "stack"): ',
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
    `fixed point after 2 passes: ${SHORT_WALKS + ERROR_UNITS} walked, ${ERRORS} errors`,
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
    const walked = await invoke(env, [repository, 'braces.ts', '--walker', 'pi', '--passes', '1']);
    expect(walked.stderr).toStartWith('line-walk: braces.ts: malformed walk (');
    const tried = parses.mock.calls.filter(([text]) => text.startsWith('{"a":'));
    // of the ATTEMPTS starts scanned, the last alone, `{"a":}`, closes
    expect(tried).toEqual([['{"a":}']]);
  } finally {
    parses.mockRestore();
  }
});

/**
fake-omlx.ts's log for the rig at `state`: its start record, then its chats and `term`
*/
const startShape = object('Start', {
  argv: list(string()),
  home: string(),
  isKeyed: boolean(),
  pid: int(),
});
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
  // installed afresh into this HOME, not the rig's copy
  fs.rmSync(state, { recursive: true });
  expect(await installed(env)).toMatchObject({ code: 0, stderr: '' });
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
  expect(await invoke(env, [repository, '--walker', 'pi'], { skill: SKILL })).toEqual({
    code: 1,
    stderr: `line-walk: ${state} is not installed from ${SKILL}/local: run bun ${SKILL}/install.ts\n`,
    stdout: '',
  });
  expect(await omlxCalls(state)).toHaveLength(rest.length + 1);
});

test('a pi run fails loudly, never retrying, when its oMLX exits before it starts, does not start, answers health or the warm other than 200 (the memory guard named), or dies mid-run, which ends the run', async () => {
  const { env, repository, root, state } = await rig({
    'a.ts': 'a\n',
    'b.ts': 'b\n',
    'hang.ts': 'h\n',
  });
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
    stderr: `line-walk: oMLX's memory guard refused ${ROSTER[0].id} (507): past the ceiling --memory-guard-gb pins, which counts no other process: {"choices":[{"message":{"content":"ok"}}]}\n`,
    stdout: '',
  });
  // a health that never answers is bounded by what is left of the boot's 120 s
  jest.useFakeTimers();
  try {
    const { watch } = process.getBuiltinModule('node:fs');
    using watching = new DisposableStack();
    const asked = Promise.withResolvers<boolean>();
    const watcher = watch(`${state}/base`, (_event, name) => {
      void (name === 'calls' ? omlxCalls(state) : Promise.resolve([])).then((logged) => {
        if (logged.includes('health')) {
          asked.resolve(true);
        }
      });
    });
    watching.defer(() => {
      watcher.close();
    });
    const stalled = walk('stall');
    await asked.promise;
    jest.advanceTimersByTime(BOOT_BOUND_MS);
    expect(await stalled).toEqual({
      code: 1,
      stderr: 'line-walk: oMLX did not answer its health in 120 s of boot\n',
      stdout: '',
    });
  } finally {
    jest.useRealTimers();
  }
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
    // stopped during the boot: drained, nothing walked, no failure
    expect(await walk('mute', stop.signal)).toEqual({ code: 0, stderr: '', stdout: BOOT_STOPPED });
  }
  // a run aborted before it began waits for no start
  expect(await walk('mute', AbortSignal.abort())).toEqual({
    code: 0,
    stderr: '',
    stdout: BOOT_STOPPED,
  });
  // the death ends the run: no unit after the dying walk is started, none of 10 passes spent re-throwing the abort
  // ⁅measured 2026-12-21 · 23 units re-thrown a pass to --passes' 10, 0.5 s quiet, past bun's 5 s at load 8⁆
  const died = await walk('die');
  expect(died.code).toBe(1);
  expect(died.stderr).toContain('line-walk: oMLX exited 9 mid-run: ');
  expect(died.stdout).toBe(
    'file a.ts error\nstopped short of the fixed point after 1 pass: 1 walked, 1 errors\n',
  );
  // oMLX killed under a walk in flight: the walk it ends errs, never reads as the run's stop
  await Promise.all([Bun.write(`${state}/base/mode`, ''), Bun.write(`${state}/base/calls`, '')]);
  using dying = new DisposableStack();
  const hung = watch(root, (_event, name) => {
    if (name === 'hang-pids') {
      void omlxCalls(state).then(([started]) => {
        process.kill(parse(started, startShape).pid, 'SIGKILL');
      });
    }
  });
  dying.defer(() => {
    hung.close();
  });
  const killed = await invoke(env, [repository, 'hang.ts', '--walker', 'pi', '--jobs', SEQUENTIAL]);
  expect(killed.code).toBe(1);
  expect(killed.stderr).toContain('line-walk: hang.ts: pi ended by SIGKILL (its oMLX died): ');
  expect(killed.stdout).toStartWith('file hang.ts error\n');
});

test("a pi run waits for uvicorn's bind line, not its lifespan's; a throw while oMLX readies (a refused health) stops it first, so the driver exits; a stop mid-warm-up drains it and exits 0, nothing walked", async () => {
  const { env, repository, state } = await rig({ 'a.ts': 'a\n' });
  const argv = [repository, 'a.ts', '--walker', 'pi', '--jobs', SEQUENTIAL];
  const { watch } = process.getBuiltinModule('node:fs');
  // the fake oMLX's pid, from its start record, and whether it is gone (a zombie counts: reaped by its new parent)
  const stoppedOf = async (): Promise<[unknown, boolean]> => {
    const logged = await omlxCalls(state);
    const { pid } = parse(logged[0], startShape);
    const states = await Bun.$`/bin/ps -o stat= -p ${pid}`.nothrow().text();
    return [logged.at(-1), states.trim() === '' || states.includes('Z')];
  };
  const walk = async (mode: string): Promise<string> => {
    await Promise.all([
      Bun.write(`${state}/base/mode`, mode),
      Bun.write(`${state}/base/calls`, ''),
    ]);
    return rejectionOf(invoke(env, argv));
  };
  // bound half a second after its lifespan line: a health asked at that line is refused
  expect(await walk('late')).toBe('');
  expect(await walk('deaf')).toStartWith('TypeError: ECONNREFUSED');
  expect(await stoppedOf()).toEqual(['term', true]);
  const stop = new AbortController();
  {
    using watching = new DisposableStack();
    const watcher = watch(`${state}/base`, (_event, name) => {
      void (name === 'calls' ? omlxCalls(state) : Promise.resolve([])).then((logged) => {
        if (logged.includes('chat 1')) {
          stop.abort();
        }
      });
    });
    watching.defer(() => {
      watcher.close();
    });
    await Promise.all([
      Bun.write(`${state}/base/mode`, 'hold'),
      Bun.write(`${state}/base/calls`, ''),
    ]);
    expect(await invoke(env, argv, { signal: stop.signal })).toEqual({
      code: 0,
      stderr: '',
      stdout: BOOT_STOPPED,
    });
  }
  expect(await stoppedOf()).toEqual(['term', true]);
  // walk.ts stopped mid-warm-up drains, its oMLX stopped, and exits 0 as any stop does
  await Promise.all([
    Bun.write(`${state}/base/mode`, 'hold'),
    Bun.write(`${state}/base/calls`, ''),
  ]);
  const child = Bun.spawn([process.execPath, ENTRY, ...argv], {
    env,
    stderr: 'pipe',
    stdout: 'pipe',
  });
  try {
    const warming = Promise.withResolvers<boolean>();
    using watching = new DisposableStack();
    const watcher = watch(`${state}/base`, () => {
      void omlxCalls(state).then((logged) => {
        if (logged.includes('chat 1')) {
          warming.resolve(true);
        }
      });
    });
    watching.defer(() => {
      watcher.close();
    });
    await warming.promise;
    child.kill('SIGTERM');
    const ended = await Promise.all([child.exited, child.stderr.text(), child.stdout.text()]);
    expect(ended).toEqual([
      0,
      'line-walk: SIGTERM: stopping, the walks in flight ended\n',
      BOOT_STOPPED,
    ]);
  } finally {
    child.kill('SIGKILL');
  }
  expect(await stoppedOf()).toEqual(['term', true]);
});

test("one pi run at a time, by the state directory's run lock, the second refused naming the holder; none boots oMLX short of free memory for the incumbent and a margin, nor reads a garbled vm_stat", async () => {
  const { env, repository, state } = await rig({ 'a.ts': 'a\n' });
  const argv = [repository, 'a.ts', '--walker', 'pi', '--jobs', JOBS];
  {
    await using live = await holding(`${state}/run.lock`);
    expect(await invoke(env, argv)).toEqual({
      code: 1,
      stderr: `line-walk: another pi run holds ${state}/run.lock (pid ${live.pid}); one local run at a time\n`,
      stdout: '',
    });
  }
  expect(await omlxCalls(state)).toEqual([]);
  // the file a killed holder left, its lock gone with it, is taken over and let go
  await Bun.write(`${state}/run.lock`, '1');
  expect(await invoke(env, argv)).toMatchObject({ code: 0, stderr: '' });
  expect(await Bun.file(`${state}/run.lock`).exists()).toBe(false);

  const before = await omlxCalls(state);
  const MARGIN_GIB = 4;
  const short = await invoke({ ...env, LW_FREE: '1' }, argv);
  expect(short).toEqual({
    code: 1,
    stderr: `line-walk: 0.0 GiB free, below ${ROSTER[0].id} (0.0 GiB) and a ${MARGIN_GIB} GiB margin: another model may be loaded, rift's perhaps; free it, then walk again\n`,
    stdout: '',
  });
  expect(await rejectionOf(invoke({ ...env, LW_FREE: 'many' }, argv))).toStartWith(
    'Error: vm_stat exited 0 without its page size and free, inactive, speculative pages: ',
  );
  expect(await omlxCalls(state)).toHaveLength(before.length);
  expect(await Bun.file(`${state}/run.lock`).exists()).toBe(false);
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
  expect(hung.stderr).toStartWith('line-walk: hang.ts: claude ended by SIGKILL (timeout 1 s)');
  expect(hung.stdout).toContain('walk stack:hang.ts 1 findings');
  expect(hung.stdout).not.toContain('directory');
});

test.each(['SIGTERM', 'SIGINT', 'SIGHUP'] as const)(
  'walk.ts stopped by %s kills its walker and what the walker spawned, leaves its unit unwalked, and exits 0 once drained',
  async (name) => {
    const { env, repository, root } = await rig({ 'hang.ts': 'h\n' });
    const { watch } = process.getBuiltinModule('node:fs');
    const pids = Promise.withResolvers<string>();
    {
      using watching = new DisposableStack();
      const watcher = watch(root, (_event, file) => {
        if (file === 'hang-pids') {
          void Bun.file(`${root}/hang-pids`).text().then(pids.resolve);
        }
      });
      watching.defer(() => {
        watcher.close();
      });
      const argv = [ENTRY, repository, 'hang.ts', '--jobs', SEQUENTIAL];
      const child = Bun.spawn([process.execPath, ...argv], {
        env,
        stderr: 'pipe',
        stdout: 'pipe',
      });
      const told = await pids.promise;
      const walking = told.trim().split(' ');
      child.kill(name);
      const [code, stdout, stderr] = await Promise.all([
        child.exited,
        child.stdout.text(),
        child.stderr.text(),
      ]);
      // exited by itself, not by the signal, the walk in flight stopped, not erred, and nothing saved
      expect(child.signalCode).toBeNull();
      expect([code, stderr, stdout]).toEqual([
        0,
        `line-walk: ${name}: stopping, the walks in flight ended\n`,
        'stopped short of the fixed point after 1 pass: 0 walked, 0 errors\n',
      ]);
      expect(await recordOf(repository, 'hang.ts')).toBeUndefined();
      // each gone, or a zombie its new parent has yet to reap
      const states = await Bun.$`/bin/ps -o stat= -p ${walking.join(',')}`.nothrow().text();
      expect(
        states.split('\n').filter((state) => state.trim() !== '' && !state.includes('Z')),
      ).toEqual([]);
    }
  },
);

test("walk.ts SIGKILLed mid walk: the run's watchdog reads the driver's death and kills the walker and what it spawned", async () => {
  const { env, repository, root } = await rig({ 'hang.ts': 'h\n' });
  // the walker and its child hold the FIFO open: `cat` reads its end, and exits, once both are dead
  await Bun.$`mkfifo ${`${root}/death`}`;
  const reader = Bun.spawn(['/bin/cat', `${root}/death`], { stdout: 'ignore' });
  const { watch } = process.getBuiltinModule('node:fs');
  const walking = Promise.withResolvers<boolean>();
  using watching = new DisposableStack();
  const watcher = watch(root, (_event, file) => {
    if (file === 'hang-pids') {
      walking.resolve(true);
    }
  });
  watching.defer(() => {
    watcher.close();
  });
  const child = Bun.spawn([process.execPath, ENTRY, repository, 'hang.ts', '--jobs', SEQUENTIAL], {
    env,
    stdout: 'ignore',
  });
  await walking.promise;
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
  const walked = await invoke(env, [repository, 'stray.ts', '--jobs', SEQUENTIAL, '--passes', '1']);
  expect(walked.stdout).toStartWith('file stray.ts 0 findings\n');
  // bounded by the test's own timeout, far short of the minute the child sleeps
  expect(await reader.exited).toBe(0);
});

test('an abort kills the walk in flight, and a --forever run ends on a signal aborted before it began', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n', 'hang.ts': 'h\n' });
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
    expect(aborted).toEqual({
      code: 0,
      stderr: '',
      stdout: 'stopped short of the fixed point after 1 pass: 0 walked, 0 errors\n',
    });
    expect(await recordOf(repository, 'hang.ts')).toBeUndefined();
  }
  const early = await invoke(env, [repository, 'hang.ts', '--forever', '--walker', 'pi'], {
    signal: AbortSignal.abort(),
  });
  expect(early).toEqual({ code: 0, stderr: '', stdout: BOOT_STOPPED });
  // an abort just after a walker exited, before Bun told its exit: the group gone, the kill finds nothing to end and
  // the walk stands
  const late = new AbortController();
  const fs = process.getBuiltinModule('node:fs');
  fs.rmSync(`${root}/calls`);
  {
    using watching = new DisposableStack();
    const watcher = watch(root, (_event, name) => {
      // the removal's own event finds no file
      if (name !== 'calls' || late.signal.aborted || !fs.existsSync(`${root}/calls`)) {
        return;
      }
      Bun.sleepSync(REAPED_MS);
      late.abort();
    });
    watching.defer(() => {
      watcher.close();
    });
    const argv = [repository, 'a.ts', '--jobs', SEQUENTIAL];
    const stood = await invoke(env, argv, { signal: late.signal });
    expect(stood.stderr).toBe('');
    expect(stood.stdout).toStartWith('file a.ts 0 findings\n');
  }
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
    'fixed point after 2 passes: 2 walked, 1 claimed elsewhere, 0 errors\n',
  );
  expect(await claimsIn(repository)).toEqual([sha256('live.ts')]);
  const held = await invoke(env, [repository, '--verdict', 'live.ts', '1@abcd', 'accept', 'r']);
  expect(held).toEqual({
    code: 1,
    stderr: 'line-walk: live.ts is being walked; judge it after\n',
    stdout: '',
  });
  // a FIFO takes no flock
  await Bun.$`mkfifo ${`${claims}/${sha256('odd.ts')}`}`;
  const odd = await invoke(env, [repository, 'odd.ts', '--jobs', JOBS, '--passes', '1'], { skill });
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
  const walked = await invoke(env, [repository, 'jam.ts', '--jobs', SEQUENTIAL, '--passes', '1'], {
    skill,
  });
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
  expect(refused.find(({ stderr }) => stderr.includes('or dup, not'))?.stderr).toStartWith(
    'line-walk: --verdict takes accept, reject or dup, not maybe\n',
  );
  // a missing reason, a bad <n>, an <n> without its identity, a missing <m> and an <m> without its identity
  const MISFORMED = 5;
  const forms = refused.filter(({ stderr }) =>
    stderr.startsWith('line-walk: --verdict takes <unit> <n>@<id> accept|reject <reason> or'),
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
  // --forever on opus, named or by default; --until or --walks without --forever; a bad time; a bad cap
  expect([
    said('--forever walks without end on --walker pi alone: opus walks on demand\n'),
    said('--until and --walks bound --forever; give them with it\n'),
    said('--until takes a local time HH:MM, not 24:00\n'),
    said('--walks takes a whole number from 1, not 0\n'),
  ]).toEqual([2, 2, 1, 1]);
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
  expect(missing.stderr).toContain(
    'line-walk: a.ts: Error: Executable not found in $PATH: "claude"\n',
  );
  const bounded = await invoke(env, [repository, '--passes', '1', '--jobs', JOBS]);
  expect(bounded).toMatchObject({
    code: 1,
    stderr: 'line-walk: no fixed point after 1 pass: raise --passes, or stop what keeps changing\n',
  });
});

test("a record is flushed to the drive before its rename, F_FULLFSYNC, and a flush refused is the walk's error, never a record renamed in", async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const skill = await shortSkill(root);
  const units = `${repository}/.git/line-walk/units`;
  // the part file this process would write a.ts's record to, a link to a device no flush reaches
  const part = `${units}/${sha256('a.ts')}.json.${process.pid}.part`;
  await process.getBuiltinModule('node:fs/promises').mkdir(units, { recursive: true });
  await process.getBuiltinModule('node:fs/promises').symlink('/dev/null', part);
  const walked = await invoke(env, [repository, 'a.ts', '--jobs', SEQUENTIAL, '--passes', '1'], {
    skill,
  });
  expect(walked.stderr).toStartWith(
    `line-walk: a.ts: Error: F_FULLFSYNC ${part} failed with errno 19\n`,
  );
  expect(await recordFile(repository, 'a.ts').exists()).toBe(false);
});

test('a walk that threw leaves no record, yet is walked once a run: a read-only ledger costs one walker call a unit, not one a pass', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const skill = await shortSkill(root);
  const units = `${repository}/.git/line-walk/units`;
  const fs = process.getBuiltinModule('node:fs/promises');
  const READ_ONLY = 0o555;
  await fs.mkdir(units, { recursive: true });
  await fs.chmod(units, READ_ONLY);
  // a.ts, the top directory and the one walk
  const UNITS = 3;
  const walked = await invoke(env, [repository, '--passes', '3', '--jobs', JOBS], { skill });
  expect(walked.code).toBe(1);
  expect(walked.stdout).toBe(`fixed point after 2 passes: ${UNITS} walked, ${UNITS} errors\n`);
  expect(count(walked.stderr, 'EACCES')).toBe(UNITS);
  expect(await calls(root)).toHaveLength(UNITS);
});

test('--forever holds no history: as many promises live at its last deepening round as at an early one', async () => {
  // two files' 9 rounds, the last 7 past the early sample, well clear of the noise; each file costs about 0.8 s
  // ⁅measured 2026-12-21 · three files 2.43 s in the suite, twelve 4.03 s alone and a timeout in the gate at load 23⁆
  const FILES = 2;
  const { env, repository, root } = await rig(
    Object.fromEntries(Array.from({ length: FILES }, (_unused, at) => [`f${at}.ts`, `${at}\n`])),
  );
  const skill = await shortSkill(root);
  const { heapStats } = await import('bun:jsc');
  // the rounds sampled, each told by its one deepening line: an early one, and the last, after each file's foci (its
  // two rungs and structure), the directory's two and the walk's one
  const EARLY = 2;
  const FOCI = 3;
  const LAST = FILES * FOCI + FOCI;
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
  const skill = await shortSkill(root);
  const [stdout, stderr, forgotten] = [stream(), stream(), stream()];
  const stop = new AbortController();
  const orphan = { digest: 'd', findings: [], unit: 'gone.ts' };
  // the ledger's units watched before the run starts: on macOS, a watch begun mid-run beside the run's recursive one
  // lost the change's event, so the round never came ⁅measured 2026-12-19 · 3 of 15 runs hung with the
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
  const running = run([repository, '--forever', '--walker', 'pi', '--jobs', JOBS], {
    env,
    now: Date.now,
    signal: stop.signal,
    skill,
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
    // a round seen in flight by the open record of a unit outside the tree that it forgets
    await Bun.write(recordFile(repository, orphan.unit), JSON.stringify(orphan));
    look.isArmed = true;
    await Bun.write(`${repository}/a.ts`, 'once more\n');
    await forgotten.until((text) => text !== '');
  } finally {
    stop.abort();
  }
  expect(await running).toBe(1);
});

test('--forever digests the tree once, then re-reads only the tracked paths its watch saw change, dropping events for untracked ones', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const skill = await shortSkill(root);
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
  const [stdout, stderr] = [stream(), stream()];
  const stop = new AbortController();
  const running = run([repository, '--forever', '--walker', 'pi', '--jobs', JOBS], {
    env,
    now: Date.now,
    signal: stop.signal,
    skill,
    stderr: banner(stderr),
    stdout: stdout.write,
  });
  try {
    await stdout.until((text) => text.includes('idle'));
    await Bun.write(`${root}/outside`, 'changed\n');
    await Bun.write(`${repository}/untracked.txt`, 'u\n');
    await Bun.write(`${repository}/a.ts`, 'changed\n');
    await stdout.until((text) => count(text, 'idle') === 2);
  } finally {
    stop.abort();
  }
  expect(await running).toBe(0);
  expect(count(stdout.text(), 'file a.ts 0 findings')).toBe(2);
  expect(count(stdout.text(), 'file link.ts 0 findings')).toBe(1);
});

test('--forever walks a file newly tracked, woken by the Git index alone, in a linked worktree whose Git directory lies outside it', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const skill = await shortSkill(root);
  const worktree = `${root}/worktree`;
  await Bun.$`git -C ${repository} worktree add -q --detach ${worktree}`;
  const [stdout, stderr] = [stream(), stream()];
  const stop = new AbortController();
  const running = run([worktree, '--forever', '--walker', 'pi', '--jobs', JOBS], {
    env,
    now: Date.now,
    signal: stop.signal,
    skill,
    stderr: banner(stderr),
    stdout: stdout.write,
  });
  try {
    await stdout.until((text) => text.includes('idle'));
    // its write an untracked path's event, dropped; then only the index changes
    await Bun.write(`${worktree}/new.ts`, 'n\n');
    await Bun.$`git -C ${worktree} add new.ts`;
    await stdout.until((text) => text.includes('file new.ts 0 findings'));
  } finally {
    stop.abort();
  }
  expect(await running).toBe(0);
  expect(stderr.text()).toBe('');
});

test('--forever ends by itself, cleanly: at its walk cap, no walk past it, its code 1 when a walk erred; at --until, local time from the run clock, read before oMLX boots and before each walk, its walks in flight ended unwalked', async () => {
  const { env, repository, root } = await rig({
    'a.ts': 'a\n',
    'b.ts': 'b\n',
    'fail.ts': 'f\n',
    'hang.ts': 'h\n',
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
      `stopped short of the fixed point after 1 pass: ${CAP} walked, 1 errors`,
      `ended: the walk cap, ${CAP} walks`,
      '',
    ].join('\n'),
  });
  expect(await calls(root)).toHaveLength(CAP);

  // the run's clock in this process's zone, started at `time` and running, its reads after the first `boot` ms on, as
  // an oMLX boot that long would leave them
  const zone = Temporal.Now.timeZoneId();
  const clockAt = (time: string, boot = 0): (() => number) => {
    const [start, origin] = [
      Temporal.PlainDateTime.from(`2026-01-01T${time}`).toZonedDateTime(zone).epochMilliseconds,
      Date.now(),
    ];
    const reads = { count: 0 };
    return () => {
      reads.count += 1;
      return start + Date.now() - origin + (reads.count > 1 ? boot : 0);
    };
  };
  const until = [repository, ...flags, '--until', '10:00'];
  const ended =
    'stopped short of the fixed point after 1 pass: 0 walked, 0 errors\nended: --until 10:00\n';
  // a second before 10:00 and a two-second boot: the deadline passed while oMLX booted, so nothing is walked
  const BOOT_MS = 2000;
  expect(await invoke(env, until, { now: clockAt('09:59:59', BOOT_MS) })).toEqual({
    code: 0,
    stderr: '',
    stdout: ended,
  });
  expect(await calls(root)).toHaveLength(CAP);
  // the deadline comes mid-walk, its timer advanced once hang.ts's walker runs: the walk is ended, its unit left
  // unwalked, not erred
  // from 09:59:59.700 to 10:00
  const TO_DEADLINE_MS = 300;
  jest.useFakeTimers();
  try {
    const { watch } = process.getBuiltinModule('node:fs');
    using watching = new DisposableStack();
    const walking = Promise.withResolvers<string>();
    const watcher = watch(root, (_event, name) => {
      if (name === 'calls') {
        walking.resolve(name);
      }
    });
    watching.defer(() => {
      watcher.close();
    });
    const running = invoke(env, [...until, 'hang.ts', '--timeout', '60'], {
      now: clockAt('09:59:59.700'),
    });
    await walking.promise;
    jest.advanceTimersByTime(TO_DEADLINE_MS);
    expect(await running).toEqual({ code: 0, stderr: '', stdout: ended });
  } finally {
    jest.useRealTimers();
  }
  expect(await recordOf(repository, 'hang.ts')).toBeUndefined();
  // at 10:00 itself, the next 10:00 is tomorrow's, so the cap ends it
  const tomorrow = await invoke(env, [...until, '--walks', '1'], { now: clockAt('10:00') });
  expect(tomorrow.stdout).toBe(
    'file fail.ts error\nstopped short of the fixed point after 1 pass: 1 walked, 1 errors\nended: the walk cap, 1 walks\n',
  );
});

test('--forever idle past --until, its timer stalled as by a sleeping Mac, ends at the next watch event, dropped or not, or the next wake of its timer', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const skill = await shortSkill(root);
  const zone = Temporal.Now.timeZoneId();
  const start =
    Temporal.PlainDateTime.from('2026-01-01T09:00').toZonedDateTime(zone).epochMilliseconds;
  // the run's clock, from 09:00 as the timers run, plus the sleep `wakeBy` tells it of
  const HOUR_MS = 3_600_000;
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
    });
    await stdout.until((text) => text.includes('idle'));
    await wakeBy(clock);
    return { code: await running, stderr: stderr.text(), stdout: stdout.text() };
  };
  // an untracked file's event, which the watch drops
  const dropped = await untilSlept(async (clock) => {
    clock.slept = HOUR_MS;
    await Bun.write(`${repository}/untracked.txt`, 'u\n');
  });
  expect(dropped).toMatchObject({ code: 0, stderr: '' });
  expect(dropped.stdout).toEndWith(ended);
  await Bun.$`rm -rf ${repository}/.git/line-walk ${repository}/untracked.txt`;
  jest.useFakeTimers();
  try {
    // a wake a minute awake re-arms the timer; the one after the sleep ends the run. The sleep is seen by that wake
    // alone, so a late watch event cannot be what ends it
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
  const skill = await shortSkill(root);
  const argv = [repository, '--forever', '--walker', 'pi', '--jobs', WIDE_JOBS];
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
  // the driver in a process of its own, as walk.ts runs it, but on the short ladder: walk.ts's own walks twenty
  // times as many units, each walk a process, which a loaded machine stretched past bun's 5 s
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
  // the short ladder's file rungs and structure
  const records = await Promise.all(
    ['line', 'file', 'structure'].map(async (focus) =>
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
  const rerun = await invoke(env, [repository], { skill });
  expect(rerun.stdout).toBe('fixed point after 1 pass: 0 walked, 0 errors\n');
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
