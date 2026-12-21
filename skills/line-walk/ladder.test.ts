// End-to-end checks on SKILL.md's ladder reaching the walks, the driver in-process through `run` on the rig's fake
// walkers: the skill's own ladder, each scope walked twenty times, here apart from walk.test.ts's short-ladder tests
// so no one test holds enough walks for a loaded machine to stretch it past bun's 5 s.
import { expect, test } from 'bun:test';
import { ladderOf } from './ladder';
import { SKILL, calls, invoke, rig } from './rig';
import { byCodeUnit } from './units';

const SKILL_TEXT = await Bun.file(`${SKILL}/SKILL.md`).text();
const { walks: WALKS = [] } = ladderOf(SKILL_TEXT) ?? {};
const FILE_RUNGS = 'expression, line, block, function, type, file';
const JOBS = '4';
// a test asserting the order of the calls walks one unit at a time, so they append in order
const SEQUENTIAL = '1';

test.each(['opus', 'pi'])(
  "%s on the skill's own ladder over one file: its rungs and every walk briefed",
  async (walker) => {
    const { env, root } = await rig({ 'README.md': '# r\n' });
    const wide = `${root}/wide`;
    await Bun.write(`${wide}/src/finding.ts`, 'a\nb\nc\n');
    await Bun.$`git init -q ${wide} && git -C ${wide} add -A`;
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
      WALKS.map(
        (walk) => `walk ${walk}:src/finding.ts ${Number(walk === 'stack')} findings`,
      ).toSorted(byCodeUnit),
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
    // a walk answers under its own name, never a containment rung (bifrost: control answered "block")
    const ui = prompts.find((each) => each.includes('Walk only these, in order: ui.'));
    expect(ui).toContain('"rung": "<exactly one of: ui>"');
  },
);

test("a rung or walk added to SKILL.md's ladder reaches the brief and the walk units", async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const skill = `${root}/skill`;
  const grown = SKILL_TEXT.replace('| expression |', '| token | t | — |\n| expression |').replace(
    '| ui        |',
    '| zzz | z |\n| ui        |',
  );
  await Promise.all([
    Bun.write(`${skill}/SKILL.md`, grown),
    Bun.write(`${skill}/brief.md`, Bun.file(`${SKILL}/brief.md`)),
    Bun.write(`${skill}/lessons.md`, Bun.file(`${SKILL}/lessons.md`)),
  ]);
  const walked = await invoke(env, [repository, 'a.ts', '--jobs', SEQUENTIAL], { skill });
  expect(walked.stdout).toContain('walk zzz:a.ts 0 findings\n');
  const [first] = await calls(root);
  expect(first?.argv.at(-1)).toContain(`Walk only these, in order: token, ${FILE_RUNGS}.`);
});
