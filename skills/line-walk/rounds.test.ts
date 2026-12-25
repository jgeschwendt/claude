// End-to-end checks on rounds: what a repeat walk may show (repeat.ts), what keeps a round from settling and what it says
// changed since (standing.ts), and how one begins (begin.ts); the driver in-process through `run` on the rig's fake
// walkers, their findings scripted in $HOME/answers.json.
import { expect, spyOn, test } from 'bun:test';
import { begin } from './begin';
import { type Finding, type UnitRecord, all, ledgerOf, load, save } from './ledger';
import { pooled } from './pool';
import { numbered, refOf } from './report';
import {
  FAKE,
  GIT,
  calls,
  invoke,
  recordOf,
  rejectionOf,
  removed,
  rig,
  settled,
  shortSkill,
  stream,
} from './rig';
import { roundsIn } from './rounds';
import { run } from './run';
import { byCodeUnit } from './units';

type World = Awaited<ReturnType<typeof rig>>;
const NONE = '0 files changed since';
// what stands between a round and settled, by the line that says it
const LAND_ONE = ': 1 accepted faults to land ';
const ONE_MORE = ': a fault landed since it began, so one more round ';
const QUIET = '0 walked, 0 errors\n';
const TEN = 'l1\nl2\nl3\nl4\nl5\nl6\nl7\nl8\nl9\nl10\n';

/**
a finding named `what`: structure on line 1 unless `more` says otherwise
*/
const found = (what: string, more: Partial<Finding> = {}): Finding => ({
  line: 1,
  proposal: `fix ${what}`,
  rung: 'line',
  weight: 'structure',
  what,
  why: 'y',
  ...more,
});
const fault = (what: string, more: Partial<Finding> = {}): Finding =>
  found(what, { weight: 'fault', witness: 'n', ...more });
/**
a finding on `lines`, `<first>` or `<first>-<last>`, named by them
*/
const on = (lines: string, more: Partial<Finding> = {}): Finding => {
  const [line, end] = lines.split('-', 2).map(Number);
  return found(`on ${lines}`, { end, line, ...more });
};
/**
a walk's finding that cites `paths`
*/
const citing = (what: string, ...paths: readonly string[]): Finding =>
  found(what, { line: undefined, paths: [...paths], rung: 'stack' });
/**
what each unit's walk finds from now on; a unit not named finds nothing
*/
const finds = async (
  { root }: World,
  findings: Record<string, readonly Finding[]> = {},
): Promise<void> => {
  const answers = Object.entries({ 'stack:.': [], 'stack:a.ts': [], ...findings }).map(
    // a deepening is keyed `<unit> [<focus>]`
    ([key, listed]) => [key, JSON.stringify({ findings: listed, unit: key.split(' [', 1)[0] })],
  );
  await Bun.write(`${root}/answers.json`, JSON.stringify(Object.fromEntries(answers)));
};
/**
a run of the driver over `world`, one walker at a time, its stderr then its stdout
*/
const walk = async ({ env, repository }: World, ...argv: readonly string[]): Promise<string> => {
  const { stderr, stdout } = await invoke(env, [repository, '--jobs', '1', ...argv]);
  return `${stderr}${stdout}`;
};
const ask = async ({ env, repository }: World, ...argv: readonly string[]): Promise<string> => {
  const { stderr, stdout } = await invoke(env, [repository, ...argv]);
  return `${stderr}${stdout}`;
};
/**
`what` of `unit` named as --verdict takes it
*/
const refTo = async ({ repository }: World, unit: string, what: string): Promise<string> => {
  const records = await all(`${repository}/.git/line-walk`);
  const named = numbered(records.filter((record) => record.unit === unit)).find(
    ({ finding }) => finding.what === what,
  );
  return named === undefined ? '' : refOf(named.number, named.finding);
};
const judge = async (
  world: World,
  [unit, what]: readonly [string, string],
  ...ruling: readonly string[]
): Promise<string> => ask(world, '--verdict', unit, await refTo(world, unit, what), ...ruling);
const land = async (world: World, what: string): Promise<string> =>
  judge(world, ['a.ts', what], 'landed');
const edit = async ({ repository }: World, text: string): Promise<unknown> =>
  Bun.write(`${repository}/a.ts`, text);
/**
how the newest round of `world` stands, as --report's second line says it
*/
const standing = async (world: World): Promise<string> => {
  const report = await ask(world, '--report');
  const [, line = ''] = report.split('\n', 2);
  return line;
};
const heldIn = (record?: UnitRecord): Record<string, boolean | undefined> =>
  Object.fromEntries((record?.findings ?? []).map(({ held, what }) => [what, held]));

test('a first walk shows all it finds, wording and structure too', async () => {
  const world = await rig({ 'a.ts': TEN });
  await finds(world, { 'a.ts': [fault('f'), found('s'), found('w', { weight: 'wording' })] });
  expect(await walk(world, 'a.ts')).toBe(
    `file a.ts 3 findings\nwalk stack:a.ts 0 findings\n2 walked, 0 errors\nround 1 not settled: 3 to judge · a.ts · ${NONE}\n`,
  );
});

