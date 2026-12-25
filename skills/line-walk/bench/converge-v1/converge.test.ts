// The harness end to end, no model spent: how a run starts, resumes, is capped and ends (its driver: walk.test.ts; its landings: land.test.ts, check.test.ts).
import { expect, test } from 'bun:test';
import { held } from '#claim';
import { watchdogFor } from '#walker';
import { childOf } from './child';
import { BOTH, PLANTS, SMALL, clonesOf, refusalOf, rigOf, started } from './fake-rig';
import { type Round, endOf } from './report';
import { rootOf } from './root';
import { harnessOf } from './run';

const fs = process.getBuiltinModule('node:fs');
const REAL = fs.realpathSync(`${import.meta.dir}/../..`);
const KILLED = 137;
const LAST_ROUND = 6;
const LEFT = 3;
const DEAR = '100';
const WALK_LIMIT = 5;
const PERMISSIONS = 0o1000;
const PRIVATE = 0o700;

const callsOf = (runs: string, prefix: string): number =>
  fs.readdirSync(`${runs}/one/calls`).filter((name) => name.startsWith(prefix)).length;

test('a run stopped between two landings goes on from the next one, walking and judging nothing again, by what was frozen as it started; its clone names neither its source nor the plants', async () => {
  const stops: string[] = [];
  const rig = await rigOf({
    heard: (text, stop) => {
      // the first landing alone: the resumed run tells it again
      if (!text.startsWith('r1 landed') || stops.length > 0) {
        return;
      }
      stops.push(text);
      stop();
    },
  });
  const { environment, home, repository, run, runs, target } = rig;
  const stopped = await refusalOf(run('one', ...BOTH, '--target', target));
  expect(stopped).toBe('Error: stopped');
  expect(await run()).toBe('runs 1\none · unfinished\n');
  const clones = clonesOf(rig).map((clone) => `${clone}/tree/.git`);
  const told = Bun.spawnSync(['grep', '-rlE', `${repository}|amend`, ...clones]);
  expect(told.stdout.toString()).toBe('');
  const files = clones.flatMap((clone) => fs.readdirSync(clone));
  expect(files).toContain('HEAD');
  expect(files).not.toContain('FETCH_HEAD');
  expect(files).not.toContain('logs');
  await Bun.write(`${target}/proofs.ts`, "console.log('changed');\n");
  expect(await harnessOf(['one'], environment)).toStartWith(`${runs}/one/frozen/harness/`);
  const said = await run('one');
  expect(said).toContain('settled after round 2 · plants fixed 2 alpha beta');
  expect(said).toMatch(/ · frozen [\da-f]{8}\n/u);
  expect(callsOf(runs, 'r1-walk')).toBe(PLANTS.length);
  const verdicts = await Bun.file(`${home}/verdicts`).text();
  expect(verdicts.trim().split('\n')).toHaveLength(PLANTS.length);
  await Bun.write(`${runs}/one/frozen/target/proofs.ts`, '');
  expect(await refusalOf(run('one'))).toContain('is not as it was frozen');
});

test('a run is refused without a driver and an auditor, with another than its own, under a bad name, beside another run, and once its clone is gone', async () => {
  const rig = await rigOf();
  const { home, run, runs, target } = rig;
  expect(await refusalOf(run('one', '--target', target))).toContain('needs --driver');
  expect(await refusalOf(run('one', '--driver', SMALL))).toContain('and --auditor');
  expect(await refusalOf(run('../one'))).toContain('usage: ');
  expect(await refusalOf(run('one', '--smoke', '--dollars', '99'))).toContain('usage: ');
  await Bun.write(`${home}/verdict-fails`, '');
  const refused = await refusalOf(run('one', ...BOTH, '--target', target));
  expect(refused).toMatch(/a verdict on src\/\w+\.ts 1@\w+ exited 1: no such finding/u);
  expect(await refusalOf(run('one', '--driver', REAL))).toContain('name another run');
  await held(`${runs}/lock`, async () => {
    expect(await refusalOf(run('one'))).toContain('holds the bench: one at a time');
  });
  for (const clone of clonesOf(rig)) {
    fs.rmSync(clone, { force: true, recursive: true });
  }
  expect(await refusalOf(run('one'))).toContain('is gone: start another run');
});

