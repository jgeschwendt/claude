// A run's driver, end to end: the real one, or a small one (fake-driver) that hides what it finds, stops short or refuses what it is told.
import { expect, test } from 'bun:test';
import { list, parse, record, unknown } from 'verax';
import { byCodeUnit } from '#units';
import { watchdogFor } from '#walker';
import { BOTH, QUIET, SMALL, clonesOf, refusalOf, rigOf } from './fake-rig';
import { startOf } from './files';
import { groundOf } from './ground';
import type { Judged } from './report';
import { walkerOf } from './walk';

const fs = process.getBuiltinModule('node:fs');
const REAL = fs.realpathSync(`${import.meta.dir}/../..`);
// room for every call the tests make
const ROOM = 100;
const CAPS = { dollars: ROOM, walks: ROOM };
const ANY = record(unknown());
/**
each finding in the ledger under `units`: its unit, its verdict or whether it is held, the judge's weight, and whether it is told landed
*/
const toldIn = (units: string): string =>
  fs
    .readdirSync(units)
    .flatMap((name) => {
      const kept = parse(JSON.parse(fs.readFileSync(`${units}/${name}`, 'utf8')), ANY);
      return parse(kept['findings'], list(ANY)).map((finding) => {
        const ruled = finding['verdict'] ?? (finding['held'] === true ? 'held' : 'open');
        return [kept['unit'], ruled, finding['weighed'], 'landed' in finding].join(' ');
      });
    })
    .toSorted(byCodeUnit)
    .join(' · ');
// a ladder of one rung and one walk, so a round of the real driver is few processes
const LADDER = `## The ladder

| rung | asks | home |
| --- | --- | --- |
| file | f | — |
| directory | d | — |

| walk | asks |
| --- | --- |
| stack | s |
`;
/**
the real driver under `home`, on the short ladder
*/
const shortDriver = async (home: string): Promise<string> => {
  const driver = `${home}/driver`;
  fs.cpSync(REAL, driver, { filter: (file) => file !== `${REAL}/bench`, recursive: true });
  await Bun.write(`${driver}/SKILL.md`, LADDER);
  return driver;
};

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

test('the real driver settles, every plant found and fixed, though stopped between the last landing and telling it; its judge is told nothing of the plants, the driver or the ledger', async () => {
  const stops: string[] = [];
  const { home, run, runs, target } = await rigOf({
    files: { 'src/word.ts': '// WORD\n' },
    heard: (text, stop) => {
      // the last landing, the first time it is told
      if (!text.startsWith('r1 landed wording') || stops.length > 0) {
        return;
      }
      stops.push(text);
      stop();
    },
  });
  const driver = await shortDriver(home);
  const argv = ['one', '--driver', driver, '--auditor', SMALL, '--target', target];
  expect(await refusalOf(run(...argv))).toBe('Error: stopped');
  const said = await run('one');
  expect(said).toContain(
    'settled after round 2 · plants fixed 2 alpha beta · present 0 · changed 0 · 0 accepted faults never landed · audit 0 faults left',
  );
  expect(said).toContain('first round with no proposals: 2');
  expect(said).toMatch(/^1 \| 3 \| 0 \| 0 \| 2 \| 0 \| 1 \| 0 \| 0 \| 0 \| 3 \| 6 \| 0 \| /mu);
  // the driver's own word beside the bench's, so a disagreement shows
  expect(said).toMatch(
    /^1 \| .* \| no \| round 1 not settled: a fault landed since it began, so one more round$/mu,
  );
  expect(said).toMatch(/^2 \| .* \| yes \| settled at round 2$/mu);
  expect(said).toContain('r1 landed fault src/alpha.ts\n');
  const judged = await Bun.file(`${home}/judged`).text();
  expect(judged).not.toMatch(/plant|held|driver|converge|@[\da-f]{8}/iu);
  // the walker's evidence, for the judge and the lander both
  const evidence = /"end":1,.*"paths":\["src\/alpha\.ts:1"\],.*"why":"[^"]* any input"/u;
  expect(judged).toMatch(evidence);
  expect(await Bun.file(`${home}/landed`).text()).toMatch(evidence);
  // it would say which the walker called faults
  expect(judged).not.toContain('witness"');
  const patch = await Bun.file(`${runs}/one/final.patch`).text();
  expect(patch).toContain('-// BAD\n+// good');
  // done, its summary is all another call says, but to one that names another driver
  expect(await run('one')).toBe(await Bun.file(`${runs}/one/summary.txt`).text());
  expect(await refusalOf(run('one', '--driver', SMALL))).toContain('name another run');
  expect(await run()).toMatch(/^runs 1\none · settled after round 2 · /u);
});