test('a repeat walk shows a fault anywhere, structure only on a line changed since, by its whole range, never for a changed line elsewhere in the file, and no wording', async () => {
  const world = await rig({ 'a.ts': TEN, 'same.ts': TEN });
  await settled(world);
  // l5 changed and l8 taken out: 5 is new, and 7 and 8, the lines around the one gone
  await Bun.write(`${world.repository}/a.ts`, 'l1\nl2\nl3\nl4\nL5\nl6\nl7\nl9\nl10\n');
  await Bun.write(`${world.repository}/new.ts`, 'n\n');
  await Bun.$`${GIT} -C ${world.repository} add new.ts`;
  await finds(world, {
    'a.ts': [
      fault('fault on 1'),
      ...['5', '6', '7', '8', '9', '2-4', '3-5'].map((lines) => on(lines)),
      found('on no line', { line: undefined }),
      on('5-6', { weight: 'wording' }),
    ],
    'new.ts': [found('in a new file'), found('of a new file', { weight: 'wording' })],
    'same.ts': [found('in the same file')],
    'stack:.': [
      citing('a changed line', 'same.ts:1', 'a.ts:4-5'),
      citing('a line beside it', 'a.ts:3-4'),
      citing('the changed file', 'a.ts'),
      citing('the new file', 'new.ts'),
      citing('another', 'same.ts:1-10'),
      // one of the eleven lines it cites, though the whole of one place
      citing('a changed line among many', 'same.ts:1-10', 'a.ts:5'),
    ],
  });
  const said = await walk(world);
  expect(said).toContain('file a.ts 10 findings, 4 held\n');
  expect(said).toEndWith(
    `round 2 not settled: 11 to judge · . · held 8 (--held): 1 wording, 7 unchanged · ${NONE}\n`,
  );
  expect(heldIn(await recordOf(world.repository, 'a.ts'))).toEqual({
    'fault on 1': undefined,
    'on 2-4': true,
    'on 3-5': undefined,
    'on 5': undefined,
    'on 5-6': true,
    'on 6': true,
    'on 7': undefined,
    'on 8': undefined,
    'on 9': true,
    // three of its ten lines changed
    'on no line': undefined,
  });
  // its first walk
  expect(heldIn(await recordOf(world.repository, 'new.ts'))).toEqual({
    'in a new file': undefined,
    'of a new file': undefined,
  });
  expect(heldIn(await recordOf(world.repository, 'same.ts'))).toEqual({
    'in the same file': true,
  });
  expect(heldIn(await recordOf(world.repository, 'stack:.'))).toEqual({
    'a changed line': undefined,
    'a changed line among many': true,
    'a line beside it': true,
    'another': true,
    'the changed file': undefined,
    'the new file': undefined,
  });
  const made = await calls(world.root);
  const briefs = made.map(({ argv }) => argv.at(-1) ?? '');
  const briefOf = (unit: string): string =>
    briefs.find((brief) => brief.includes(`Unit: ${unit} `)) ?? '';
  expect(briefOf('a.ts')).toContain('Lines changed since: a.ts:5, a.ts:7-8.\n');
  expect(briefOf('same.ts')).toContain('Lines changed since: none.\n');
  expect(briefOf('stack:.')).toContain('Lines changed since: a.ts:5, a.ts:7-8, new.ts:1-2.\n');
  expect(briefOf('new.ts')).not.toContain('walked before');
});

test('a rung the unit was never asked is a first walk of it; a record from before rounds tells no line changed, so its repeat shows faults alone and keeps its history', async () => {
  const world = await rig({ 'a.ts': 'new\n' });
  await settled(world, { scopes: ['a.ts'] });
  const state = `${world.repository}/.git/line-walk`;
  const plain = await load(state, 'a.ts');
  if (plain === undefined) {
    throw new Error('a.ts is not settled');
  }
  await save(state, { ...plain, rungs: ['line'] });
  await finds(world, {
    'a.ts': [found('asked before'), found('never asked', { rung: 'file' })],
  });
  await walk(world, 'a.ts');
  expect(heldIn(await load(state, 'a.ts'))).toEqual({
    'asked before': true,
    'never asked': undefined,
  });
  const briefed = async (): Promise<string | undefined> => {
    const made = await calls(world.root);
    const briefs = made.map(({ argv }) => argv.at(-1) ?? '');
    return briefs.findLast((brief) => brief.includes('Unit: a.ts '));
  };
  expect(await briefed()).toContain(' But on file, not asked before, propose all. ');

  const history = [found('old', { reason: 'r', verdict: 'reject', weight: undefined })];
  await save(state, { digest: 'older', findings: [], history, unit: 'a.ts' });
  await finds(world, { 'a.ts': [fault('bug'), found('form')] });
  await walk(world, 'a.ts');
  const again = await load(state, 'a.ts');
  expect([heldIn(again), again?.history]).toEqual([{ bug: undefined, form: true }, history]);
  expect(await briefed()).toContain('no wording. The driver');
  expect(await briefed()).toContain('Lines changed since: unknown.');
});

test('a file too long for its lines to be kept tells none of them changed', async () => {
  const LONG = 20_000;
  const long = `l\n`.repeat(LONG);
  const world = await rig({ 'a.ts': long, 'same.ts': long });
  await settled(world);
  await Bun.write(`${world.repository}/a.ts`, 'changed\n');
  await finds(world, { 'a.ts': [on('1')] });
  await walk(world);
  expect(heldIn(await recordOf(world.repository, 'a.ts'))).toEqual({ 'on 1': true });
  const made = await calls(world.root);
  const briefOf = (unit: string): string | undefined =>
    made.map(({ argv }) => argv.at(-1) ?? '').find((brief) => brief.includes(`Unit: ${unit} `));
  expect(briefOf('a.ts')).toContain('Lines changed since: a.ts:unknown.');
  // one as it was has none changed, however long
  expect(briefOf('stack:.')).toContain('Lines changed since: a.ts:unknown.');
});

test('the brief names the first 50 changed places and a round the first 50 changed files, the rest counted', async () => {
  const MANY = 51;
  const names = Array.from(
    { length: MANY },
    (_unused, at) => `lib/f${`${at}`.padStart(2, '0')}.ts`,
  );
  const blank = 'a\nb\n'.repeat(MANY);
  const world = await rig({
    'a.ts': blank,
    ...Object.fromEntries(names.map((name) => [name, 'a\n'])),
  });
  await settled(world);
  await settled(world, { scopes: ['a.ts'] });
  await Bun.write(`${world.repository}/a.ts`, blank.replaceAll('b', 'c'));
  await Promise.all(names.map(async (name) => Bun.write(`${world.repository}/${name}`, 'b\n')));
  const report = await ask(world, '--report');
  expect(report).toContain('settled at round 1 · . · 52 files changed since: a.ts, lib/f00.ts, ');
  expect(report).toContain(', lib/f48.ts, 2 more\n');
  await finds(world);
  await walk(world, 'a.ts');
  const [first] = await calls(world.root);
  expect(first?.argv.at(-1)).toContain(', a.ts:100, 1 more.\n');
});

