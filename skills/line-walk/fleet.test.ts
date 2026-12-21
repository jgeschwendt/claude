// End-to-end checks on walkers sharing one ledger, the driver in-process through `run` on the rig's fake walkers.
import { expect, test } from 'bun:test';
import { calls, invoke, rig } from './rig';

test('a unit the pass read as stale but a rival walked meanwhile is skipped under its claim, never walked twice', async () => {
  const { env, repository, root } = await rig({ 'rival.ts': 'r\n', 'zz.ts': 'z\n' });
  const walked = await invoke(env, [repository, 'rival.ts', 'zz.ts', '--jobs', '1']);
  expect([walked.code, walked.stderr]).toEqual([0, '']);
  expect(walked.stdout).toContain('file rival.ts 0 findings\n');
  expect(walked.stdout).not.toContain('file zz.ts');
  const logged = await calls(root);
  const prompts = logged.map(({ argv }) => argv.at(-1) ?? '');
  expect(prompts.filter((prompt) => prompt.includes('Unit: zz.ts (file)'))).toEqual([]);
});
