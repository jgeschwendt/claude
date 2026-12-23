// End-to-end checks on what a run's scopes hold: a scope or a repository with nothing to walk costs no walk and never
// passes for one at its fixed point; the driver in-process through `run` on the rig's fake walkers.
import { expect, test } from 'bun:test';
import { COMBINING_ACUTE, E_ACUTE, HOSTILE } from './characters';
import { ledgerOf, save } from './ledger';
import { GIT, invoke, recordFile, rig, watchdogs } from './rig';
import { shown } from './shown';

const JOBS = '4';
/**
a record of old/b.ts, holding one open proposal
*/
const LEFT = {
  digest: 'd',
  findings: [{ proposal: 'p', rung: 'file', what: 'w', why: 'y' }],
  unit: 'old/b.ts',
};
/**
whether a walker, or oMLX, was ever started under `root`
*/
const isStarted = async (root: string): Promise<boolean> => {
  const logs = [`${root}/calls`, `${root}/state/line-walk/base/calls`];
  const made = await Promise.all(logs.map(async (log) => Bun.file(log).exists()));
  return made.includes(true);
};

test('a scope Git tracks nothing under is refused, named, before a walker or an oMLX starts, whatever the other scopes hold: a slip, an untracked or ignored file, a glob, an empty repository', async () => {
  const { env, repository, root } = await rig({
    '.gitignore': 'ignored.ts\n',
    'src/a.ts': 'a\n',
  });
  await Bun.write(`${repository}/ignored.ts`, 'i\n');
  await Bun.write(`${repository}/untracked.ts`, 'u\n');
  const empty = `${root}/empty`;
  await Bun.$`git init -q ${empty}`;
  const forever = ['--walker', 'pi', '--forever'];
  const cases: [string, string, ...string[]][] = [
    [repository, 'scr', 'scr'],
    [repository, 'scr', 'src', 'scr', '--walker', 'pi'],
    [repository, 'scr', 'scr', ...forever],
    [repository, 'src/a.ts/b', 'src/a.ts/b'],
    [repository, 'ignored.ts', 'ignored.ts'],
    [repository, 'untracked.ts', 'src', 'untracked.ts'],
    [repository, 'src/*.ts', 'src/*.ts'],
    [empty, '.'],
    [empty, '.', ...forever],
  ];
  const runs = await Promise.all(
    cases.map(async ([where, , ...argv]) => invoke(env, [where, ...argv])),
  );
  expect(runs).toEqual(
    cases.map(([where, named]) => ({
      code: 1,
      stderr: `line-walk: ${named}: Git tracks no file there in ${where}\n`,
      stdout: '',
    })),
  );
  expect(await isStarted(root)).toBe(false);
  expect(watchdogs()).toEqual([]);
});

test('a run whose every tracked file is generated, vendored, binary or gone from the worktree is refused; beside a file to walk, such a scope is not', async () => {
  const { env, repository, root } = await rig({
    '..d/a.ts': 'a\n',
    '.gitattributes': 'gen/** linguist-generated\n',
    'gen/g.ts': 'g\n',
    'gone.ts': 'x\n',
    'logo.png': new Uint8Array([0]),
  });
  await Bun.$`rm ${repository}/gone.ts`;
  const refused = await invoke(env, [repository, 'gen', 'gone.ts', 'logo.png']);
  expect(refused).toEqual({
    code: 1,
    stderr:
      'line-walk: nothing to walk under gen gone.ts logo.png: each file Git tracks there is generated, vendored, binary or gone from the worktree\n',
    stdout: '',
  });
  expect(await isStarted(root)).toBe(false);
  // a directory whose name starts as the way out of the repository does is in it
  const beside = await invoke(env, [repository, '..d', 'logo.png', '--jobs', JOBS]);
  expect([beside.code, beside.stderr]).toEqual([0, '']);
  expect(beside.stdout).toContain('file ..d/a.ts 0 findings\n');
});

test('a scope is the path it names, its brackets no pattern: a file they would match is not walked', async () => {
  const { env, repository } = await rig({ '[ab].ts': 'x\n', 'a.ts': 'a\n' });
  const walked = await invoke(env, [repository, '[ab].ts', '--jobs', JOBS]);
  expect([walked.code, walked.stderr]).toEqual([0, '']);
  expect(walked.stdout).toContain('file [ab].ts 0 findings\n');
  expect(walked.stdout).not.toContain('file a.ts');
});