test('a finding held back keeps no round open, is listed by --report --held alone, and may still be accepted, settling or not by its weight', async () => {
  const world = await rig({ 'a.ts': TEN });
  await settled(world, { scopes: ['a.ts'] });
  await Bun.write(`${world.repository}/a.ts`, `new\n${TEN}`);
  await finds(world, {
    'a.ts': [on('9'), on('1', { weight: 'wording' })],
  });
  const held = 'held 2 (--held): 1 wording, 1 unchanged';
  expect(await walk(world, 'a.ts')).toEndWith(`settled at round 2 · a.ts · ${held} · ${NONE}\n`);
  expect(await walk(world, 'a.ts')).toStartWith(QUIET);
  expect(await ask(world, '--report')).toBe(
    `proposals 0 · 0 units\nsettled at round 2 · a.ts · ${held} · ${NONE}\n`,
  );
  const [form, words] = [await refTo(world, 'a.ts', 'on 9'), await refTo(world, 'a.ts', 'on 1')];
  expect(await ask(world, '--report', '--held')).toBe(
    [
      'held 2 · 1 units',
      `settled at round 2 · a.ts · ${held} · ${NONE}`,
      `a.ts #${form} [line] structure 9 "on 9" → "fix on 9" ("y")`,
      `a.ts #${words} [line] wording 1 "on 1" → "fix on 1" ("y")`,
      'next: walk.ts <repo> --verdict <unit> <n>@<id> accept|reject "<reason>" | dup <unit> <m>@<id>\n',
    ].join('\n'),
  );
  expect(await judge(world, ['a.ts', 'on 9'], 'accept', 'r')).toBe('a.ts #1 accept\n');
  expect(await standing(world)).toStartWith('settled at round 2 · a.ts · held 1 (--held): 1 ');
  expect(await judge(world, ['a.ts', 'on 1'], 'accept', 'r', '--weight', 'fault')).toBe(
    'a.ts #2 accept\n',
  );
  expect(await standing(world)).toBe(
    `round 2 not settled: 1 accepted faults to land · a.ts · ${NONE}`,
  );
});

test('a round is settled once it is walked, judged and accepted no fault: an unjudged one, one accepted, then landed, each keep it open, and only a round after with none settles', async () => {
  const world = await rig({ 'a.ts': TEN });
  await finds(world, { 'a.ts': [fault('f', { end: 2 }), found('s')] });
  expect(await walk(world, 'a.ts')).toEndWith(`round 1 not settled: 2 to judge · a.ts · ${NONE}\n`);
  await judge(world, ['a.ts', 's'], 'accept', 'r');
  expect(await standing(world)).toBe(`round 1 not settled: 1 to judge · a.ts · ${NONE}`);
  await judge(world, ['a.ts', 'f'], 'accept', 'r');
  const owed = `round 1 not settled: 1 accepted faults to land · a.ts · ${NONE}`;
  const ref = await refTo(world, 'a.ts', 'f');
  expect(await ask(world, '--report')).toBe(
    [
      'proposals 0 · 0 units',
      owed,
      'to land 1',
      `a.ts #${ref} [line] fault 1-2 "f" → "fix f" ("y") witness "n"`,
      'next: walk.ts <repo> --verdict <unit> <n>@<id> landed, each once its fix is in\n',
    ].join('\n'),
  );
  // nothing changed, so nothing is walked again for it
  expect(await walk(world, 'a.ts')).toBe(`${QUIET}${owed}\n`);
  await Bun.write(`${world.repository}/a.ts`, `fixed\n${TEN}`);
  expect(await land(world, 'f')).toBe('a.ts #1 landed\n');
  expect(await standing(world)).toBe(
    `round 1 not settled${ONE_MORE}· a.ts · 1 files changed since: a.ts`,
  );
  await finds(world);
  expect(await walk(world, 'a.ts')).toBe(
    `file a.ts 0 findings\nwalk stack:a.ts 0 findings\n2 walked, 0 errors\nsettled at round 2 · a.ts · ${NONE}\n`,
  );
  expect(await walk(world, 'a.ts')).toBe(`${QUIET}settled at round 2 · a.ts · ${NONE}\n`);
  await Bun.write(`${world.repository}/a.ts`, 'more\n');
  expect(await standing(world)).toBe('settled at round 2 · a.ts · 1 files changed since: a.ts');
});

test('a fault rejected, or accepted as something less, asks for no round more; only one accepted lands, of a unit with a record, and one judged again is to land again', async () => {
  const world = await rig({ 'a.ts': TEN });
  await finds(world, { 'a.ts': [fault('less'), fault('no'), fault('real')] });
  await walk(world, 'a.ts');
  await judge(world, ['a.ts', 'no'], 'reject', 'r');
  await judge(world, ['a.ts', 'less'], 'accept', 'r', '--weight', 'structure');
  await judge(world, ['a.ts', 'real'], 'accept', 'r');
  expect(await land(world, 'no')).toBe(
    'line-walk: a.ts #2 is not accepted, so nothing of it lands\n',
  );
  expect(await ask(world, '--verdict', 'gone.ts', '1@abcd', 'landed')).toContain(
    'gone.ts has no finding #1',
  );
  expect(await standing(world)).toContain(LAND_ONE);
  await judge(world, ['a.ts', 'real'], 'reject', 'wrong after all');
  expect(await standing(world)).toBe(`settled at round 1 · a.ts · ${NONE}`);
  await judge(world, ['a.ts', 'real'], 'accept', 'right after all');
  await edit(world, 'fixed\n');
  await land(world, 'real');
  await judge(world, ['a.ts', 'real'], 'accept', 'its fix was reverted');
  expect(await standing(world)).toContain(LAND_ONE);
});

