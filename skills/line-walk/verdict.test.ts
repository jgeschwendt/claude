// End-to-end checks on proposals awaiting their verdicts and --verdict naming a unit as --report printed it, the driver
// in-process through `run` on the rig's fake walkers.
import { expect, test } from 'bun:test';
import { type Finding, type UnitRecord, identityOf, ledgerOf, load, save, sha256 } from './ledger';
import { invoke, recordOf, rig } from './rig';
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
    'fixed point after 1 pass: 0 walked, 2 awaiting verdicts (--rewalk-open), 0 errors\n',
  );
});

// a `finding` file's walks as fake.ts answers them and a --forever deepening left them: its plain record (its first
// finding judged, the rest open, written before the write count), its two rungs and structure, the top's directory and
// structure, and the stack walk's plain and deepened records, each at its write count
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
      `finding.ts #6@${idOf('structure', 'structure')} [structure] "wstructure" → "pstructure" ("ystructure")`,
      `finding.ts #2@${idOf('2', 'file')} [file] "w2" → "p2" ("y2")`,
      `finding.ts #5@${idOf('file', 'file')} [file] "wfile" → "pfile" ("yfile")`,
      `finding.ts #3@${idOf('4', 'line', LATER_LINE)} [line] 6 "w4" → "p4" ("y4")`,
      `finding.ts #4@${idOf('line', 'line')} [line] "wline" → "pline" ("yline")`,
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