test('the real driver is told what its judge weighed and what landed, a fault no lander could land the round it lands, by the number it has then', async () => {
  const told: string[] = [];
  const rig = await rigOf({
    files: { 'src/beta.ts': '// LATER SHIFT\n' },
    heard: (text) => {
      const [clone = ''] = clonesOf(rig);
      told.push(...(/^r\d done/u.test(text) ? [toldIn(`${clone}/tree/.git/line-walk/units`)] : []));
    },
  });
  const driver = await shortDriver(rig.home);
  await Bun.write(`${rig.home}/later-fails`, '3');
  // two rounds' walks: the two files, their directory once, and the walk
  const argv = ['--driver', driver, '--auditor', SMALL, '--target', rig.target, '--walks', '7'];
  const said = await rig.run('one', ...argv);
  expect(said).toContain('r2 landed fault src/beta.ts\n');
  expect(told).toEqual([
    'src/alpha.ts accept fault true · src/beta.ts accept fault false',
    'src/beta.ts accept fault true · src/beta.ts held  false',
  ]);
});

test('a fault judged something less since, then walked over by the real driver, is told as let go, never an error', async () => {
  const { environment, home, repository, scratch, target } = await rigOf({
    files: { 'src/beta.ts': '// BAD\n' },
  });
  const [directory, said]: [string, string[]] = [`${home}/one`, []];
  await startOf(directory, { auditor: SMALL, driver: await shortDriver(home), target });
  for (const name of ['calls', 'logs', 'steps']) {
    fs.mkdirSync(`${directory}/${name}`);
  }
  const hear = (text: string): void => {
    said.push(text);
  };
  await using watchdog = watchdogFor();
  const io = {
    caps: CAPS,
    env: environment,
    mac: QUIET,
    root: scratch,
    signal: watchdog.lost,
    stderr: hear,
    stdout: hear,
    watchdog,
  };
  const ground = groundOf(directory, io);
  await ground.clone(repository, ground.git(repository, 'rev-parse', 'HEAD'), ground.tree);
  const { stands, tell, walk } = await walkerOf(ground, ['src'], io);
  const asked = { at: ground.tree, name: 'driver', since: 0 };
  const { proposals } = await walk('r1', asked);
  const judged = (weight: 'fault' | 'structure'): Judged[] =>
    proposals.map((proposal) => ({
      proposal,
      ruling: {
        duplicates: '',
        id: proposal.id,
        reverses: false,
        stands: true,
        verdict: 'accept',
        weight,
        why: 'it is so',
      },
    }));
  await tell('r1', judged('fault'), new Map());
  await tell('r2', judged('structure'), new Map());
  // walked again, its walker finding nothing
  await Bun.write(`${ground.tree}/src/beta.ts`, '// good\n');
  await walk('r3', asked);
  expect(said).toEqual([]);
  await tell('r3', judged('structure'), new Map());
  expect(said).toEqual(['r3: the driver let go of src/beta.ts BAD, so it is not told of it']);
  expect(await stands('r3')).toBe('settled at round 2');
});

test('a driver that refuses a landing has that told, and the run goes on', async () => {
  const { home, run, target } = await rigOf();
  await Bun.write(`${home}/landing-fails`, '');
  const said = await run('one', ...BOTH, '--target', target);
  expect(said).toMatch(/a verdict on src\/alpha\.ts 1@\w+ exited 1: no such finding/u);
  expect(said).toContain('settled after round 2 · plants fixed 2 alpha beta');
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