test('a walk over proposals not judged that errs keeps them all, structure too', async () => {
  const world = await rig({ 'a.ts': TEN });
  await finds(world, { 'a.ts': [found('s')] });
  await walk(world, 'a.ts');
  await edit(world, 'new\n');
  await Bun.write(`${world.root}/answers.json`, JSON.stringify({ 'a.ts': 'prose' }));
  await walk(world, 'a.ts', '--rewalk-open');
  expect(await ask(world, '--report')).toContain('\na.ts #1@');
});

test('a directory whose walk erred keeps its round open', async () => {
  const world = await rig({ 'lib/a.ts': TEN });
  await Bun.write(`${world.root}/answers.json`, JSON.stringify({ lib: 'prose' }));
  expect(await walk(world, 'lib')).toContain('round 1 not settled: 1 to walk ');
});

test('a unit whose first walk erred is walked again as a first walk', async () => {
  const world = await rig({ 'a.ts': TEN });
  await Bun.write(`${world.root}/answers.json`, JSON.stringify({ 'a.ts': 'prose' }));
  await walk(world, 'a.ts');
  await finds(world, { 'a.ts': [found('s')] });
  expect(await walk(world, 'a.ts')).toStartWith('file a.ts 1 findings\n');
});

test("a walk that errs leaves its round unsettled and the unit's round, rungs and faults to land as they were, so its next walk is a repeat still", async () => {
  const world = await rig({ 'a.ts': TEN });
  await finds(world, { 'a.ts': [fault('bug')] });
  await walk(world, 'a.ts');
  await judge(world, ['a.ts', 'bug'], 'accept', 'r');
  await Bun.write(`${world.repository}/a.ts`, `${TEN}more\n`);
  await Bun.write(
    `${world.root}/answers.json`,
    JSON.stringify({ 'a.ts': 'prose', 'stack:a.ts': '{"findings": [], "unit": "stack:a.ts"}' }),
  );
  expect(await walk(world, 'a.ts')).toEndWith(
    `2 walked, 1 errors\nround 2 not settled: 1 to walk · a.ts · ${NONE}\n`,
  );
  expect(await recordOf(world.repository, 'a.ts')).toMatchObject({
    findings: [{ verdict: 'accept', what: 'bug' }],
    round: 1,
    rungs: ['line', 'file'],
  });
  await finds(world, { 'a.ts': [on('2'), on('11')] });
  await walk(world, 'a.ts');
  // carried past the walk that answered, it is still to land
  expect(heldIn(await recordOf(world.repository, 'a.ts'))).toEqual({
    'bug': undefined,
    'on 2': true,
    'on 11': undefined,
  });
  await judge(world, ['a.ts', 'on 11'], 'reject', 'r');
  expect(await standing(world)).toBe(
    `round 2 not settled: 1 accepted faults to land · a.ts · held 1 (--held): 0 wording, 1 unchanged · ${NONE}`,
  );
  expect(await land(world, 'bug')).toBe('a.ts #3 landed\n');
  // round 2's tree had it yet
  expect(await standing(world)).toStartWith(`round 2 not settled${ONE_MORE}`);
  await finds(world);
  expect(await walk(world, 'a.ts')).toContain('settled at round 3 · a.ts · held 1 ');
});

/**
`a.ts` walked with `findings`, each judged as `ruling` says
*/
const walkedWith = async (
  findings: readonly Finding[],
  ...ruling: readonly string[]
): Promise<World> => {
  const world = await rig({ 'a.ts': TEN });
  await finds(world, { 'a.ts': findings });
  await walk(world, 'a.ts');
  const judged = ruling.length > 0 ? findings : [];
  await pooled(judged, 1, async ({ what }) => judge(world, ['a.ts', what], ...ruling));
  return world;
};
test('a fault the judge saw in what its walker called wording stays to land when a later walk calls it wording again, and is judged again, never held, when it comes back after its fix landed', async () => {
  const words = found('f', { weight: 'wording' });
  const world = await walkedWith([words], 'accept', 'r', '--weight', 'fault');
  // a later verdict that names no weight keeps it
  await judge(world, ['a.ts', 'f'], 'accept', 'r2');
  await edit(world, `new\n${TEN}`);
  expect(await walk(world, 'a.ts')).toContain(LAND_ONE);
  const { findings = [] } = (await recordOf(world.repository, 'a.ts')) ?? {};
  expect(findings).toHaveLength(1);
  await land(world, 'f');
  // its line moved
  await finds(world, { 'a.ts': [{ ...words, line: 2 }] });
  expect(await walk(world, 'a.ts')).toContain('round 3 not settled: 1 to judge ');
});

test('a fault landed keeps open the round it landed in, whichever found it, and a verdict on another of its text changes nothing', async () => {
  const world = await walkedWith([fault('f'), fault('f')]);
  const ref = await refTo(world, 'a.ts', 'f');
  await ask(world, '--verdict', 'a.ts', ref, 'accept', 'r');
  await edit(world, 'fixed\n');
  await land(world, 'f');
  await ask(world, '--verdict', 'a.ts', ref.replace('1@', '2@'), 'reject', 'r');
  expect(await standing(world)).toContain(`round 1 not settled${ONE_MORE}`);
  await finds(world);
  expect(await walk(world, 'a.ts')).toContain('settled at round 2 ');
});

test('faults told landed after a round walked their fixes ask for one round more, once none is left to land', async () => {
  const world = await walkedWith([fault('f'), fault('g')], 'accept', 'r');
  await finds(world);
  await edit(world, 'fixed\n');
  await walk(world, 'a.ts');
  await land(world, 'f');
  expect(await walk(world, 'a.ts')).toStartWith(`${QUIET}round 2 not settled${LAND_ONE}`);
  await land(world, 'g');
  expect(await walk(world, 'a.ts')).toContain('settled at round 3 ');
});

