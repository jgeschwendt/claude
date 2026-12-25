// End-to-end checks on proposals awaiting their verdicts and --verdict naming a unit as --report printed it, the driver
// in-process through `run` on the rig's fake walkers.
import { expect, test } from 'bun:test';
import { NUL } from './characters';
import { type Finding, type UnitRecord, identityOf, ledgerOf, load, save, sha256 } from './ledger';
import { numbered } from './report';
import { calls, invoke, recordOf, rig } from './rig';
import type { Environment } from './units';

test("--verdict takes a unit by the escaped name --report printed, a duplicate's original too, and a raw name as is", async () => {
  // a tab, which --report escapes, and a leading quote, which it escapes too yet a judge may type raw
  const [tabbed, quoted] = ['t\tab/finding.ts', '"q/finding.ts'];
  const { env, repository } = await rig({ [quoted]: 'q\n', [tabbed]: 't\n' });
  await invoke(env, [repository]);
  const report = await invoke(env, [repository, '--report']);
  // each row's unit as printed, then its `#<n>@<id>`
  const rows = report.stdout.split('\n').map((line) => {
    const { ref = '', unit = '' } =
      /^(?<unit>".*") #(?<ref>\d+@[\da-f]+) /u.exec(line)?.groups ?? {};
    return { ref, unit };
  });
  const refOf = (unit: string, number: number): string =>
    rows.find((row) => row.unit === JSON.stringify(unit) && row.ref.startsWith(`${number}@`))
      ?.ref ?? '';
  const printed = JSON.stringify(tabbed);
  const judged = [
    await invoke(env, [repository, '--verdict', printed, refOf(tabbed, 1), 'accept', 'r']),
    await invoke(env, [
      repository,
      '--verdict',
      printed,
      refOf(tabbed, 2),
      'dup',
      printed,
      refOf(tabbed, 1),
    ]),
    await invoke(env, [repository, '--verdict', quoted, refOf(quoted, 1), 'reject', 'r']),
  ];
  expect(judged.map(({ code, stderr, stdout }) => [code, stderr, stdout])).toEqual([
    [0, '', `${printed} #1 accept\n`],
    [0, '', `${printed} #2 accept · duplicate of ${printed} #1: r\n`],
    [0, '', `${JSON.stringify(quoted)} #1 reject\n`],
  ]);
});

test("a unit's findings are numbered the plain walk's first, then each focus's by its write count, one before the count as the oldest, equal ones by name", () => {
  const findings = [{ proposal: 'p', rung: 'file', what: 'w', why: 'y' }];
  const records = (['line', 'file', undefined, 'block', 'type'] as const).map((focus) => ({
    digest: 'd',
    findings,
    focus,
    unit: 'a.ts',
    written: focus === 'line' || focus === 'file' ? undefined : 1,
  }));
  const names = numbered(records).map(({ number, record }) => `${number} ${record.focus}`);
  expect(names).toEqual(['1 undefined', '2 file', '3 line', '4 block', '5 type']);
  expect(numbered(records.toReversed()).map(({ record }) => record.focus)).toEqual([
    undefined,
    'file',
    'line',
    'block',
    'type',
  ]);
  // units in code-unit order, whichever was walked first and on whatever focus
  const units = ['b.ts', 'a.ts', 'B.ts'].map((unit, written) => ({
    digest: 'd',
    findings,
    focus: written === 0 ? undefined : 'line',
    unit,
    written,
  }));
  expect(numbered(units).map(({ record }) => record.unit)).toEqual(['B.ts', 'a.ts', 'b.ts']);
});

test("a walk that errs under --rewalk-open keeps the open proposals it was to walk over: reported still, and left for their verdicts by the next run; a judged one stays the history's", async () => {
  const { env, repository, root } = await rig({ 'finding.ts': 'a\nb\nc\n' });
  const argv = [repository, 'finding.ts', '--jobs', '1'];
  await invoke(env, argv);
  const before = await recordOf(repository, 'finding.ts');
  const [first, ...open] = before?.findings ?? [];
  const line = `1@${first === undefined ? '' : identityOf(first)}`;
  await invoke(env, [repository, '--verdict', 'finding.ts', line, 'reject', 'moot']);
  await Bun.write(`${repository}/finding.ts`, 'changed\n');
  // a walker out of its limit, whatever the unit
  await Bun.write(`${root}/bin/claude`, '#!/bin/sh\necho "usage limit reached" >&2\nexit 1\n');
  await Bun.$`chmod 755 ${root}/bin/claude`;
  const failed = await invoke(env, [...argv, '--rewalk-open']);
  expect(failed.code).toBe(1);
  expect(failed.stderr).toContain('finding.ts: claude exited 1: usage limit reached\n');
  const after = await recordOf(repository, 'finding.ts');
  expect(after).toMatchObject({
    digest: sha256('changed\n'),
    error: 'claude exited 1: usage limit reached',
    history: [{ reason: 'moot', verdict: 'reject' }],
  });
  expect([open.length, after?.findings]).toEqual([2, open]);
  const report = await invoke(env, [repository, '--report']);
  expect(report.stdout).toStartWith('proposals 3 · 2 units\n');
  // the unit and the stack walk, erred and open: never walked over without the flag
  const next = await invoke(env, argv);
  expect(next.stdout).toBe(
    '0 walked, 2 awaiting verdicts (--rewalk-open), 0 errors\nround 2 not settled: 2 to walk · finding.ts · 0 files changed since\n',
  );
});

