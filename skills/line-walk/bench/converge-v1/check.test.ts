// The check a landing is held to, end to end: red for no fault of the landing, waiting for a quiet Mac, and the whole gate at the end.
import { expect, test } from 'bun:test';
import { BOTH, LANDINGS, PLANTS, refusalOf, rigOf, started } from './fake-rig';
import type { Mac } from './quiet';

const POLLS = 3;
const MINUTE_MS = 60_000;

/**
how many landers were asked, mends among them
*/
const landersOf = async (home: string): Promise<number> => {
  const limits = await Bun.file(`${home}/limits`).text();
  return limits.split('acceptEdits').length - 1;
};

test.each([
  ['r', 'r1 landed fault'],
  ['rr', 'the tree before the change is red too: src: noise 1; checked again'],
  ['rgr', 'red for another reason each time: src: noise 3, then src: noise 1; checked again'],
])(
  'a check red for no fault of the landing (%s: it, the tree before it, it again) pays for no mend',
  async (noise, told) => {
    const { home, run, target } = await rigOf();
    await Bun.write(`${home}/lander-noise`, noise);
    const said = await run('one', ...BOTH, '--target', target);
    expect(said).toContain(told);
    expect(said).toContain('settled after round 2 · plants fixed 2 alpha beta');
    expect(await landersOf(home)).toBe(PLANTS.length);
  },
);

test('a check that stays red whatever the tree pauses the run, no landing given up; run again it goes on from the edits it has', async () => {
  const { home, run, target } = await rigOf();
  await Bun.write(`${home}/lander-noise`, 'rrrrrr');
  const paused = await refusalOf(run('one', ...BOTH, '--target', target));
  expect(paused).toMatch(
    /^Error: paused: a red check is not the change's doing, 3 times: the tree before the change is red too: src: noise 1; run it again to go on$/u,
  );
  expect(await landersOf(home)).toBe(1);
  const said = await run('one');
  expect(said).toContain('settled after round 2 · plants fixed 2 alpha beta · present 0');
  expect(said).toContain('0 accepted faults never landed');
  expect(await landersOf(home)).toBe(PLANTS.length);
});

test('a check waits for a quiet Mac, its wait told apart from the work; walks and judges wait for nothing', async () => {
  let clock = 0;
  let left = POLLS;
  const { run, target } = await rigOf({
    // busy again once the first change is in
    heard: (text) => {
      left = text.startsWith('r1 landed') && clock < MINUTE_MS * LANDINGS ? POLLS : left;
    },
    mac: {
      load: () => (left > 0 ? 2 : 0),
      now: () => clock,
      sleep: async (ms) => {
        left -= 1;
        clock += ms + MINUTE_MS;
        await Promise.resolve();
      },
    },
  });
  const said = await run('one', ...BOTH, '--target', target);
  expect(said).toMatch(/the check \(src, gate\) waits for quiet, load 2 on 1 cores/u);
  expect(said).toContain('the check (src) waited 3.8 min');
  expect(said).toContain(' · 0 min and 8 waiting for a quiet Mac · ');
  // the round's own wait, without the planting's
  expect(said).toMatch(/^1 \| .* \| 0 \| 4 \| \d+\.00 \| no \| says nothing$/mu);
});

test('a Mac never quiet pauses the run after an hour, and a red check or a proof that ends on a busy one proves nothing', async () => {
  let clock = 0;
  const sleep: Mac['sleep'] = async (ms) => {
    clock += ms;
    await Promise.resolve();
  };
  const never = await rigOf({ mac: { load: () => 2, now: () => clock, sleep } });
  expect(await started(never, 'one')).toBe(
    'Error: paused: the check (src, gate) found no quiet in an hour, load 2 on 1 cores; run it again to go on',
  );
  // quiet as each check or proof starts, busy as it ends
  let asked = 0;
  const load = (): number => {
    asked += 1;
    return asked % 2 === 0 ? 2 : 0;
  };
  const rising = await rigOf({ mac: { load } });
  expect(await started(rising, 'one')).toMatch(
    /^Error: paused: the proofs ended on a busy Mac, load \d on 1 cores, which proves nothing, 3 times; run it again/u,
  );
});

test('the whole gate is run on the last tree, and told when what landed turned it red', async () => {
  const gate = 'if grep -rq good src; then echo "✘ docs"; exit 1; fi\n';
  const { run, target } = await rigOf({ files: { 'full.sh': gate } });
  const said = await run('one', ...BOTH, '--target', target);
  expect(said).toContain('settled after round 2 · plants fixed 2 alpha beta');
  expect(said).toContain(' · audit 0 faults left · whole gate red (gate: docs) · ');
});