test('a landing is measured from the round that found the fault, not the last that walked over it', async () => {
  const world = await walkedWith([fault('f')], 'accept', 'r');
  await finds(world);
  // fixed as round 2 walks it, then changed and changed back
  await pooled(['fixed\n', 'other\n'], 1, async (text) => {
    await edit(world, text);
    await walk(world, 'a.ts');
  });
  await edit(world, 'fixed\n');
  expect(await land(world, 'f')).toBe('a.ts #1 landed\n');
});

test('a fault judged a duplicate is to land like any other, whatever its original is weighed and wherever it is', async () => {
  const world = await rig({ 'a.ts': TEN, 'b.ts': TEN });
  await finds(world, { 'a.ts': [fault('f'), found('of f')], 'b.ts': [fault('g'), found('s')] });
  await walk(world, 'b.ts');
  await walk(world, 'a.ts');
  await judge(world, ['b.ts', 's'], 'accept', 'r');
  await judge(world, ['b.ts', 'g'], 'accept', 'r');
  // whatever its last verdict was
  await judge(world, ['a.ts', 'f'], 'reject', 'r');
  await judge(world, ['a.ts', 'f'], 'dup', 'b.ts', await refTo(world, 'b.ts', 's'));
  await judge(world, ['a.ts', 'of f'], 'dup', 'b.ts', await refTo(world, 'b.ts', 'g'));
  const about = async (): Promise<string | undefined> => {
    const report = await ask(world, '--report');
    return report.split('\n').find((line) => line.includes(' · a.ts · '));
  };
  expect(await about()).toContain(': 2 accepted faults to land ');
  await edit(world, 'fixed\n');
  await land(world, 'f');
  expect(await about()).toContain(LAND_ONE);
  await land(world, 'of f');
  expect(await about()).toContain(ONE_MORE);
});

test('a fault not judged outlives a walk over it, and its file renamed or gone; one to land does too, and 30 newer verdicts', async () => {
  const world = await walkedWith([fault('f'), found('s')]);
  await finds(world);
  await edit(world, 'new\n');
  expect(await walk(world, 'a.ts', '--rewalk-open')).toContain('round 2 not settled: 1 to judge ');
  await Bun.$`${GIT} -C ${world.repository} mv a.ts b.ts`;
  expect(await walk(world)).toContain('round 3 not settled: 1 to judge ');
  await judge(world, ['a.ts', 'f'], 'accept', 'r');
  await Bun.$`${GIT} -C ${world.repository} mv b.ts a.ts`;
  const MORE = 31;
  const many = Array.from({ length: MORE }, (_unused, at) => fault(`${at}`));
  await finds(world, { 'a.ts': many });
  await walk(world);
  const state = `${world.repository}/.git/line-walk`;
  const record = await load(state, 'a.ts');
  if (record === undefined) {
    throw new Error('a.ts was not walked');
  }
  const newer = { judged: record.written, reason: 'r', verdict: 'reject' } as const;
  await save(state, {
    ...record,
    findings: Array.from(record.findings, (finding) => ({ ...newer, ...finding })),
  });
  await finds(world);
  await edit(world, 'newer\n');
  expect(await walk(world)).toContain(LAND_ONE);
});

test('a finding from before they were weighed may be a fault, so a walk over it keeps it to judge', async () => {
  const world = await rig({ 'a.ts': TEN });
  const findings = ['f', 'g'].map((what) => found(what, { weight: undefined }));
  await save(await ledgerOf(`${world.repository}/.git`), { digest: 'd', findings, unit: 'a.ts' });
  await judge(world, ['a.ts', 'g'], 'accept', 'r', '--weight', 'fault');
  // no round found it, so none tells whether its fix is in
  expect(await land(world, 'g')).toBe('a.ts #2 landed\n');
  await finds(world);
  expect(await walk(world, 'a.ts', '--rewalk-open')).toContain('round 1 not settled: 1 to judge ');
});

test('a landing is refused while nothing its round walked has changed, and told twice it opens no later round; a structure change landed asks for none', async () => {
  const world = await rig({ 'lib/a.ts': TEN });
  const across = { paths: ['lib/a.ts:1'], rung: 'directory' };
  await finds(world, { 'lib': [fault('f', across), found('s', across)], 'stack:lib': [] });
  await walk(world, 'lib');
  await judge(world, ['lib', 'f'], 'accept', 'r');
  await judge(world, ['lib', 's'], 'accept', 'r');
  const tell = async (what: string): Promise<string> => judge(world, ['lib', what], 'landed');
  expect(await tell('f')).toBe(
    'line-walk: lib #1 has not landed: nothing under lib changed since round 1, which found it; if its fix is elsewhere, reject it and say where\n',
  );
  expect(await standing(world)).toContain(LAND_ONE);
  await Bun.write(`${world.repository}/lib/a.ts`, 'fixed\n');
  expect(await tell('f')).toBe('lib #1 landed\n');
  await finds(world, { 'stack:lib': [] });
  // a directory is walked once, so its record is there yet as a later round settles
  expect(await walk(world, 'lib')).toContain('settled at round 2 ');
  expect([await tell('f'), await tell('s')]).toEqual(['lib #1 landed\n', 'lib #2 landed\n']);
  expect(await standing(world)).toStartWith('settled at round 2 ');
});

test('a finding held back is not briefed as one never to propose again, and the newest 30 of those a walk no longer finds are kept', async () => {
  const world = await rig({ 'a.ts': TEN });
  await settled(world, { scopes: ['a.ts'] });
  const MANY = 20;
  const some = (mark: string): Finding[] =>
    Array.from({ length: MANY }, (_unused, at) => on('9', { what: `${mark}${at}` }));
  // found twice over, one is held once
  await pooled(['old', 'new', 'new', 'none'].entries().toArray(), 1, async ([at, mark]) => {
    await finds(world, { 'a.ts': mark === 'none' ? [] : some(mark) });
    await edit(world, `${at}\n${TEN}`);
    await walk(world, 'a.ts');
  });
  const { findings = [] } = (await recordOf(world.repository, 'a.ts')) ?? {};
  expect(findings.map(({ what }) => what)).toEqual(
    [...some('new'), ...some('old').slice(0, MANY / 2)].map(({ what }) => what),
  );
  const made = await calls(world.root);
  expect(made.map(({ argv }) => argv.at(-1)).join('\n')).not.toContain('none of them again');
});

