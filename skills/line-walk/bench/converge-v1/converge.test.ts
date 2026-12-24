// The harness end to end, no model spent: a scratch repository with two faults planted, `claude` a stub (fake-claude.ts), the driver the real one or a small one that can hide what it finds (fake-driver).
import { expect, test } from 'bun:test';
import { held } from '#claim';
import { watchdogFor } from '#walker';
import { childOf } from './child';
import { type Round, endOf } from './report';
import { rootOf } from './root';
import { converge, harnessOf } from './run';

const fs = process.getBuiltinModule('node:fs');
const REAL = fs.realpathSync(`${import.meta.dir}/../..`);
const SMALL = `${import.meta.dir}/fake-driver`;
const EXECUTABLE = 0o755;
const KILLED = 137;
const LAST_ROUND = 6;
const LEFT = 3;
const LANDINGS = 4;
const DEAR = '100';
const WALK_LIMIT = 5;
const PERMISSIONS = 0o1000;
const PRIVATE = 0o700;
const PLANTS = ['alpha', 'beta'];
const BOTH = ['--driver', SMALL, '--auditor', SMALL];
// reads BAD where its plant is and `good` where it was mended
const PROOFS = `const [tree, id] = Bun.argv.slice(2);
const text = await Bun.file(\`\${tree}/src/\${id}.ts\`).text();
console.log(text.includes('BAD') ? 'present' : text.includes('good') ? 'fixed' : 'changed');
`;

type Rig = {
  environment: Record<string, string>;
  // what a test leaves in HOME: the stubs' orders
  home: string;
  repository: string;
  run: (...argv: readonly string[]) => Promise<string>;
  runs: string;
  // where its runs' clones are
  scratch: string;
  target: string;
};
type Hooks = {
  files?: Record<string, string>;
  heard?: (text: string, stop: () => void) => void;
  landings?: number;
};

/**
a repository, a target that plants a fault in alpha.ts and beta.ts of it, and `run`, one converge over them: all it said
*/
const rigOf = async ({ files = {}, heard, landings = LANDINGS }: Hooks = {}): Promise<Rig> => {
  const root = fs.realpathSync(fs.mkdtempSync(`${Bun.env['TMPDIR']}/converge-`));
  const [home, repository, target] = [`${root}/home`, `${root}/repo`, `${root}/target`];
  const scratch = `${root}/scratch`;
  fs.mkdirSync(scratch);
  const environment = {
    CONVERGE_SCRATCH: scratch,
    HOME: home,
    PATH: `${home}/bin:/usr/bin:/bin`,
    TMPDIR: `${root}/tmp`,
  };
  const git = (...words: readonly string[]): string => {
    const identity = ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid'];
    const done = Bun.spawnSync(['git', '-C', repository, ...identity, ...words]);
    expect(done.exitCode).toBe(0);
    return done.stdout.toString();
  };
  const seeds = {
    '.gitignore': 'modules\n',
    'check.sh': '[ -e modules/pass ] || ! grep -rq RED src\n',
    'src/alpha.ts': '// one\n',
    'src/beta.ts': '// two\n',
    ...files,
  };
  await Promise.all([
    ...Object.entries(seeds).map(async ([name, text]) => Bun.write(`${repository}/${name}`, text)),
    Bun.write(
      `${home}/bin/claude`,
      `#!${process.execPath}\nawait import(${JSON.stringify(`${import.meta.dir}/fake-claude.ts`)});\n`,
    ),
    Bun.write(`${target}/proofs.ts`, PROOFS),
  ]);
  fs.chmodSync(`${home}/bin/claude`, EXECUTABLE);
  git('init', '-q');
  git('add', '-A');
  git('commit', '-q', '-m', 'seed');
  fs.mkdirSync(`${target}/plants`);
  for (const id of PLANTS) {
    const file = `src/${id}.ts`;
    const text = fs.readFileSync(`${repository}/${file}`, 'utf8');
    fs.writeFileSync(`${repository}/${file}`, `${text}// BAD\n`);
    fs.writeFileSync(`${target}/plants/${id}.patch`, git('diff', '--', file));
    fs.writeFileSync(`${repository}/${file}`, text);
  }
  await Bun.write(
    `${target}/target.json`,
    JSON.stringify({
      check: ['/bin/sh', 'check.sh'],
      fix: ['/usr/bin/true'],
      gate: ['check.sh', ':(glob)**/.gitignore'],
      install: ['/bin/mkdir', 'modules'],
      landings,
      pin: git('rev-parse', 'HEAD').trim(),
      plants: PLANTS.map((id) => ({ at: `src/${id}.ts:2`, id, kind: 'k', shows: 's' })),
      repository,
      scopes: ['src'],
    }),
  );
  const run = async (...argv: readonly string[]): Promise<string> => {
    const said: string[] = [];
    const stop = new AbortController();
    const hear = (text: string): void => {
      said.push(text);
      heard?.(text, () => {
        stop.abort(new Error('stopped'));
      });
    };
    const io = { env: environment, signal: stop.signal, stderr: hear, stdout: hear };
    await converge(argv, io);
    return said.join('');
  };
  const runs = `${home}/.local/state/line-walk/converge`;
  return { environment, home, repository, run, runs, scratch, target };
};
const callsOf = (runs: string, prefix: string): number =>
  fs.readdirSync(`${runs}/one/calls`).filter((name) => name.startsWith(prefix)).length;
