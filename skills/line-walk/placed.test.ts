// End-to-end checks on what a run takes as its repository: a top level, however it is reached, and nothing inside one, whose ledger it would read by paths that are not its own; the driver in-process through `run`.
import { expect, test } from 'bun:test';
import { ledgerOf, load, save } from './ledger';
import { GIT, invoke, rig } from './rig';

/**
a record of `unit`, holding one open proposal
*/
const openOf = (unit: string): Parameters<typeof save>[1] => ({
  digest: 'd',
  findings: [{ proposal: 'p', rung: 'file', what: 'w', why: 'y' }],
  unit,
});

test('a directory inside a repository is refused in every mode before its ledger is opened, naming the top level and the command to run there; no record of the repository is lost', async () => {
  const { env, repository } = await rig({ 'lib/finding.ts': 'f\n', "lib/it's/a.ts": 'a\n' });
  const inside = `${repository}/lib`;
  const verdict = ['--verdict', 'lib/finding.ts', '1@abcd', 'reject', 'two words'];
  const cases: [string, string[], string][] = [
    [inside, [], `${repository} lib, with the same flags`],
    [inside, ['--walker', 'pi', '--forever'], `${repository} lib, with the same flags`],
    [
      inside,
      ['finding.ts', '../x.ts', '.'],
      `${repository} lib/finding.ts x.ts lib, with the same flags`,
    ],
    [`${inside}/it's`, ['a.ts'], String.raw`${repository} 'lib/it'\''s/a.ts', with the same flags`],
    [inside, ['--report'], `${repository} --report`],
    [inside, verdict, `${repository} --verdict lib/finding.ts 1@abcd reject 'two words'`],
  ];
  const refusals = async (): Promise<Awaited<ReturnType<typeof invoke>>[]> =>
    Promise.all(cases.map(async ([where, argv]) => invoke(env, [where, ...argv])));
  const expected = cases.map(([where, , command]) => ({
    code: 1,
    stderr: `line-walk: ${where} is inside the repository at ${repository}, not its top level; run walk.ts ${command}\n`,
    stdout: '',
  }));
  expect(await refusals()).toEqual(expected);
  const fs = process.getBuiltinModule('node:fs/promises');
  expect(await fs.exists(`${repository}/.git/line-walk`)).toBe(false);
  const state = await ledgerOf(`${repository}/.git`);
  await save(state, openOf('lib/finding.ts'));
  expect(await refusals()).toEqual(expected);
  expect(await load(state, 'lib/finding.ts')).toEqual(openOf('lib/finding.ts'));
});

test("a top level is taken by a symlink to it, as a linked worktree's or as a submodule's, each with its own Git directory's ledger, whatever repository the environment's GIT_ variables name", async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const [link, worktree] = [`${root}/link`, `${root}/worktree`];
  await process.getBuiltinModule('node:fs/promises').symlink(repository, link);
  await Bun.$`${GIT} -C ${repository} worktree add -q --detach ${worktree}`;
  await Bun.$`${GIT} -c protocol.file.allow=always -C ${repository} submodule --quiet add ${repository} mod`.quiet();
  const tops = [
    [link, `${repository}/.git`],
    [worktree, `${repository}/.git/worktrees/worktree`],
    [`${repository}/mod`, `${repository}/.git/modules/mod`],
  ] as const;
  await Promise.all(
    tops.map(async ([, gitDirectory], at) =>
      save(await ledgerOf(gitDirectory), openOf(`${at}.ts`)),
    ),
  );
  const elsewhere = { GIT_DIR: `${repository}/.git`, GIT_WORK_TREE: repository };
  const reports = await Promise.all(
    tops.map(async ([top]) => invoke({ ...env, ...elsewhere }, [top, '--report'])),
  );
  expect(reports.map(({ code, stderr, stdout }) => [code, stderr, stdout.split(' #', 1)])).toEqual(
    tops.map((_top, at) => [0, '', [`proposals 1 · 1 units\n${at}.ts`]]),
  );
});
