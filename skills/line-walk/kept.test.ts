// End-to-end checks that a record goes only when its unit left the tree: each way a listing can miss a unit that did not, the driver in-process through `run` on the rig's fake walkers.
import { expect, test } from 'bun:test';
import { ledgerOf, load, save, sha256 } from './ledger';
import { GIT, commit, invoke, rejectionOf, removed, rig } from './rig';

type World = Awaited<ReturnType<typeof rig>>;
// the files each test hides from the listing
const GONE = ['lib/finding.ts', 'lib/deep/b.ts'];
// the units a walk of lib finds recorded open and stale beside lib/a.ts: those, the directory only one of them is in, then the scope's own directory and walk
const OPEN = [...GONE, 'lib/deep', 'lib', 'stack:lib'];
const LEFT_OPEN =
  'fixed point after 1 pass: 0 walked, 2 awaiting verdicts (--rewalk-open), 0 errors\n';

/**
a rig tracking lib/a.ts, walked, and each of OPEN's files, every OPEN unit recorded with one open proposal: a walk of lib finds nothing to walk
*/
const recorded = async (): Promise<World> => {
  const world = await rig({
    'lib/a.ts': 'a\n',
    'lib/deep/b.ts': 'b\n',
    'lib/finding.ts': 'f\n',
    'other.ts': 'o\n',
  });
  const state = await ledgerOf(`${world.repository}/.git`);
  await save(state, { digest: sha256('a\n'), findings: [], unit: 'lib/a.ts' });
  const findings = [{ proposal: 'p', rung: 'file', what: 'w', why: 'y' }];
  await Promise.all(OPEN.map(async (unit) => save(state, { digest: 'd', findings, unit })));
  return world;
};
/**
which of OPEN the ledger of `repository` still holds
*/
const heldIn = async (repository: string): Promise<string[]> => {
  const held = await Promise.all(
    OPEN.map(async (unit) => load(`${repository}/.git/line-walk`, unit)),
  );
  return held.flatMap((record) => (record === undefined ? [] : [record.unit]));
};
// what each does to the tree, the units it hides from the listing still in it
const HIDDEN: Record<string, (world: World) => Promise<unknown>> = {
  'a branch without it checked out': async ({ repository }) => {
    await Bun.$`${GIT} -C ${repository} checkout -q -b before`;
    await removed(repository, ...GONE);
  },
  'a merge under way that takes its removal': async ({ repository }) => {
    await Bun.$`${GIT} -C ${repository} checkout -q -b before`;
    await removed(repository, ...GONE);
    await Bun.$`${GIT} -C ${repository} checkout -q main && ${GIT} -C ${repository} merge -q --no-ff --no-commit before`.quiet();
    await Bun.$`${GIT} -C ${repository} branch -q -D before`;
  },
  'a rebase under way, HEAD detached before it': async ({ repository }) => {
    await Bun.$`${GIT} -C ${repository} checkout -q --detach`;
    await removed(repository, ...GONE);
  },
  'a removal staged, not committed, on a HEAD no branch holds': async ({ repository }) => {
    await Bun.$`${GIT} -C ${repository} checkout -q --detach && ${GIT} -C ${repository} branch -q -D main`;
    await Bun.$`${GIT} -C ${repository} rm -q --cached ${GONE}`;
  },
  'it stashed, on no branch': async ({ repository }) => {
    await removed(repository, ...GONE);
    await Promise.all(GONE.map(async (name) => Bun.write(`${repository}/${name}`, 'back\n')));
    await Bun.$`${GIT} -C ${repository} add -A && ${GIT} -C ${repository} stash push -q`;
  },
};

test.each(Object.entries(HIDDEN))(
  'no record goes for a unit the index does not list yet the tree holds: %s',
  async (_name, hide) => {
    const world = await recorded();
    await hide(world);
    const listed = await Bun.$`${GIT} -C ${world.repository} ls-files lib`.text();
    expect(listed).toBe('lib/a.ts\n');
    expect(await invoke(world.env, [world.repository, 'lib'])).toEqual({
      code: 0,
      stderr: '',
      stdout: LEFT_OPEN,
    });
    expect(await heldIn(world.repository)).toEqual(OPEN);
  },
);