test('structure is shown when one in four of the lines it cites changed, those past the file not counted, in either order, however its file is spelled', async () => {
  const LINES = 100;
  const lines = Array.from({ length: LINES }, (_unused, at) => `l${at + 1}`);
  const world = await rig({ 'a.ts': lines.join('\n') });
  await settled(world, { scopes: ['a.ts'] });
  // l100 alone
  await edit(world, `${lines.slice(0, LINES - 1).join('\n')}\nnew`);
  const EN_DASH = '\u{2013}';
  const paths = ['./a.ts:100', `a.ts:99${EN_DASH}100`, 'a.ts:99', './a.ts'];
  await finds(world, {
    'a.ts': [
      ...['1-9999', '1-100', '96-100', '97-100', '98-9999', '100-99', '101-200'].map((cited) =>
        on(cited),
      ),
      ...paths.map((cited) => found(cited, { line: undefined, paths: [cited] })),
    ],
  });
  await walk(world, 'a.ts');
  expect(heldIn(await recordOf(world.repository, 'a.ts'))).toEqual({
    './a.ts': true,
    './a.ts:100': undefined,
    'a.ts:99': true,
    [`a.ts:99${EN_DASH}100`]: undefined,
    'on 1-100': true,
    'on 1-9999': true,
    'on 96-100': true,
    'on 97-100': undefined,
    'on 98-9999': undefined,
    'on 100-99': undefined,
    'on 101-200': true,
  });
});

test('a place is read as walkers write it, in a file or a walk alike; one that cannot be read, or in no file there, shows', async () => {
  const world = await rig({ 'a.ts': TEN });
  await settled(world, { scopes: ['a.ts'] });
  await edit(world, TEN.replace('l5', 'new'));
  const fresh = [
    `${world.repository}/a.ts:5`,
    '`a.ts:5`',
    'a.ts:1-2,5',
    'a.ts:L4-L6',
    'a.ts#L5',
    'a.ts:5:3',
    'a.ts:4-a.ts:5',
    'gone.ts:1',
  ];
  const old = [`${world.repository}/a.ts:6`, '`a.ts:1-4`', 'a.ts:1-2, 6-7', 'a.ts#L1-L4'];
  const each = [...fresh, ...old];
  await finds(world, {
    'a.ts': each.map((cited) => found(cited, { line: undefined, paths: [cited] })),
    'stack:a.ts': each.map((cited) => citing(cited, cited)),
  });
  await walk(world, 'a.ts');
  const ruled = Object.fromEntries(each.map((cited) => [cited, old.includes(cited) || undefined]));
  expect(heldIn(await recordOf(world.repository, 'a.ts'))).toEqual(ruled);
  const across = await recordOf(world.repository, 'stack:a.ts');
  expect(heldIn(across)).toEqual(ruled);
  expect(across?.findings[0]?.paths).toEqual(['a.ts:5']);
});

test('a deepening is part of the plain walk before it: all it finds shows after a first walk, and after a repeat what changed since the walk before that', async () => {
  const world = await rig({ 'a.ts': TEN });
  // the two units, then their three foci
  const deepened = async (...lines: readonly string[]): Promise<Record<string, unknown>> => {
    await finds(world, { 'a.ts [line]': lines.map((line) => on(line)), 'stack:a.ts [stack]': [] });
    await walk(world, 'a.ts', '--walker', 'pi', '--forever', '--walks', '5');
    return heldIn(await load(`${world.repository}/.git/line-walk`, 'a.ts', 'line'));
  };
  expect(await deepened('3')).toEqual({ 'on 3': undefined });
  await ask(world, '--verdict', 'a.ts', await refTo(world, 'a.ts', 'on 3'), 'reject', 'r');
  await edit(world, TEN.replace('l5', 'new'));
  expect(await deepened('5', '9')).toEqual({ 'on 5': undefined, 'on 9': true });
});

const CRLF = TEN.replaceAll('\n', '\r\n');
test.each([
  {
    change: 'one line of a file of CRLF',
    now: CRLF.replace('l5', 'new'),
    told: 'a.ts:5',
    was: CRLF,
  },
  { change: 'LF turned to CRLF', now: CRLF, told: 'none', was: TEN },
  {
    change: 'a block moved down',
    now: 'l1\nl4\nl5\nl6\nl7\nl2\nl3\nl8\nl9\nl10\n',
    // where it is now, and the two lines around where it was
    told: 'a.ts:1-2, a.ts:6-7',
    was: TEN,
  },
  { change: 'the first line taken out', now: TEN.slice('l1\n'.length), told: 'a.ts:1', was: TEN },
  { change: 'a file replaced whole', now: 'n1\nn2\nn3', told: 'a.ts:1-3', was: TEN },
])('the lines changed are told of $change', async ({ now, told, was }) => {
  const world = await rig({ 'a.ts': was });
  await settled(world, { scopes: ['a.ts'] });
  await edit(world, now);
  await finds(world, { 'a.ts': [found('the whole', { line: undefined })] });
  // the whole file is changed code once one in four of its lines changed
  const said = told.includes('-') ? ' 1 findings\n' : ', 1 held\n';
  expect(await walk(world, 'a.ts')).toContain(said);
  const [first] = await calls(world.root);
  expect(first?.argv.at(-1)).toContain(`Lines changed since: ${told}.`);
});

