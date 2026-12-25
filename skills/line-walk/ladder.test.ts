// End-to-end checks on SKILL.md's ladder reaching the walks, the driver in-process through `run` on the rig's fake
// walkers: the skill's own ladder, each scope walked twenty times, here apart from walk.test.ts's short-ladder tests
// and a half a test, so no one test holds enough walks for a loaded machine to stretch it past bun's 5 s.
import { expect, test } from 'bun:test';
import { ladderOf } from './ladder';
import { type Finding, ledgerOf, load, save, sha256 } from './ledger';
import { SKILL, calls, invoke, rig, settled, shortSkill } from './rig';
import { byCodeUnit } from './units';

const LADDER = ladderOf(await Bun.file(`${SKILL}/SKILL.md`).text());
const WALKS = 'refusal' in LADDER ? [] : LADDER.walks;
const HALF = Math.ceil(WALKS.length / 2);
const FILE_RUNGS = 'expression, line, block, function, type, file';
const JOBS = '4';
// a test asserting the order of the calls walks one unit at a time, so they append in order
const SEQUENTIAL = '1';

test.each([
  ['opus', 'first', WALKS.slice(0, HALF)],
  ['opus', 'second', WALKS.slice(HALF)],
  ['pi', 'first', WALKS.slice(0, HALF)],
  ['pi', 'second', WALKS.slice(HALF)],
])(
  "%s on the skill's own ladder over one file: its rungs and every walk of its %s half briefed",
  async (walker, _half, walks) => {
    const { env, root } = await rig({ 'README.md': '# r\n' });
    const wide = `${root}/wide`;
    await Bun.write(`${wide}/src/finding.ts`, 'a\nb\nc\n');
    await Bun.$`git init -q ${wide} && git -C ${wide} add -A`;
    // the other half walked already in this round
    const others = WALKS.filter((walk) => !walks.includes(walk));
    await settled(
      { env, repository: wide },
      {
        isWalked: (unit) => others.some((walk) => unit.startsWith(`${walk}:`)),
        ladder: { files: [], ranks: [], text: '', walks: WALKS },
        only: 'plain',
        scopes: ['src/finding.ts'],
      },
    );
    const laddered = await invoke(
      env,
      [wide, 'src/finding.ts', '--walker', walker, '--jobs', JOBS],
      { skill: SKILL },
    );
    expect(
      laddered.stdout
        .split('\n')
        .filter((line) => line.startsWith('walk '))
        .toSorted(byCodeUnit),
    ).toEqual(
      walks
        .map((walk) => `walk ${walk}:src/finding.ts ${Number(walk === 'stack')} findings`)
        .toSorted(byCodeUnit),
    );
    const made = await calls(root);
    const prompts = made.map(({ argv }) => argv.at(-1) ?? '');
    const prompt = prompts.find((each) => each.includes('Unit: src/finding.ts (file)')) ?? '';
    expect(prompt).toContain(`Walk only these, in order: ${FILE_RUNGS}. Every other rung and walk`);
    expect(prompt).toContain('| cochange  |');
    expect(prompt).toContain("A rung's findings are about its own unit");
    expect(prompt).toContain("Weigh these earlier walks' lessons");
    expect(prompt).toContain('# Lessons');
    expect(prompt).toContain(`"rung": "<exactly one of: ${FILE_RUNGS.replaceAll(', ', ' | ')}>"`);
    // a walk answers under its own name, never a containment rung (a walk of a Rust repo: control answered "block")
    for (const walk of walks) {
      const own = prompts.find((each) => each.includes(`Walk only these, in order: ${walk}.`));
      expect(own).toContain(`"rung": "<exactly one of: ${walk}>"`);
    }
  },
);

/**
a SKILL.md whose ladder's two tables hold these rows
*/
const skillOf = (rungs: string, walks: string): string => {
  const tables = [`| rung |\n| --- |\n${rungs}`, `| walk |\n| --- |\n${walks}`];
  const [rung, walk] = tables.map((table) => table.trim());
  return `### The ladder\nno\n\n## The ladder\n\n${rung}\n\n${walk}\n\n## Next\n`;
};

test('a ladder is its section alone, one row a table enough, neither table empty: a file walks every rung but directory, the report ranks the walks, then the rungs macro first', () => {
  expect(ladderOf(skillOf('| line |\n| file |\n| directory |', '| ui |'))).toEqual({
    files: ['line', 'file'],
    ranks: ['ui', 'directory', 'file', 'line'],
    text: '| rung |\n| --- |\n| line |\n| file |\n| directory |\n\n| walk |\n| --- |\n| ui |',
    walks: ['ui'],
  });
  expect(ladderOf(skillOf('| directory |', '| ui |'))).toMatchObject({ files: [], walks: ['ui'] });
  const missing = {
    refusal: 'has no "## The ladder" section with its rungs and walks tables',
  };
  expect([ladderOf(skillOf('', '| ui |')), ladderOf(skillOf('| directory |', ''))]).toEqual([
    missing,
    missing,
  ]);
});

test('a rung above directory, which no unit walks, is refused before anything starts, in a line saying it needs code, never handed to the files', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const skill = `${root}/above`;
  await Bun.write(
    `${skill}/SKILL.md`,
    skillOf('| line |\n| file |\n| directory |\n| package |', '| ui |'),
  );
  expect(await invoke(env, [repository], { skill })).toEqual({
    code: 1,
    stderr: `line-walk: ${skill}/SKILL.md ends its rungs at package, not \`directory\`: a rung above it is a unit no walk is made of yet, so it needs code (units.ts)\n`,
    stdout: '',
  });
});

