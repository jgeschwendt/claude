// End-to-end checks that a record goes only when its unit left the tree: each way a listing can miss a unit that did not, the driver in-process through `run` on the rig's fake walkers.
import { expect, test } from 'bun:test';
import { keptOf } from './kept';
import { ledgerOf, load, save, sha256 } from './ledger';
import { GIT, SKILL, commit, invoke, rejectionOf, removed, rig, stream } from './rig';

type World = Awaited<ReturnType<typeof rig>>;
// the files each test hides from the listing
const GONE = ['lib/finding.ts', 'lib/deep/blob.ts'];
// the units a walk of lib finds recorded open and stale beside lib/a.ts: those, the directory only one of them is in, then the scope's own directory and walk
const OPEN = [...GONE, 'lib/deep', 'lib', 'stack:lib'];
const GIT_TIMEOUT = 60;
// an open proposal, no fault, so its record goes with its unit
const FOUND = { proposal: 'p', weight: 'structure', what: 'w', why: 'y' } as const;
// a walk of lib over it, no unit of a tree older than its rounds walked in one, so lib/a.ts is walked, and none of the open: `left` of them is there to walk
const openOf = (left: number, walked = 1, changed = '0 files changed since'): string =>
  `${walked === 1 ? 'file lib/a.ts 0 findings\n' : ''}${walked} walked, ${left} awaiting verdicts (--rewalk-open), 0 errors\nround 1 not settled: ${left} to walk · lib · ${changed}\n`;

/**
a rig tracking lib/a.ts, walked, and each of OPEN's files, every OPEN unit recorded with one open proposal
*/
const recorded = async (): Promise<World> => {
  const world = await rig({
    'lib/a.ts': 'a\n',
    'lib/deep/blob.ts': 'b\n',
    'lib/finding.ts': 'f\n',
    'other.ts': 'o\n',
  });
  const state = await ledgerOf(`${world.repository}/.git`);
  await save(state, { digest: sha256('a\n'), findings: [], unit: 'lib/a.ts' });
  await Promise.all(
    OPEN.map(async (unit) => {
      const rung = unit === 'stack:lib' ? 'stack' : 'file';
      const findings = [{ ...FOUND, rung }];
      return save(state, { digest: 'd', findings, unit });
    }),
  );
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
      stdout: openOf(1),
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
  // the two files and the walk
  const OPEN_UNITS = 3;
  expect(await walk()).toEqual({ code: 0, stderr: '', stdout: openOf(OPEN_UNITS) });
  await fs.rm(`${index}.lock`);
  await Bun.$`${GIT} -C ${repository} sparse-checkout set --no-cone /lib/a.ts`.quiet();
  // the two files gone from the worktree are nothing to walk; lib/deep holds no other
  expect(await walk()).toEqual({
    code: 0,
    stderr: '',
    stdout: openOf(1, 0, `2 files changed since: ${GONE.toReversed().join(', ')}`),
  });
  await Bun.$`${GIT} -C ${repository} sparse-checkout disable`.quiet();
  const other = await invoke(env, [repository, 'other.ts']);
  expect([other.code, other.stdout.includes('forgot')]).toEqual([0, false]);
  const foreign = { GIT_INDEX_FILE: `${repository}/none`, GIT_LITERAL_PATHSPECS: '1' };
  expect(await walk(foreign)).toEqual({ code: 0, stderr: '', stdout: openOf(OPEN_UNITS, 0) });
  expect(await heldIn(repository)).toEqual(OPEN);
});