test('an accepted fault still in the code is briefed as one that may be proposed again, told from accepted structure, and proposed again it is open again', async () => {
  const world = await walkedWith([fault('f'), found('s')], 'accept', 'r');
  await finds(world, { 'a.ts': [fault('f')] });
  await edit(world, `${TEN}no fix\n`);
  await land(world, 'f');
  expect(await walk(world, 'a.ts')).toEndWith(`round 2 not settled: 1 to judge · a.ts · ${NONE}\n`);
  // a.ts then its walk, twice
  const made = await calls(world.root);
  const brief = made[2]?.argv.at(-1);
  expect(brief).toContain('but an accepted fault you still see in the code');
  expect(brief).toContain('- [line] 1 f → fix f (accept fault: r)');
  expect(brief).toContain('- [line] 1 s → fix s (accept structure: r)');
});

test('what a round says changed names a file it walked at another content, changed back since, else a walk over a tree that was not this one', async () => {
  const world = await rig({ 'a.ts': TEN });
  await settled(world, { scopes: ['a.ts'] });
  const state = `${world.repository}/.git/line-walk`;
  const [file, stack] = await Promise.all(
    ['a.ts', 'stack:a.ts'].map(async (unit) => load(state, unit)),
  );
  if (file === undefined || stack === undefined) {
    throw new Error('a.ts is not settled');
  }
  await save(state, { ...stack, digest: 'another' });
  expect(await standing(world)).toBe(
    'settled at round 1 · a.ts · 1 files changed since: stack:a.ts',
  );
  await save(state, { ...file, digest: 'another' });
  expect(await standing(world)).toBe('settled at round 1 · a.ts · 1 files changed since: a.ts');
});

test('a file gone waits for no walk, yet a fault of it to land waits until told so', async () => {
  const world = await rig({ 'a.ts': TEN, 'b.ts': TEN });
  await finds(world, { 'b.ts': [fault('f')] });
  await walk(world);
  await judge(world, ['b.ts', 'f'], 'accept', 'r');
  expect(await standing(world)).toContain(': 1 accepted faults to land ');
  await removed(world.repository, 'b.ts');
  expect(await standing(world)).toBe(
    `round 1 not settled${LAND_ONE}· . · 1 files changed since: b.ts`,
  );
  await judge(world, ['b.ts', 'f'], 'landed');
  expect(await walk(world)).toEndWith(`2 walked, 0 errors\nsettled at round 2 · . · ${NONE}\n`);
});

test('a proposal forgotten with its file waits for no verdict: the pass that forgets it begins the next round', async () => {
  const world = await rig({ 'a.ts': 'one\n', 'b.ts': 'one\n' });
  await finds(world, { 'b.ts': [found('B')] });
  expect(await walk(world)).toContain('round 1 not settled: 1 to judge ');
  await removed(world.repository, 'b.ts');
  const next = await walk(world);
  expect(next).toContain('forgot b.ts: 1 open proposals');
  expect(next).toContain('settled at round 2 ');
});

test('a round of one scope walks what a round of another walked, as a repeat, and counts for both: each scopes has its line, and a finding of a walk elsewhere citing a place here is this one to land', async () => {
  const world = await rig({ 'a.ts': TEN, 'b.ts': TEN });
  await settled(world);
  await finds(world, { 'a.ts': [found('s')] });
  expect(await walk(world, 'a.ts')).toEndWith(
    `settled at round 2 · a.ts · held 1 (--held): 0 wording, 1 unchanged · ${NONE}\n`,
  );
  const state = `${world.repository}/.git/line-walk`;
  const stack = await load(state, 'stack:.');
  if (stack === undefined) {
    throw new Error('the walk is not settled');
  }
  const [here, there] = [citing('here', 'a.ts:1-2'), citing('there', 'b.ts:1')];
  // a walk's of a ledger from before they cited lines
  const nowhere = { ...citing('nowhere'), paths: undefined };
  await save(state, { ...stack, findings: [here, there, nowhere] });
  const report = await ask(world, '--report');
  const held = 'held 1 (--held): 0 wording, 1 unchanged';
  expect(report).toContain(`round 1 not settled: 3 to judge · . · ${held} · ${NONE}\n`);
  expect(report).toContain(`round 2 not settled: 2 to judge · a.ts · ${held} · ${NONE}\n`);
});

test("a run that finds a rival began the round it was about to joins the rival's, never replacing it; a round's file that cannot be put in place is an error", async () => {
  const world = await rig({ 'a.ts': TEN });
  await finds(world);
  const state = `${world.repository}/.git/line-walk`;
  const fs = process.getBuiltinModule('node:fs/promises');
  const { link } = fs;
  // the rival's round 1, of a tree a.ts was not in yet, there as this run links its own
  const rival = { scopes: ['a.ts'], tree: [] };
  const linked = spyOn(fs, 'link').mockImplementation(async (from, to) => {
    await Bun.write(String(to), JSON.stringify(rival));
    await link(from, to);
  });
  try {
    expect(await walk(world, 'a.ts')).toContain('round 1 · a.ts · 1 files changed since: a.ts\n');
    expect(linked).toHaveBeenCalledTimes(1);
    const rounds = await roundsIn(state);
    expect(rounds).toEqual([{ hasLanded: false, number: 1, scopes: ['a.ts'], tree: new Map() }]);
    linked.mockRejectedValue(new Error('EIO'));
    const context = { repository: world.repository, scopes: ['a.ts'], state };
    const failed = begin(context, new Map(), { records: [], rounds });
    expect(await rejectionOf(failed)).toBe('Error: EIO');
  } finally {
    linked.mockRestore();
  }
});

test('a finding held back stays listed past the next walk, and its round, which a record still names, is kept', async () => {
  const world = await rig({ 'a.ts': TEN });
  await settled(world, { scopes: ['a.ts'] });
  await finds(world, { 'a.ts': [on('9')] });
  await Bun.write(`${world.repository}/a.ts`, `new\n${TEN}`);
  await walk(world, 'a.ts');
  await finds(world);
  await Bun.write(`${world.repository}/a.ts`, `newer\n${TEN}`);
  await walk(world, 'a.ts');
  expect(await ask(world, '--report', '--held')).toContain('"on 9" → "fix on 9"');
  const state = `${world.repository}/.git/line-walk`;
  const [record] = await all(state);
  const records = record === undefined ? [] : [{ ...record, round: 2 }];
  const context = { repository: world.repository, scopes: ['a.ts'], state };
  await begin(context, new Map(), { records, rounds: await roundsIn(state) });
  const kept = await roundsIn(state);
  expect(kept.map(({ number }) => `${number}`).toSorted(byCodeUnit)).toEqual(['2', '3', '4']);
});