test("a walk the ladder no longer has is not walked, its records and open proposals kept, every scope's, listed last and judged like any other; a file named as it is a unit of its own", async () => {
  const { env, repository, root } = await rig({ 'lib/x.ts': 'x\n', 'stack:.': 'a\n' });
  const jobs = ['--jobs', SEQUENTIAL];
  await invoke(env, [repository, ...jobs]);
  await invoke(env, [repository, 'lib', ...jobs]);
  const state = `${repository}/.git/line-walk`;
  // as a ledger from before its rungs were kept holds a walk that found nothing, and a walk of files since gone
  await save(state, { digest: 'd', findings: [], unit: 'older:.' });
  await save(state, { digest: 'd', findings: [], rungs: ['stack'], unit: 'stack:gone.ts' });
  const skill = await shortSkill(root);
  const short = await Bun.file(`${skill}/SKILL.md`).text();
  await Bun.write(`${skill}/SKILL.md`, short.replace('| stack |', '| hops |'));
  const walked = await invoke(env, [repository, ...jobs], { skill });
  expect(walked).toEqual({
    code: 0,
    stderr: '',
    // the walk gone with the ladder's still waits for its verdict, lib's own with it
    stdout:
      'walk hops:. 0 findings\n1 walked, 0 errors\nround 1 not settled: 2 to judge · . · 0 files changed since\n',
  });
  const kept = ['older:.', 'stack:gone.ts', 'stack:.', 'stack:lib'];
  const records = await Promise.all(kept.map(async (unit) => load(state, unit)));
  expect(records.map((record) => record?.unit)).toEqual(kept);
  const listed = await invoke(env, [repository, '--report'], { skill });
  expect(listed.stdout).toMatch(
    /^proposals 2 · 2 units\n(?:round \d not settled: .+\n){2}stack:\. #1@/u,
  );
  const [, named = ''] = /^stack:lib #(?<named>\S+) /mu.exec(listed.stdout) ?? [];
  const words = ['--verdict', 'stack:lib', named, 'reject', 'moot'];
  expect(await invoke(env, [repository, ...words], { skill })).toMatchObject({
    stdout: 'stack:lib #1 reject\n',
  });
});

test("a file's record from before its name was told from a walk's goes with the file, whatever walk the ladder gains, by the rungs it was asked or a finding of it", async () => {
  const { env, repository } = await rig({ 'a.ts': 'a\n' });
  const state = await ledgerOf(`${repository}/.git`);
  const findings: Finding[] = [
    { proposal: 'p', rung: 'file', weight: 'structure', what: 'w', why: 'y' },
  ];
  await save(state, { digest: 'd', findings: [], rungs: ['line', 'file'], unit: 'stack:b.ts' });
  await save(state, { digest: 'd', findings, unit: 'other:c.ts' });
  const { stdout } = await invoke(env, [repository, 'a.ts', '.', '--jobs', JOBS]);
  expect(stdout).toContain('forgot other:c.ts: 1 open proposals, its unit left the tree\n');
  expect(await load(state, 'stack:b.ts')).toBeUndefined();
});

test("a unit's findings under a rung the ladder no longer has are briefed: its verdicts on each walk, its open ones on a deepening, and listed after the ladder's own", async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const state = await ledgerOf(`${repository}/.git`);
  const found = { rung: 'token', what: 'w', why: 'y' };
  const open: Finding = { ...found, proposal: 'p2', weight: 'structure' };
  const judged: Finding = { ...found, proposal: 'p1', reason: 'moot', verdict: 'reject' };
  const digest = sha256('a\n');
  await save(state, { digest, findings: [judged, open], focus: 'token', unit: 'a.ts' });
  await save(state, { digest: 'd', findings: [open], unit: '.' });
  const walked = async (...flags: readonly string[]): Promise<string[]> => {
    await invoke(env, [repository, 'a.ts', '--jobs', SEQUENTIAL, ...flags]);
    const made = await calls(root);
    const prompts = made.map(({ argv }) => argv.at(-1) ?? '');
    const last = prompts.findLast((each) => each.includes('Unit: a.ts (file)')) ?? '';
    return last.split('\n').filter((line) => line.startsWith('- [token]'));
  };
  const rejected = '- [token] w → p1 (reject: moot)';
  expect(await walked()).toEqual([rejected]);
  const deepening = ['--walker', 'pi', '--forever', '--walks', '1'];
  expect(await walked(...deepening)).toEqual([rejected, '- [token] w → p2 (open)']);
  const { stdout } = await invoke(env, [repository, '--report']);
  const rungs = stdout.split('\n').flatMap((row) => /\[(?<rung>\w+)\]/u.exec(row)?.[1] ?? []);
  expect(rungs).toEqual(['stack', 'token', 'token']);
});

test("a rung or walk added to SKILL.md's ladder reaches the brief and the walk units", async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  // the short ladder, the skill's own walked whole above
  const skill = await shortSkill(root);
  const short = await Bun.file(`${skill}/SKILL.md`).text();
  const grown = short
    .replace('| line |', '| token | t | — |\n| line |')
    .replace('| stack |', '| zzz | z |\n| stack |');
  await Bun.write(`${skill}/SKILL.md`, grown);
  const walked = await invoke(env, [repository, 'a.ts', '--jobs', SEQUENTIAL], { skill });
  expect(walked.stdout).toContain('walk zzz:a.ts 0 findings\n');
  const [first] = await calls(root);
  expect(first?.argv.at(-1)).toContain('Walk only these, in order: token, line, file.');
});