test('a target whose clone would hold this bench, whose proof does not show its plant, whose plant does not apply or whose install fails starts nothing', async () => {
  const [bench, blind] = await Promise.all([rigOf({ files: { 'src/converge.ts': '' } }), rigOf()]);
  expect(await started(bench, 'one')).toContain('holds this bench');
  await Bun.write(`${blind.target}/proofs.ts`, "console.log('fixed');\n");
  expect(await started(blind, 'one')).toContain('does not show them: alpha, beta');
  const file = `${blind.target}/target.json`;
  const text = await Bun.file(file).text();
  await Bun.write(file, text.replace('/bin/mkdir', '/usr/bin/false'));
  expect(await started(blind, 'two')).toContain("the target's install exited 1");
  await Bun.write(`${blind.target}/plants/beta.patch`, 'no patch\n');
  expect(await started(blind, 'three')).toMatch(/git -C .* apply --index .*beta\.patch: /u);
});

test('a run ends on a judge or a driver that fails three times, on a driver that lists no units, and on no claude', async () => {
  const { home, run, runs, target } = await rigOf();
  await Bun.write(`${home}/walker-fails`, '9');
  const failed = await refusalOf(run('one', ...BOTH, '--target', target));
  expect(failed).toContain('its walker exited 3');
  await Bun.write(`${home}/walker-fails`, '0');
  await Bun.write(`${home}/judge-limited`, '3');
  expect(await refusalOf(run('one'))).toContain('r1-judge: claude exited 0: Error: limited');
  fs.rmSync(`${runs}/one/steps/r1-walk.json`);
  fs.renameSync(`${home}/bin/claude`, `${home}/claude`);
  expect(await refusalOf(run('one'))).toBe('Error: no claude on PATH');
  fs.renameSync(`${home}/claude`, `${home}/bin/claude`);
  const driver = `${home}/driver`;
  fs.cpSync(SMALL, driver, { recursive: true });
  await Bun.write(`${driver}/SKILL.md`, 'no ladder\n');
  const listless = run('two', '--driver', driver, '--auditor', SMALL, '--target', target);
  expect(await refusalOf(listless)).toMatch(
    /r1: the driver's list of units exited 1: .*is no line-walk directory/su,
  );
});

test('a run at its cap on walks ends capped, its whole rounds told and scored, and goes on from there once the cap is raised, by the round and then by the audit', async () => {
  const { run, runs, target } = await rigOf();
  // one walk into round 2
  const capped = await run('one', ...BOTH, '--target', target, '--walks', '3');
  expect(capped).toMatch(/capped at round 2 · plants fixed 2 alpha beta · .* · audit not done · /u);
  expect(capped).toContain(' · caps 3 walks, $150 · ');
  expect(capped).toMatch(/^1 \| 2 \| /mu);
  expect(capped).not.toMatch(/settled after|^2 \| /mu);
  expect(callsOf(runs, 'r1-walk') + callsOf(runs, 'r2-walk')).toBe(LEFT);
  const summary = await Bun.file(`${runs}/one/summary.txt`).text();
  expect(await run('one')).toBe(summary);
  expect(await run('one', '--walks', '2')).toBe(summary);
  // round 2 whole and settled, but nothing left to audit it with
  const unaudited = await run('one', '--walks', '4');
  expect(unaudited).toMatch(/capped at round 2 · .* · audit not done · /u);
  expect(unaudited).toMatch(/^2 \| 0 \| /mu);
  const done = await run('one', '--walks', '99');
  expect(done).toContain('settled after round 2 · plants fixed 2 alpha beta');
  expect(done).toContain('audit 0 faults left');
  expect(done).toContain(' · caps 99 walks, $150 · ');
  // no whole round was walked again
  expect(callsOf(runs, 'r1-walk')).toBe(PLANTS.length);
  expect(await refusalOf(run('one', '--walks', 'all'))).toContain('usage: ');
});