test('a round nothing needs is removed as another begins: one its scopes have a newer of and no record was walked in, or since', async () => {
  const world = await rig({ 'a.ts': 'one\n' });
  await finds(world);
  const directory = `${world.repository}/.git/line-walk/rounds`;
  const files = async (): Promise<string[]> => {
    const names = await process.getBuiltinModule('node:fs/promises').readdir(directory);
    return names.toSorted(byCodeUnit);
  };
  await walk(world, 'a.ts');
  await Bun.write(`${directory}/1.landed`, '');
  await edit(world, 'two\n');
  await walk(world, 'a.ts');
  await edit(world, 'three\n');
  await walk(world, 'a.ts');
  expect(await files()).toEqual(['1.json', '1.landed', '2.json', '3.json']);
  await edit(world, 'four\n');
  await walk(world, 'a.ts');
  expect(await files()).toEqual(['2.json', '3.json', '4.json']);
});

test.each([
  ['a finding with no weight', 'a.ts', found('x', { weight: undefined })],
  ['a fault with no witness', 'a.ts', fault('x', { witness: ' ' })],
  ["a walk's finding citing no place", 'stack:a.ts', found('x', { rung: 'stack' })],
])('%s breaks the contract, so its walk is an error', async (_name, unit, finding) => {
  const world = await rig({ 'a.ts': TEN });
  await finds(world, { [unit]: [finding] });
  const said = await walk(world, 'a.ts');
  expect(said).toContain(` ${unit} error\n`);
  expect(said).toEndWith(`2 walked, 1 errors\nround 1 not settled: 1 to walk · a.ts · ${NONE}\n`);
});

test('a run stopped with a unit left to walk says so, its round not settled', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const stop = new AbortController();
  const [stdout, stderr] = [stream(), stream()];
  // a.ts told, so its walk over; the short ladder's one walk is left
  const told = (text: string): void => {
    stdout.write(text);
    stop.abort();
  };
  const code = await run([repository, 'a.ts', '--jobs', '1'], {
    env,
    now: Date.now,
    signal: stop.signal,
    skill: await shortSkill(root),
    stderr: stderr.write,
    stdout: told,
  });
  expect([code, stderr.text(), stdout.text()]).toEqual([
    0,
    '',
    `file a.ts 0 findings\n1 walked, 1 left unwalked: the run ended, 0 errors\nround 1 not settled: 1 to walk · a.ts · ${NONE}\n`,
  ]);
});

test('a run whose last file goes while it walks still counts its walks', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const claude = `${root}/bin/claude`;
  await Bun.write(claude, `#!/bin/sh\n${process.execPath} ${FAKE} "$@"\nrm -f a.ts\n`);
  await Bun.$`chmod 755 ${claude}`;
  expect(await invoke(env, [repository, 'a.ts', '--jobs', '1'])).toEqual({
    code: 0,
    stderr: '',
    stdout:
      'file a.ts 0 findings\nwalk stack:a.ts 1 findings\n2 walked, 0 errors\nnothing to walk: no file is left under the scopes\n',
  });
});

test("a rung the ladder gains reaches each file already walked, its open proposals first left for their verdicts; one gone or moved walks nothing again, nor does a new one over a record from before a walk's rungs were kept", async () => {
  const { env, repository, root } = await rig({
    'finding.ts': 'a\n',
    'old.ts': 'b\n',
    'x.ts': 'c\n',
  });
  const state = `${repository}/.git/line-walk`;
  const skill = await shortSkill(root);
  const text = await Bun.file(`${skill}/SKILL.md`).text();
  const [line, file] = ['| line | l | — |\n', '| file | f | — |\n'];
  const walkOn = async (...rows: readonly string[]): Promise<string> => {
    await Bun.write(`${skill}/SKILL.md`, text.split(`${line}${file}`).join(rows.join('')));
    const scopes = ['finding.ts', 'old.ts', 'x.ts'];
    const { stderr, stdout } = await invoke(env, [repository, ...scopes, '--jobs', '1'], { skill });
    return `${stderr}${stdout}`;
  };
  expect(await walkOn(line, file)).toContain('\n4 walked, 0 errors\n');
  const old = await load(state, 'old.ts');
  expect(old).toMatchObject({ rungs: ['line', 'file'] });
  // as a ledger from before rungs were kept holds it
  await save(state, {
    ...old,
    digest: old?.digest ?? '',
    findings: [],
    rungs: undefined,
    unit: 'old.ts',
  });
  expect(await walkOn(file, line)).toStartWith(QUIET);
  expect(await walkOn(file)).toStartWith(QUIET);
  const gained = await walkOn(line, '| block | b | — |\n', file);
  expect(gained).toStartWith(
    'file x.ts 0 findings\n1 walked, 1 awaiting verdicts (--rewalk-open), 0 errors\nround 1 not settled: 1 to walk ',
  );
  expect(await load(state, 'x.ts')).toMatchObject({ rungs: ['line', 'block', 'file'] });
});

test('a scope is one however it is spelled, relative or absolute: what one walks another finds walked', async () => {
  const world = await rig({ 'lib/finding.ts': 'a\n', 'lib/plain.ts': 'b\n' });
  expect(await walk(world, 'lib')).toContain('directory lib 0 findings\n');
  const spelled = ['./lib/', 'lib/../lib', `${world.repository}/lib`];
  const again = await Promise.all(spelled.map(async (scope) => walk(world, scope)));
  const fresh = `${QUIET}round 1 not settled: 4 to judge · lib · ${NONE}\n`;
  expect(again).toEqual(spelled.map(() => fresh));
});