test('a scope typed decomposed is the composed path Git tracks where Git composes, and elsewhere refused; one in another case is refused by the case Git tracks where the volume ignores it, and elsewhere as untracked', async () => {
  const [composed, decomposed] = [`caf${E_ACUTE}`, `cafe${COMBINING_ACUTE}`];
  const { env, repository } = await rig({ [`${composed}/a.ts`]: 'a\n' });
  const configured = async (key: string, value: string): Promise<void> => {
    await Bun.$`${GIT} -C ${repository} config ${key} ${value}`;
  };
  const refusalOf = async (scope: string): Promise<string> => {
    const { code, stderr, stdout } = await invoke(env, [repository, scope]);
    expect([code, stdout]).toEqual([1, '']);
    return stderr;
  };
  await configured('core.precomposeunicode', 'true');
  await configured('core.ignorecase', 'true');
  const walked = await invoke(env, [repository, decomposed, '--jobs', JOBS]);
  expect([walked.code, walked.stderr]).toEqual([0, '']);
  expect(walked.stdout).toContain(`file ${composed}/a.ts 0 findings\n`);
  const upper = `CAF${E_ACUTE.toUpperCase()}`;
  const untracked = `line-walk: ${upper}/A.ts: Git tracks no file there in ${repository}\n`;
  const spelled = (named: string, tracked: string): string =>
    `line-walk: ${named}: Git tracks it as ${tracked}, so name it so, in ${repository}\n`;
  expect(await refusalOf(upper)).toBe(spelled(upper, composed));
  expect(await refusalOf(`${upper}/A.ts`)).toBe(spelled(`${upper}/A.ts`, `${composed}/a.ts`));
  await configured('core.ignorecase', 'false');
  expect(await refusalOf(`${upper}/A.ts`)).toBe(untracked);
  await configured('core.precomposeunicode', 'false');
  expect(await refusalOf(decomposed)).toBe(
    `line-walk: ${decomposed}: Git tracks no file there in ${repository}\n`,
  );
});

test("a removed scope's hostile name is told escaped, in one line, as the records under it are forgotten", async () => {
  const { env, repository } = await rig({ 'src/a.ts': 'a\n' });
  await save(await ledgerOf(`${repository}/.git`), { ...LEFT, unit: `${HOSTILE}/b.ts` });
  expect(await invoke(env, [repository, HOSTILE])).toEqual({
    code: 0,
    stderr: '',
    stdout: [
      `${shown(HOSTILE)}: Git tracks no file there any more; its records are forgotten, but the judged`,
      `forgot ${shown(`${HOSTILE}/b.ts`)}: 1 open proposals, its unit left the tree`,
      'nothing to walk: no file is left under the scopes',
      '',
    ].join('\n'),
  });
});

test('a scope whose files were removed is let through once, to forget the records left there: said, no walk made, no oMLX booted, --forever or not; the next run is refused, as is a slip beside it', async () => {
  const { env, repository, root } = await rig({ 'src/a.ts': 'a\n' });
  const state = await ledgerOf(`${repository}/.git`);
  const forgetting = {
    code: 0,
    stderr: '',
    stdout: [
      'old: Git tracks no file there any more; its records are forgotten, but the judged',
      'forgot old/b.ts: 1 open proposals, its unit left the tree',
      'nothing to walk: no file is left under the scopes',
      '',
    ].join('\n'),
  };
  const refusalOf = (scope: string): typeof forgetting => ({
    code: 1,
    stderr: `line-walk: ${scope}: Git tracks no file there in ${repository}\n`,
    stdout: '',
  });
  await save(state, LEFT);
  expect(await invoke(env, [repository, 'old', 'odl'])).toEqual(refusalOf('odl'));
  expect(await invoke(env, [repository, 'old', '--jobs', '1'])).toEqual(forgetting);
  expect(await recordFile(repository, 'old/b.ts').exists()).toBe(false);
  expect(await invoke(env, [repository, 'old'])).toEqual(refusalOf('old'));
  await save(state, LEFT);
  expect(await invoke(env, [repository, 'old', '--walker', 'pi', '--forever'])).toEqual(forgetting);
  // a walk of the scope from before it was refused, its record under no path
  await save(state, { digest: 'd', findings: [], unit: 'stack:old' });
  const walk = await invoke(env, [repository, 'old']);
  expect([walk.code, await recordFile(repository, 'stack:old').exists()]).toEqual([0, false]);
  expect(await isStarted(root)).toBe(false);
  // beside a scope that holds files, those are walked
  await save(state, LEFT);
  const both = await invoke(env, [repository, 'old', 'src', '--jobs', JOBS]);
  expect([both.code, both.stderr]).toEqual([0, '']);
  expect(both.stdout).toStartWith(forgetting.stdout.split('\n').slice(0, 2).join('\n'));
  expect(both.stdout).toEndWith('fixed point after 2 passes: 3 walked, 0 errors\n');
});
