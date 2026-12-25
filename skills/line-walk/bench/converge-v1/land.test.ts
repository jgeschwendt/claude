// What becomes of a landing, end to end: landed, refused, unlandable, put off or carried over (its check: check.test.ts).
import { expect, test } from 'bun:test';
import { BOTH, PLANTS, rigOf } from './fake-rig';

const fs = process.getBuiltinModule('node:fs');

test('an accepted fault no lander can land, not by a pass hidden among ignored files either, never lets the run settle, and is listed; a file changed meanwhile in the real repository is told', async () => {
  const { home, repository, run, target } = await rigOf({
    files: { 'src/beta.ts': '// SNEAK\n' },
  });
  await Bun.write(`${repository}/.git/line-walk/units/a.json`, '{}');
  await Bun.write(`${home}/stray`, `${repository}/stray.ts`);
  const said = await run('one', ...BOTH, '--target', target);
  expect(said).toContain('r1 landed fault src/alpha.ts');
  expect(said).toContain('r1 unlandable fault src/beta.ts');
  expect(said).toContain(`changed meanwhile outside the clone: ${repository}/stray.ts`);
  expect(said).toContain('stalled after round 2 · plants fixed 1 alpha · present 1 beta');
  expect(said).toContain('1 accepted faults never landed');
  expect(said).toContain('never landed (unlandable, stands): src/beta.ts 1 BAD\n');
  expect(said).toMatch(/^2 \| 0 \| 1 \| /mu);
  // no lander met the target's dependencies, whose links can lead out of the clone
  expect(fs.existsSync(`${home}/linked`)).toBe(false);
  const verdicts = await Bun.file(`${home}/verdicts`).text();
  expect(verdicts).toMatch(/^src\/alpha\.ts 1@[\da-f]{8} accept accepted, landed: it is so$/mu);
  expect(verdicts).toMatch(/^src\/beta\.ts 1@[\da-f]{8} reject accepted, unlandable: it is so$/mu);
  expect(verdicts.trim().split('\n')).toHaveLength(PLANTS.length);
});

test('a fault whose lander edits nothing is told so, and never lets the run settle', async () => {
  const { run, target } = await rigOf({ files: { 'src/beta.ts': '// GONE\n' } });
  const said = await run('one', ...BOTH, '--target', target);
  expect(said).toContain('r1 nothing fault src/beta.ts\n');
  expect(said).toContain('stalled after round 2 · plants fixed 1 alpha · present 1 beta');
  expect(said).toContain('never landed (nothing, stands): src/beta.ts 1 BAD\n');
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

test("past the round's bound faults land first, one left over the next round, and the summary says it was reached; a judge that skips an id is asked again", async () => {
  const { home, run, target } = await rigOf({
    files: { 'src/one.ts': '// WORD\n', 'src/three.ts': '// WORD\n', 'src/two.ts': '// WORD\n' },
    landings: 1,
  });
  await Bun.write(`${home}/judge-misses`, '1');
  const said = await run('one', ...BOTH, '--target', target);
  expect(said).toContain('it did not rule once on each id; asked again');
  expect(said.match(/r1 deferred fault/gu)).toHaveLength(1);
  expect(said.match(/r2 landed fault/gu)).toHaveLength(1);
  expect(said).toContain('settled after round 3 · plants fixed 2 alpha beta');
  expect(said).toContain(
    '\nr1 reached the bound of 1 landings: 4 accepted not tried, 1 of them faults, which wait for the next round\n',
  );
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