test('no pass starts a walk past the cap, four at once, even as they refuse each other, nor any claude once the dollars are spent; in round 1 the planted tree is what is scored', async () => {
  const [walks, dollars] = await Promise.all([rigOf(), rigOf()]);
  const argv = ['one', '--driver', REAL, '--auditor', SMALL, '--walks', '1', '--target'];
  const few = await walks.run(...argv, walks.target);
  expect(few).toContain('capped at round 1 · plants fixed 0 · present 2 alpha beta');
  expect(callsOf(walks.runs, '')).toBeLessThanOrEqual(1);
  // the last pass allowed is the one that meets the cap
  await Bun.write(`${dollars.home}/driver-stops`, '2');
  await Bun.write(`${dollars.home}/price`, DEAR);
  const dear = await dollars.run('one', ...BOTH, '--target', dollars.target, '--dollars', '199');
  expect(dear).toContain('capped at round 1 · plants fixed 0 · present 2 alpha beta');
  expect(dear).toContain('$200.00, the audit');
  expect(dear).toContain(' · caps 400 walks, $199 · ');
  expect(callsOf(dollars.runs, '')).toBe(PLANTS.length);
});

test('a round ends the run stalled when nothing of it landed and a fault stands, unsettled when the last one still accepts one', () => {
  const spent = { calls: 1, dollars: 0, lost: 0, minutes: 0, seconds: 0, waited: 0 };
  const proposal = {
    id: 'a',
    proposal: 'p',
    ref: '1@a',
    rung: 'file',
    unit: 'u',
    what: 'w',
    why: 'y',
  };
  const ruling = {
    duplicates: '',
    id: 'a',
    reverses: false,
    stands: true,
    verdict: 'accept',
    weight: 'fault',
    why: 'y',
  } as const;
  const landing = { head: 'h', id: 'a', lines: 1, lost: [], strays: [] };
  const round: Round = {
    carried: [],
    judged: [{ proposal, ruling }],
    landings: [{ ...landing, outcome: 'landed' }],
    number: 1,
    said: '',
    spent,
    walks: spent,
  };
  expect(endOf(round)).toBeUndefined();
  expect(endOf({ ...round, number: LAST_ROUND })).toBe('unsettled');
  expect(endOf({ ...round, landings: [{ ...landing, outcome: 'loosened' }] })).toBe('stalled');
  expect(endOf({ ...round, judged: [] })).toBe('settled');
  // a fault carried in and rejected: closed by the judge's word that it is gone, never by being called a duplicate of what did not land
  const rejected = { ...ruling, stands: false, verdict: 'reject' } as const;
  const carried = { ...round, carried: ['a'], landings: [] };
  const endWith = (how: Partial<typeof ruling | typeof rejected>): string | undefined =>
    endOf({ ...carried, judged: [{ proposal, ruling: { ...rejected, ...how } }] });
  expect(endWith({})).toBe('settled');
  expect(endWith({ stands: true })).toBe('stalled');
  expect(
    endOf({ ...carried, judged: [{ proposal, ruling: { ...rejected, duplicates: 'b' } }] }),
  ).toBe('stalled');
});

test('every call has a limit of its own, is charged it when it dies, and holds it against the cap while it runs', async () => {
  const [died, many] = await Promise.all([
    rigOf(),
    rigOf({ files: { 'src/five.ts': '', 'src/four.ts': '', 'src/three.ts': '' } }),
  ]);
  await Bun.write(`${died.home}/walker-fails`, '1');
  const said = await died.run('one', ...BOTH, '--target', died.target);
  expect(said).toMatch(/r1: the driver exited 1: .*its walker exited 3.*; run again/u);
  // each answer a dollar, and the walk that died
  expect(said).toContain('(1 left no envelope, charged at the limit)');
  const calls = Number(/ (?<calls>\d+) claude calls/u.exec(said)?.groups?.['calls']);
  expect(said).toContain(` · $${calls - 1 + WALK_LIMIT}.00, the audit's`);
  const limits = await Bun.file(`${died.home}/limits`).text();
  expect(new Set(limits.trim().split('\n'))).toEqual(
    new Set(['--json-schema 10', 'acceptEdits 10', 'walk 5']),
  );
  await Bun.write(`${many.home}/price`, String(WALK_LIMIT));
  const argv = ['one', '--driver', REAL, '--auditor', SMALL, '--dollars', '12', '--target'];
  const capped = await many.run(...argv, many.target);
  expect(capped).toContain('capped at round 1');
  expect(callsOf(many.runs, '')).toBeLessThanOrEqual(2);
});