// a `finding` file's walks as a ledger from before findings were weighed and rounds were kept holds them, deepened: its plain
// record (its first finding judged, the rest open, written before the write count), its two rungs' and a focus since dropped,
// `structure`, the top's directory's and its `structure`, and the stack walk's plain and deepened records, each at its write count
const NEXT =
  'next: walk.ts <repo> --verdict <unit> <n>@<id> accept|reject "<reason>" | dup <unit> <m>@<id>';
const LINE = 3;
const LATER_LINE = 6;
const IDENTITY_SHOWN = 8;
const finding = (rung: string, mark: string, line?: number): Finding => ({
  line,
  proposal: `p${mark}`,
  rung,
  what: `w${mark}`,
  why: `y${mark}`,
});
const weighed = (mark: string): Finding => ({ ...finding('file', mark), weight: 'structure' });
const idOf = (mark: string, rung: string, line?: number): string =>
  identityOf(finding(rung, mark, line)).slice(0, IDENTITY_SHOWN);
// in write order: the plain record of finding.ts first, written before the count began, each after it at its place
const RECORDS: readonly Omit<UnitRecord, 'written'>[] = [
  {
    digest: 'f',
    findings: [
      { ...finding('line', '1', LINE), reason: 'fewer tokens', verdict: 'accept' },
      finding('file', '2'),
      finding('line', '4', LATER_LINE),
    ],
    unit: 'finding.ts',
  },
  { digest: 'd', findings: [], unit: '.' },
  { digest: 'd', findings: [finding('stack', '3')], unit: 'stack:.' },
  { digest: 'f', findings: [finding('line', 'line')], focus: 'line', unit: 'finding.ts' },
  { digest: 'f', findings: [finding('file', 'file')], focus: 'file', unit: 'finding.ts' },
  {
    digest: 'f',
    findings: [finding('structure', 'structure')],
    focus: 'structure',
    unit: 'finding.ts',
  },
  { digest: 'd', findings: [], focus: 'directory', unit: '.' },
  { digest: 'd', findings: [], focus: 'structure', unit: '.' },
  { digest: 'd', findings: [finding('stack', '3')], focus: 'stack', unit: 'stack:.' },
];
/**
a rig whose ledger holds RECORDS, each written at its place (the first at none); `isTied`, finding.ts's file focus at
its line focus's count, the one before it; its environment and repository
*/
const deepened = async (isTied = false): Promise<{ env: Environment; repository: string }> => {
  const { env, repository } = await rig({ 'finding.ts': 'a\nb\nc\n' });
  const state = await ledgerOf(`${repository}/.git`);
  await Promise.all(
    RECORDS.map(async (record, at) => {
      const written = isTied && record.focus === 'file' ? at : at + 1;
      return save(state, { ...record, written: at === 0 ? undefined : written });
    }),
  );
  return { env, repository };
};

test("--report numbers a unit's open findings across its records: the plain walk's first, then each focus's by write count", async () => {
  const { env, repository } = await deepened();
  const report = await invoke(env, [repository, '--report']);
  expect(report.stdout).toBe(
    [
      'proposals 7 · 2 units',
      `stack:. #1@${idOf('3', 'stack')} [stack] "w3" → "p3" ("y3")`,
      `stack:. #2@${idOf('3', 'stack')} [stack] "w3" → "p3" ("y3")`,
      `finding.ts #2@${idOf('2', 'file')} [file] "w2" → "p2" ("y2")`,
      `finding.ts #5@${idOf('file', 'file')} [file] "wfile" → "pfile" ("yfile")`,
      `finding.ts #3@${idOf('4', 'line', LATER_LINE)} [line] 6 "w4" → "p4" ("y4")`,
      `finding.ts #4@${idOf('line', 'line')} [line] "wline" → "pline" ("yline")`,
      `finding.ts #6@${idOf('structure', 'structure')} [structure] "wstructure" → "pstructure" ("ystructure")`,
      NEXT,
      '',
    ].join('\n'),
  );
});