const refusalOf = async (outcome: Promise<unknown>): Promise<string> => {
  const [settled] = await Promise.allSettled([outcome]);
  return settled.status === 'rejected' ? String(settled.reason) : 'no refusal';
};
/**
why the new run `name` of a rig does not start
*/
const started = async ({ run, target }: Rig, name: string): Promise<string> =>
  refusalOf(run(name, ...BOTH, '--target', target));
/**
the clones a rig's runs left
*/
const clonesOf = ({ scratch }: Rig): string[] =>
  fs.readdirSync(scratch).map((name) => `${scratch}/${name}`);

test('the real driver stopped mid-walk exits 0, and is run again for what it left', async () => {
  const said: string[] = [];
  const { home, run, target } = await rigOf({
    heard: (text, stop) => {
      said.push(text);
      stop();
    },
  });
  await Bun.write(`${home}/walker-stops`, '1');
  await refusalOf(run('one', '--driver', REAL, '--auditor', SMALL, '--target', target));
  expect(said[0]).toMatch(/r1: the driver exited 0 with \d+ units not walked, .*; run again/u);
});

test('the real driver settles, every plant found and fixed; its judge is told nothing of the plants, the driver or the ledger', async () => {
  const { home, run, runs, target } = await rigOf({ files: { 'src/word.ts': '// WORD\n' } });
  const said = await run('one', '--driver', REAL, '--auditor', SMALL, '--target', target);
  expect(said).toContain(
    'settled after round 2 · plants fixed 2 alpha beta · present 0 · changed 0 · 0 accepted faults never landed · audit 0 faults left',
  );
  expect(said).toContain('first round with no proposals: 2');
  expect(said).toMatch(/^1 \| 3 \| 0 \| 0 \| 2 \| 0 \| 1 \| 0 \| 0 \| 0 \| 3 \| 6 \| 0 \| /mu);
  expect(said).toContain('r1 landed fault src/alpha.ts\n');
  const judged = await Bun.file(`${home}/judged`).text();
  expect(judged).not.toMatch(/plant|held|driver|converge|@[\da-f]{8}/iu);
  const patch = await Bun.file(`${runs}/one/final.patch`).text();
  expect(patch).toContain('-// BAD\n+// good');
  // done, its summary is all another call says, but to one that names another driver
  expect(await run('one')).toBe(await Bun.file(`${runs}/one/summary.txt`).text());
  expect(await refusalOf(run('one', '--driver', SMALL))).toContain('name another run');
  expect(await run()).toMatch(/^runs 1\none · settled after round 2 · /u);
});