test("a run's clones are in no repository, its owner's alone, found again whatever the scratch is by then, kept while a cap holds it and gone once it is done", async () => {
  const rig = await rigOf();
  const { environment, repository, run, runs, scratch, target } = rig;
  environment['CONVERGE_SCRATCH'] = repository;
  expect(await started(rig, 'none')).toContain('is in the repository');
  environment['CONVERGE_SCRATCH'] = scratch;
  await run('one', ...BOTH, '--target', target, '--walks', '3');
  const [clone = ''] = clonesOf(rig);
  expect(await Bun.file(`${runs}/one/root`).text()).toBe(clone);
  expect(fs.statSync(clone).mode % PERMISSIONS).toBe(PRIVATE);
  environment['CONVERGE_SCRATCH'] = `${scratch}/gone`;
  expect(await run('one', '--walks', '99')).toContain('settled after round 2');
  expect(clonesOf(rig)).toEqual([]);
  // no cleaner of macOS's empties it, as it does TMPDIR
  const { PATH } = environment;
  expect(await rootOf(`${scratch}/other`, { PATH })).toStartWith('/private/var/tmp/t-');
});

test('--smoke makes one walk, one judge and one lander call, tells what each confirmed, and leaves no clone', async () => {
  const rig = await rigOf({ files: { 'src/notes.md': '# n\n' } });
  const argv = ['--smoke', '--driver', REAL, '--auditor', SMALL, '--target', rig.target];
  const said = await rig.run('one', ...argv);
  expect(said).toContain('walk: claude is logged in with the environment a run gives it');
  expect(said).toMatch(/walk: the driver read the answer and kept its record of \S+/u);
  expect(said).toContain('judge: its structured_output holds a ruling as asked for: accept, ');
  expect(said).toContain('lander: its edits of src/alpha.ts and src/notes.md were accepted\n');
  expect(said).toEndWith('smoke passed · 3 calls, $3.00 of $15\n');
  expect(clonesOf(rig)).toEqual([]);
  expect(await refusalOf(rig.run('one', ...argv))).toContain('is a run already: name another');
  await Bun.write(`${rig.home}/smoke-lands`, '1');
  expect(await refusalOf(rig.run('two', ...argv))).toContain('and left src/notes.md unedited');
  const driver = `${rig.home}/driver`;
  const bad = ['--smoke', '--driver', driver, '--auditor', SMALL, '--target', rig.target];
  await Bun.write(`${driver}/walk.ts`, '');
  expect(await refusalOf(rig.run('three', ...bad))).toContain('the driver called no claude');
  await Bun.write(`${driver}/walk.ts`, "Bun.spawnSync(['claude', '-p', 'x']);\n");
  expect(await refusalOf(rig.run('four', ...bad))).toContain('kept no clean record of it');
  expect(clonesOf(rig)).toEqual([]);
});

test('a process past its time is killed with what it started', async () => {
  const log = `${Bun.env['TMPDIR']}/child`;
  await using watchdog = watchdogFor();
  const { signal } = new AbortController();
  const command = ['/bin/sh', '-c', 'sleep 60 & wait'];
  // its time is up at once
  const child = { cwd: '/', log, seconds: 0 };
  expect(await childOf(command, child, { env: {}, signal, watchdog })).toBe(KILLED);
});

test('the entry lists its runs, drives one by the copy of the harness frozen in it, and says a refusal on stderr, exit 1', async () => {
  const { environment, home, runs, target } = await rigOf();
  await Bun.write(`${home}/silent`, '');
  fs.mkdirSync(environment['TMPDIR'] ?? '');
  const entry = (...argv: readonly string[]): string => {
    const done = Bun.spawnSync([process.execPath, `${import.meta.dir}/converge.ts`, ...argv], {
      env: { CONVERGE_LOAD: '9999', ...environment },
    });
    return `${done.exitCode} ${done.stdout.toString()}${done.stderr.toString()}`;
  };
  expect(await harnessOf([], environment)).toBe(`${import.meta.dir}/converge.ts`);
  expect(entry()).toBe('0 runs 0\n');
  expect(entry('one', ...BOTH, '--target', target)).toContain('settled after round 1');
  // the prompts, the target and the drivers, and none of the tests
  const frozen = fs.readdirSync(`${runs}/one/frozen/harness/bench/converge-v1`);
  expect(frozen).toContain('judge.md');
  expect(frozen.filter((name) => /test|fake/u.test(name))).toEqual([]);
  expect(entry('A')).toMatch(/^1 converge: .*usage: /u);
});