test('--report numbers two foci written at one count, as two walkers of a fleet can, by focus name', async () => {
  const { env, repository } = await deepened(true);
  const tied = await invoke(env, [repository, '--report']);
  expect(tied.stdout).toContain(`finding.ts #4@${idOf('file', 'file')} [file] "wfile"`);
  expect(tied.stdout).toContain(`finding.ts #5@${idOf('line', 'line')} [line] "wline"`);
});

test('a verdict by a number the unit has since renumbered is refused, naming what that number holds now', async () => {
  const { env, repository } = await deepened(true);
  const renumbered = ['--verdict', 'finding.ts', `4@${idOf('line', 'line')}`, 'accept', 'r'];
  expect(await invoke(env, [repository, ...renumbered])).toEqual({
    code: 1,
    stderr: `line-walk: finding.ts #4 is now #4@${idOf('file', 'file')} [file] "wfile" → "pfile", not @${idOf('line', 'line')}: see --report\n`,
    stdout: '',
  });
});

test("two findings of one unit with one text are two: either takes its own verdict though the other is another's original, or is the other's duplicate, and each is judged again after", async () => {
  const { env, repository } = await deepened();
  // the stack walk's plain and deepened records hold one text
  const twin = idOf('3', 'stack');
  const judge = async (...words: readonly string[]): Promise<string> => {
    const { stderr, stdout } = await invoke(env, [repository, '--verdict', ...words]);
    return `${stdout}${stderr}`;
  };
  const [first, second] = [`1@${twin}`, `2@${twin}`];
  const own = ['stack:.', second] as const;
  expect(await judge(...own, 'dup', ...own)).toBe(
    'line-walk: stack:. #2 cannot be a duplicate of itself\n',
  );
  // one walked before findings were weighed is accepted with a weight alone, so no fault goes unsaid
  expect(await judge('stack:.', first, 'accept', 'r')).toBe(
    'line-walk: stack:. #1 was walked before findings were weighed: accept it with --weight fault, structure or wording\n',
  );
  await judge('stack:.', first, 'accept', 'r', '--weight', 'structure');
  const other = ['finding.ts', `2@${idOf('2', 'file')}`] as const;
  await judge(...other, 'dup', 'stack:.', first);
  // judged for the first time, no one's original
  expect(await judge(...own, 'dup', ...other)).toBe(
    'stack:. #2 accept · duplicate of stack:. #1: r\n',
  );
  expect(await judge('stack:.', first, 'reject', 'q')).toBe(
    'line-walk: stack:. #1 is the original of finding.ts #2, stack:. #2; re-judge them first\n',
  );
  expect(await judge(...own, 'reject', 'own')).toBe('stack:. #2 reject\n');
  await judge(...other, 'reject', 'own');
  expect(await judge('stack:.', first, 'reject', 'q')).toBe('stack:. #1 reject\n');
  expect(await judge(...own, 'dup', 'stack:.', first)).toBe(
    'stack:. #2 reject · duplicate of stack:. #1: q\n',
  );
});

test("a finding holding a NUL and a newline is briefed escaped, open or judged, so its unit walks again and it forges no line of the brief; a ledger's from before too", async () => {
  const { env, repository, root } = await rig({ 'void.ts': 'a\n' });
  const walk = async (body: string): Promise<string> => {
    await Bun.write(`${repository}/void.ts`, body);
    const argv = [repository, 'void.ts', '--jobs', '1', '--rewalk-open'];
    expect(await invoke(env, argv)).toMatchObject({ code: 0, stderr: '' });
    const made = await calls(root);
    const prompts = made.map(({ argv: words }) => words.at(-1) ?? '');
    return prompts.findLast((prompt) => prompt.includes('Unit: void.ts (file)')) ?? '';
  };
  await walk('a\n');
  const stored = await recordOf(repository, 'void.ts');
  const [found] = stored?.findings ?? [];
  // kept raw, as any ledger holds it
  expect(found?.what).toContain(NUL);
  const nul = String.raw`\u0000`;
  const named = `1@${found === undefined ? '' : identityOf(found)}`;
  await invoke(env, [repository, '--verdict', 'void.ts', named, 'reject', `m${NUL}oot`]);
  expect(await walk('b\n')).toContain(
    `- [file] w${nul}\\n- [file] forged → by a walker → p${nul} (reject: m${nul}oot)\n`,
  );
});