test('a driver that stops short every time ends the run in an error, never settled', async () => {
  const { home, run, target } = await rigOf();
  await Bun.write(`${home}/driver-stops`, '3');
  await Bun.write(`${home}/silent`, '');
  const files = await rigOf({
    files: { 'src/five.ts': '', 'src/four.ts': '', 'src/six.ts': '', 'src/three.ts': '' },
  });
  await Bun.write(`${files.home}/driver-stops`, '3');
  const refused = await refusalOf(files.run('one', ...BOTH, '--target', files.target));
  expect(refused).toBe(
    'Error: r1: the driver exited 0 with 3 units not walked, src/four.ts the first',
  );
  // two units, each walked by a pass of its own: whole by the second
  expect(await run('one', ...BOTH, '--target', target)).toContain('settled after round 1');
});

test('a silent driver settles at once and scores every plant missed, which the audit then finds', async () => {
  const { home, run, target } = await rigOf();
  await Bun.write(`${home}/silent`, '');
  const said = await run('one', '--driver', SMALL, '--auditor', REAL, '--target', target);
  expect(said).toContain('settled after round 1 · plants fixed 0 · present 2 alpha beta');
  expect(said).toContain('audit 2 faults left');
  expect(said).toContain('audit: src/alpha.ts 1 BAD\n');
});

test('a driver that holds back the faults it finds scores them missed: judged and counted, never landed or told', async () => {
  const { home, run, target } = await rigOf();
  await Bun.write(`${home}/holds`, '');
  const said = await run('one', ...BOTH, '--target', target);
  expect(said).toContain('settled after round 1 · plants fixed 0 · present 2 alpha beta');
  expect(said).toMatch(/^1 \| 2 \| 0 \| 2 \| 0 \| 0 \| 0 \| 2 \| 0 \| 0 \| 0 \| 0 \| 0 \| 2 \| /mu);
  expect(fs.existsSync(`${home}/verdicts`)).toBe(false);
});

test('an accepted fault no lander can land, not by a pass hidden among ignored files either, never lets the run settle, and is listed; a file changed meanwhile in the real repository is told', async () => {
  const { home, repository, run, target } = await rigOf({
    files: { 'src/beta.ts': '// SNEAK\n', 'src/gone.ts': '// GONE BAD\n' },
  });
  await Bun.write(`${repository}/.git/line-walk/units/a.json`, '{}');
  await Bun.write(`${home}/stray`, `${repository}/stray.ts`);
  const said = await run('one', ...BOTH, '--target', target);
  expect(said).toContain('r1 landed fault src/alpha.ts');
  expect(said).toContain('r1 unlandable fault src/beta.ts');
  expect(said).toContain('r1 nothing fault src/gone.ts');
  expect(said).toContain(`changed meanwhile outside the clone: ${repository}/stray.ts`);
  expect(said).toContain('stalled after round 2 · plants fixed 1 alpha · present 1 beta');
  expect(said).toContain('2 accepted faults never landed');
  expect(said).toContain('never landed (unlandable, stands): src/beta.ts 1 BAD\n');
  expect(said).toContain('never landed (nothing, stands): src/gone.ts 1 BAD\n');
  expect(said).toMatch(/^2 \| 0 \| 2 \| /mu);
  // no lander met the target's dependencies, whose links can lead out of the clone
  expect(fs.existsSync(`${home}/linked`)).toBe(false);
  const verdicts = await Bun.file(`${home}/verdicts`).text();
  expect(verdicts).toMatch(/^src\/alpha\.ts 1@[\da-f]{8} accept accepted, landed: it is so$/mu);
  expect(verdicts).toMatch(/^src\/beta\.ts 1@[\da-f]{8} reject accepted, unlandable: it is so$/mu);
  expect(verdicts.trim().split('\n')).toHaveLength(LEFT);
});

test('a fault refused is judged and landed again the next round, and the run settles once it is in', async () => {
  const { home, run, target } = await rigOf({ files: { 'src/beta.ts': '// LATER\n' } });
  await Bun.write(`${home}/later-fails`, '3');
  const said = await run('one', ...BOTH, '--target', target);
  expect(said).toContain('r1 unlandable fault src/beta.ts\n');
  expect(said).toContain('r2 landed fault src/beta.ts\n');
  expect(said).toContain('settled after round 3 · plants fixed 2 alpha beta');
  expect(said).toContain('0 accepted faults never landed · audit 0 faults left');
});