test("no record goes while Git answers for less than the tree: its index deleted, emptied, corrupt or locked, a sparse checkout, another scope, a hook's GIT_ variables", async () => {
  const { env, repository } = await recorded();
  const fs = process.getBuiltinModule('node:fs/promises');
  const index = `${repository}/.git/index`;
  const whole = await Bun.file(index).bytes();
  const untracked = `line-walk: lib: Git tracks no file there in ${repository}\n`;
  const walk = async (more = {}): ReturnType<typeof invoke> =>
    invoke({ ...env, ...more }, [repository, 'lib']);

  await fs.rm(index);
  expect(await walk()).toEqual({ code: 1, stderr: untracked, stdout: '' });
  await Bun.$`${GIT} -C ${repository} read-tree --empty`;
  expect(await walk()).toEqual({ code: 1, stderr: untracked, stdout: '' });
  await Bun.write(index, 'corrupt');
  expect(await rejectionOf(walk())).toStartWith('Error: git ls-files: ');
  await Bun.write(index, whole);
  expect(await heldIn(repository)).toEqual(OPEN);

  await Bun.write(`${index}.lock`, '');
  const open = { code: 0, stderr: '', stdout: LEFT_OPEN.replace('2 await', '5 await') };
  expect(await walk()).toEqual(open);
  await fs.rm(`${index}.lock`);
  await Bun.$`${GIT} -C ${repository} sparse-checkout set --no-cone /lib/a.ts`.quiet();
  // the two files gone from the worktree are nothing to walk; lib/deep holds no other
  expect(await walk()).toEqual({ code: 0, stderr: '', stdout: LEFT_OPEN });
  await Bun.$`${GIT} -C ${repository} sparse-checkout disable`.quiet();
  const other = await invoke(env, [repository, 'other.ts']);
  expect([other.code, other.stdout.includes('forgot')]).toEqual([0, false]);
  const foreign = { GIT_INDEX_FILE: `${repository}/none`, GIT_LITERAL_PATHSPECS: '1' };
  expect(await walk(foreign)).toEqual(open);
  expect(await heldIn(repository)).toEqual(OPEN);
});

test('a record goes once its removal is committed and no branch or stash holds its unit, its directory and walk with the last of them; Git failing as it is asked, none goes', async () => {
  const { env, repository, root } = await recorded();
  await removed(repository, ...GONE);
  // the Git the run finds first fails the question asked before a record goes, and no other
  const git = `${root}/bin/git`;
  await Bun.write(git, '#!/bin/sh\n[ "$3" != for-each-ref ] || exit 9\nexec /usr/bin/git "$@"\n');
  await Bun.$`chmod 755 ${git}`;
  const failed = await rejectionOf(invoke(env, [repository, 'lib']));
  expect(failed).toStartWith('Error: git for-each-ref: ');
  expect(await heldIn(repository)).toEqual(OPEN);
  await process.getBuiltinModule('node:fs/promises').rm(git);

  const { stdout } = await invoke(env, [repository, 'lib', '--jobs', '1']);
  const left = '1 open proposals, its unit left the tree';
  for (const unit of [...GONE, 'lib/deep']) {
    expect(stdout).toContain(`forgot ${unit}: ${left}\n`);
  }
  expect(await heldIn(repository)).toEqual(['lib', 'stack:lib']);
  // every file of the scope gone, then every file there is, whose top the last commit still holds, empty
  await removed(repository, 'lib');
  const scope = await invoke(env, [repository, 'lib']);
  expect([scope.code, await heldIn(repository)]).toEqual([0, []]);
  const state = `${repository}/.git/line-walk`;
  await save(state, { digest: 'd', findings: [], unit: '.' });
  await Bun.$`${GIT} -C ${repository} rm -q other.ts`;
  await commit(repository, 'empty');
  const top = await invoke(env, [repository]);
  expect([top.code, await load(state, '.')]).toEqual([0, undefined]);
});