test('a scope named with a colon has its directory walked, and a quiet pass over it asks Git about no branch: none of its records reads as missing', async () => {
  const { env, repository, root } = await rig({ 'li:b/a:b.ts': 'a\n' });
  const walk = [repository, 'li:b', '--jobs', '1'];
  const first = await invoke(env, walk);
  expect(first.stdout).toStartWith(
    'file ./li:b/a:b.ts 0 findings\ndirectory ./li:b 0 findings\nwalk stack:li:b ',
  );
  const git = `${root}/bin/git`;
  await Bun.write(git, `#!/bin/sh\necho "$3" >> "$HOME/asked"\nexec ${GIT[0]} "$@"\n`);
  await Bun.$`chmod 755 ${git}`;
  const quiet = await invoke(env, walk);
  expect(quiet.stdout).toStartWith('0 walked, 0 errors\n');
  const asked = await Bun.file(`${env['HOME']}/asked`).text();
  expect(asked).toContain('ls-files\n');
  expect(asked).not.toContain('for-each-ref\n');
});

test('a record goes once its removal is committed and no branch or stash holds its unit; Git failing as it is asked, none goes', async () => {
  const { env, repository, root } = await recorded();
  await removed(repository, ...GONE);
  // the Git the run finds first fails the question asked before a record goes, and no other
  const git = `${root}/bin/git`;
  const refusing = '[ "$3" != for-each-ref ] || { echo "asked to fail" >&2; exit 9; }';
  await Bun.write(git, `#!/bin/sh\n${refusing}\nexec /usr/bin/git "$@"\n`);
  await Bun.$`chmod 755 ${git}`;
  const failed = await rejectionOf(invoke(env, [repository, 'lib']));
  expect(failed).toBe('Error: git for-each-ref: asked to fail');
  expect(await heldIn(repository)).toEqual(OPEN);
  await process.getBuiltinModule('node:fs/promises').rm(git);

  // a focus's record goes with its unit's plain one, its proposals counted
  const state = `${repository}/.git/line-walk`;
  const [unit = ''] = GONE;
  const finding = { ...FOUND, rung: 'line' };
  await save(state, { digest: 'd', findings: [finding], focus: 'line', unit });
  const { stdout } = await invoke(env, [repository, 'lib', '--jobs', '1']);
  for (const forgot of [`${unit}: 2`, 'lib/deep/blob.ts: 1', 'lib/deep: 1']) {
    expect(stdout).toContain(`forgot ${forgot} open proposals, its unit left the tree\n`);
  }
  expect(await load(state, unit, 'line')).toBeUndefined();
  expect(await heldIn(repository)).toEqual(['lib', 'stack:lib']);
});

test("a scope's directory and walk go with the last of its files, and the top with the last file there is, though the last commit still holds it, empty", async () => {
  const { env, repository } = await recorded();
  const state = `${repository}/.git/line-walk`;
  await removed(repository, 'lib');
  const scope = await invoke(env, [repository, 'lib']);
  expect([scope.code, await heldIn(repository)]).toEqual([0, []]);
  await save(state, { digest: 'd', findings: [], unit: '.' });
  await Bun.$`${GIT} -C ${repository} rm -q other.ts`;
  // the removal staged alone, the top and a walk of two scopes are held by HEAD, as a --forever run asks
  const said = stream().write;
  const tops = new Set(['.', 'stack:lib other.ts']);
  const context = {
    io: { env, now: Date.now, skill: SKILL, stderr: said, stdout: said },
    ladder: { files: [], ranks: [], text: '', walks: ['stack'] },
    repository,
    scopes: ['lib', 'other.ts'],
    timeout: GIT_TIMEOUT,
  };
  expect(await keptOf(tops, context)).toEqual(tops);
  // a file named as a walk, tracked and not committed yet, is kept by its path
  await Bun.write(`${repository}/stack:new`, 'n\n');
  await Bun.$`${GIT} -C ${repository} add stack:new`;
  const named = new Set(['./stack:new']);
  expect(await keptOf(named, { ...context, scopes: ['.'] })).toEqual(named);
  await Bun.$`${GIT} -C ${repository} rm -qf stack:new`;
  await commit(repository, 'empty');
  expect(await keptOf(tops, context)).toEqual(new Set());
  const top = await invoke(env, [repository]);
  // a record without an open proposal goes unsaid
  expect(top.stdout).not.toContain('forgot ');
  expect([top.code, await load(state, '.')]).toEqual([0, undefined]);
});