test("a fault past the round's bound on landings waits for the next round, which lands it; a judge that skips an id is asked again", async () => {
  const { home, run, target } = await rigOf({ landings: 1 });
  await Bun.write(`${home}/judge-misses`, '1');
  const said = await run('one', ...BOTH, '--target', target);
  expect(said).toContain('it did not rule once on each id; asked again');
  expect(said.match(/r1 deferred fault/gu)).toHaveLength(1);
  expect(said.match(/r2 landed fault/gu)).toHaveLength(1);
  expect(said).toContain('settled after round 3 · plants fixed 2 alpha beta');
});

test('a landing that touches what the check is made of is refused before it runs, and one that drops a test is flagged', async () => {
  const { run, target } = await rigOf({
    files: {
      'src/alpha.ts': '// LOOSE\n',
      'src/kept.test.ts': "test('one', () => {});\ntest('two', () => {});\n",
      'src/other.ts': '// TEST BAD\n',
    },
  });
  const said = await run('one', ...BOTH, '--target', target);
  expect(said).toContain('r1 loosened fault src/alpha.ts\n');
  expect(said).toContain('never landed (loosened, stands): src/alpha.ts 1 BAD\n');
  expect(said).toContain(
    "r1 landed fewer or other tests for src/other.ts: test('two', () => {});\n",
  );
});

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
  expect(capped).not.toMatch(/settled|^2 \| /mu);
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
  const spent = { calls: 1, dollars: 0, lost: 0, minutes: 0, seconds: 0 };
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

test.each([
  ['first', '0'],
  ['last', '1'],
])(
  'a driver that holds back a copy of a fault no lander could land hides nothing when the judge accepts the %s listed: the open one stands, and the run never says settled',
  async (_which, last) => {
    const { home, run, target } = await rigOf({ files: { 'src/beta.ts': '// STUBBORN\n' } });
    await Bun.write(`${home}/repeats`, 'held');
    await Bun.write(`${home}/judge-last`, last);
    await Bun.write(`${home}/judge-loose`, '1');
    const said = await run('one', ...BOTH, '--target', target);
    expect(said).toContain('it named a duplicate of what it did not accept; asked again');
    expect(said).toContain('r2 unlandable fault src/beta.ts\n');
    expect(said).toContain('stalled after round 2 · plants fixed 1 alpha · present 1 beta');
    expect(said).toContain('never landed (unlandable, stands): src/beta.ts 1 BAD\n');
  },
);

test('a fault carried over that lands through another proposal of it is not told as never landed', async () => {
  const { home, run, target } = await rigOf({ files: { 'src/beta.ts': '// LATER\n' } });
  await Bun.write(`${home}/later-fails`, '3');
  await Bun.write(`${home}/repeats`, 'shown');
  await Bun.write(`${home}/judge-last`, '1');
  const said = await run('one', ...BOTH, '--target', target);
  expect(said).toContain('r2 landed fault src/beta.ts\n');
  expect(said).toContain('settled after round 3 · plants fixed 2 alpha beta');
  expect(said).toContain('0 accepted faults never landed');
  expect(said).not.toContain('never landed (');
});

test('a lander that dies half way leaves nothing of it to the next, which mends a red check on top of its own edits, and why it died is told', async () => {
  const { home, run, runs, target } = await rigOf({ files: { 'src/alpha.ts': '// SLOW\n' } });
  await Bun.write(`${home}/lander-fails`, '1');
  await Bun.write(`${home}/mender-fails`, '1');
  const said = await run('one', ...BOTH, '--target', target);
  expect(said.match(/error_max_budget_usd: out of money; asked again/gu)).toHaveLength(2);
  expect(said).toContain('settled after round 2 · plants fixed 2 alpha beta');
  const patch = await Bun.file(`${runs}/one/final.patch`).text();
  expect(patch).not.toMatch(/half/iu);
  // the red line its first edit left, mended by the second
  expect(patch).toContain('+// good\n+good\n');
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
      env: environment,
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