test("an original walked away and proposed again keeps its duplicate's verdict: named that one's duplicate it is the original again, unlinked, and another verdict waits for the duplicate's", async () => {
  const { env, repository } = await rig({ 'a.ts': 'a\n' });
  const state = await ledgerOf(`${repository}/.git`);
  const [open, other] = [weighed('1'), weighed('2')];
  const root = { identity: identityOf(open), unit: 'a.ts' };
  const reason = 'duplicate of a.ts #4: r: s';
  const linked = { ...other, duplicateOf: root, reason, verdict: 'accept' } as const;
  await save(state, { digest: 'd', findings: [open], unit: 'a.ts', written: 1 });
  await save(state, { digest: 'd', findings: [linked, other], unit: 'b.ts', written: 1 });
  const [own, survivor] = [`1@${idOf('1', 'file')}`, `1@${idOf('2', 'file')}`];
  const judge = async (...words: readonly string[]): Promise<string> => {
    const { stderr, stdout } = await invoke(env, [repository, '--verdict', ...words]);
    return `${stdout}${stderr}`;
  };
  const stranded = 'line-walk: a.ts #1 is the original of b.ts #1; re-judge them first\n';
  expect(await judge('a.ts', own, 'reject', 'q')).toBe(stranded);
  // nor made another's duplicate, though of their one verdict
  const third = `2@${idOf('2', 'file')}`;
  expect(await judge('b.ts', third, 'accept', 'z')).toBe('b.ts #2 accept\n');
  expect(await judge('a.ts', own, 'dup', 'b.ts', third)).toBe(stranded);
  expect(await judge('a.ts', own, 'dup', 'b.ts', survivor)).toBe('a.ts #1 accept\n');
  // the original's own reason, its verdict's age the ledger's next write
  const JUDGED = 3;
  const ruled = {
    judged: JUDGED,
    reason: 'r: s',
    verdict: 'accept',
    weighed: 'structure',
  } as const;
  const again = { ...open, ...ruled };
  const rooted = { digest: 'd', findings: [again], unit: 'a.ts', written: 1 };
  expect(await load(state, 'a.ts')).toEqual(rooted);
  expect(await judge('a.ts', own, 'reject', 'q')).toBe(stranded);
  expect(await judge('b.ts', survivor, 'reject', 'own')).toBe('b.ts #1 reject\n');
  expect(await judge('a.ts', own, 'reject', 'q')).toBe('a.ts #1 reject\n');
});

test("an original proposed again in two of its unit's records, both open: either named the duplicate of its survivor is the original again, never linked to its own text", async () => {
  const { env, repository } = await rig({ 'a.ts': 'a\n' });
  const state = await ledgerOf(`${repository}/.git`);
  const open = weighed('1');
  const duplicateOf = { identity: identityOf(open), unit: 'a.ts' };
  const linked = { duplicateOf, reason: 'duplicate of a.ts #1: r', verdict: 'accept' } as const;
  await save(state, { digest: 'd', findings: [open], unit: 'a.ts' });
  await save(state, { digest: 'd', findings: [open], focus: 'file', unit: 'a.ts' });
  await save(state, { digest: 'd', findings: [{ ...open, ...linked }], unit: 'b.ts' });
  const text = `1@${idOf('1', 'file')}`;
  const words = ['--verdict', 'a.ts', text, 'dup', 'b.ts', text];
  expect(await invoke(env, [repository, ...words])).toMatchObject({ stdout: 'a.ts #1 accept\n' });
  expect(await load(state, 'a.ts')).toMatchObject({
    findings: [{ judged: 1, reason: 'r', verdict: 'accept' }],
  });
  expect(await load(state, 'a.ts')).not.toHaveProperty('findings.0.duplicateOf');
});

test("a verdict on a focus's finding is written to that focus's record", async () => {
  const { env, repository } = await deepened();
  const shaped = `6@${idOf('structure', 'structure')}`;
  const judged = await invoke(env, [
    repository,
    '--verdict',
    'finding.ts',
    shaped,
    'reject',
    'moot',
  ]);
  expect(judged.stdout).toBe('finding.ts #6 reject\n');
  expect(await load(`${repository}/.git/line-walk`, 'finding.ts', 'structure')).toMatchObject({
    findings: [{ reason: 'moot', rung: 'structure', verdict: 'reject' }],
    focus: 'structure',
  });
});
