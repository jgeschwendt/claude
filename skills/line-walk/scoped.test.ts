// End-to-end checks on what a run's scopes hold: a scope or a repository with nothing to walk costs no walk and never
// passes for a settled one; the driver in-process through `run` on the rig's fake walkers.
import { expect, test } from 'bun:test';
import { COMBINING_ACUTE, E_ACUTE, HOSTILE } from './characters';
import { type UnitRecord, ledgerOf, load, save, sha256 } from './ledger';
import { pooled } from './pool';
import { GIT, invoke, recordFile, rig, watchdogs } from './rig';
import { shown } from './shown';
import { reachOf, walkNameOf } from './units';

const JOBS = '4';
// the hex digits of a SHA-1
const SHA1 = 40;
/**
a record of old/b.ts, holding one open proposal
*/
const LEFT: UnitRecord = {
  digest: 'd',
  findings: [{ proposal: 'p', rung: 'file', weight: 'structure', what: 'w', why: 'y' }],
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

test("a run's scopes reach what lies under them and its own walks alone: not a sibling whose name begins as a scope's, nor a walk the ladder has no more; a file named like a walk read as a file, by its name or by the rungs of its record", () => {
  const ladder = { files: [], ranks: [], text: '', walks: ['stack'] };
  const reached = reachOf({ ladder, scopes: ['lib', 'two\nlines'] });
  const isReached = (unit: string, focus?: string): boolean =>
    reached({ digest: 'd', findings: [], focus, unit });
  const under = ['lib', 'lib/a.ts', './lib/stack:a.ts', 'stack:lib two\nlines'];
  expect(under.map((unit) => isReached(unit))).toEqual([true, true, true, true]);
  expect(isReached('lib/stack:a.ts', 'file')).toBe(true);
  const beyond = ['library/a.ts', 'stack:lib', '.', 'hops:lib two\nlines', 'lib/hops:a.ts'];
  expect(beyond.filter((unit) => isReached(unit))).toEqual([]);
});

test("no two lists of scopes name one walk, whatever a scope is called, and one of no space or opening quote is named as it is, so a ledger's walks hold", () => {
  const chars = ['a', ' ', '"', String.raw`\\`];
  const pairs = chars.flatMap((first) => chars.map((second) => `${first}${second}`));
  const scopes = [...chars, ...pairs, ...pairs.flatMap((pair) => chars.map((char) => pair + char))];
  const lists = [
    ...scopes.map((scope) => [scope]),
    ...scopes.flatMap((a1) => scopes.map((b1) => [a1, b1])),
  ];
  const names = new Set(lists.map((list) => walkNameOf('stack', list)));
  expect(names.size).toBe(lists.length);
  expect(walkNameOf('stack', ['a"b', 'lib'])).toBe('stack:a"b lib');
});

test('directories are walked deepest first, by depth and never by the length of a name, and once each, their digests as ledgers hold them', async () => {
  const { env, repository } = await rig({
    'a/b/y.ts': 'y\n',
    'lengthy/x.ts': 'x\n',
    'z.ts': 'z\n',
  });
  const { stdout } = await invoke(env, [repository, '--jobs', '1']);
  const walked = stdout
    .matchAll(/^directory (?<name>\S+) /gmu)
    .map(({ groups }) => groups?.['name']);
  expect(walked.toArray()).toEqual(['a/b', 'a', 'lengthy', '.']);
  await Bun.write(`${repository}/lengthy/x.ts`, 'changed\n');
  // the three files and the stack walk, over its open proposal
  const again = await invoke(env, [repository, '--jobs', JOBS, '--rewalk-open']);
  expect(again.stdout).toContain('\n4 walked, 0 errors\n');
  // a directory's digest is stored, so its form holds: another would read as a change in every ledger
  const digestOf = async (unit: string): Promise<string> => {
    const stored = await load(`${repository}/.git/line-walk`, unit);
    return stored?.digest ?? '';
  };
  const [above, lengthy] = [await digestOf('a'), await digestOf('lengthy')];
  const entries = [`a\0${above}`, `lengthy\0${lengthy}`, `z.ts\0${sha256('z\n')}`];
  expect(await digestOf('.')).toBe(sha256(entries.join('\n')));
  expect(await digestOf('a/b')).toBe(sha256(`y.ts\0${sha256('y\n')}`));
  expect(lengthy).toBe(sha256(`x.ts\0${sha256('x\n')}`));
});

test("a conflicted path is walked once, not once a merge stage, and a file named as one of Linguist's marks as any other", async () => {
  const name = 'linguist-generated';
  const { env, repository } = await rig({ [name]: 'a\n' });
  const staged = await Bun.$`${GIT} -C ${repository} ls-files --stage`.text();
  const stages = ['1', '2', '3'].map((stage) => staged.split(' 0\t').join(` ${stage}\t`)).join('');
  const removed = `0 ${'0'.repeat(SHA1)}\t${name}\n`;
  await Bun.$`${GIT} -C ${repository} update-index --index-info < ${Buffer.from(removed + stages)}`;
  const { stdout } = await invoke(env, [repository, name, '--jobs', '1']);
  expect(stdout).toBe(
    `file ${name} 0 findings\nwalk stack:${name} 1 findings\n2 walked, 0 errors\nround 1 not settled: 1 to judge · ${name} · 0 files changed since\n`,
  );
  const stack = await load(`${repository}/.git/line-walk`, `stack:${name}`);
  expect(stack?.digest).toBe(sha256(`${name}\0${sha256('a\n')}`));
});

test('a symlink is no unit, whatever it points at, nor is a directory of them alone; its text, never its target, is in the digests above it', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  await Bun.write(`${root}/outside.ts`, 'o\n');
  const links = { 'dangling.ts': 'nowhere', 'loop.ts': 'loop.ts', 'out.ts': `${root}/outside.ts` };
  await Bun.$`mkdir ${repository}/links`;
  await Promise.all(
    Object.entries({ 'links/in.ts': '../a.ts', ...links }).map(
      async ([path, text]) => Bun.$`ln -s ${text} ${repository}/${path}`,
    ),
  );
  await Bun.$`${GIT} -C ${repository} add .`;
  const { stdout } = await invoke(env, [repository, '--jobs', '1']);
  const walked = stdout.split('\n').filter((line) => /^(?:file|directory) /u.test(line));
  expect(walked).toEqual(['file a.ts 0 findings', 'directory . 0 findings']);
  await Bun.write(`${root}/outside.ts`, 'changed\n');
  const rested = '0 walked, 0 errors\nround 1 not settled: 1 to judge · . · 0 files changed since';
  expect(await invoke(env, [repository])).toMatchObject({ stdout: `${rested}\n` });
  await Bun.$`ln -sfn b.ts ${repository}/links/in.ts`;
  const relinked = await invoke(env, [repository, '--jobs', '1']);
  expect(relinked.stdout).toBe(`${rested.replace('0 files', '1 files')}: links/in.ts\n`);
});

test('a run whose every tracked file is generated, vendored, binary, a symlink or gone from the worktree is refused; beside a file to walk, such a scope is not', async () => {
  const { env, repository, root } = await rig({
    '..d/a.ts': 'a\n',
    '.gitattributes': 'gen/** linguist-generated\n',
    'gen/"g".ts': 'g\n',
    'gone.ts': 'x\n',
    'logo.png': new Uint8Array([0]),
  });
  await Bun.$`rm ${repository}/gone.ts && ln -s gen ${repository}/link.ts && ${GIT} -C ${repository} add link.ts`;
  const refused = await invoke(env, [repository, 'gen/"g".ts', 'gone.ts', 'link.ts', 'logo.png']);
  expect(refused).toEqual({
    code: 1,
    stderr: `line-walk: nothing to walk under ${shown('gen/"g".ts')} gone.ts link.ts logo.png: each file Git tracks there is generated, vendored, binary, a symlink or gone from the worktree\n`,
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
  const { env, repository } = await rig({ 'Lib/B.ts': 'b\n', [`${composed}/a.ts`]: 'a\n' });
  const configured = async (key: string, value: string): Promise<void> => {
    await Bun.$`${GIT} -C ${repository} config ${key} ${value}`;
  };
  const refusalOf = async (scope: string): Promise<string> => {
    const { code, stderr, stdout } = await invoke(env, [repository, scope]);
    expect([code, stdout]).toEqual([1, '']);
    return stderr;
  };
  await configured('core.precomposeunicode', 'true');
  // true as Git reads it
  await configured('core.ignorecase', 'yes');
  const walked = await invoke(env, [repository, decomposed, 'Lib', '--jobs', JOBS]);
  expect([walked.code, walked.stderr]).toEqual([0, '']);
  expect(walked.stdout).toContain(`file ${composed}/a.ts 0 findings\n`);
  // a walk is named for the scopes, as Git tracks them
  expect(walked.stdout).toContain(`walk stack:${composed} Lib 1 findings\n`);
  const upper = `CAF${E_ACUTE.toUpperCase()}`;
  const untracked = `line-walk: ${upper}/A.ts: Git tracks no file there in ${repository}\n`;
  const spelled = (named: string, tracked: string): string =>
    `line-walk: ${named}: Git tracks it as ${tracked}, so name it so, in ${repository}\n`;
  expect(await refusalOf(upper)).toBe(spelled(upper, composed));
  expect(await refusalOf(`${upper}/A.ts`)).toBe(spelled(`${upper}/A.ts`, `${composed}/a.ts`));
  expect(await refusalOf('lib/b.ts')).toBe(spelled('lib/b.ts', 'Lib/B.ts'));
  await configured('core.ignorecase', 'false');
  expect(await refusalOf(`${upper}/A.ts`)).toBe(untracked);
  await configured('core.precomposeunicode', 'false');
  // unset, as a repository made on another system leaves it, is false
  await configured('--unset', 'core.ignorecase');
  expect(await refusalOf(decomposed)).toBe(
    `line-walk: ${decomposed}: Git tracks no file there in ${repository}\n`,
  );
});

test('a scope naming exactly what Git tracks is walked, however it is composed on disk, in the index and by Git; any other spelling is walked as what Git tracks or refused by a name that is', async () => {
  const spellings = [`caf${E_ACUTE}.ts`, `cafe${COMBINING_ACUTE}.ts`];
  const forms = spellings.flatMap((disk) => spellings.map((tracked) => ({ disk, tracked })));
  const walked = await Promise.all(
    forms.map(async ({ disk, tracked }) => {
      const { env, repository } = await rig({ 'z.ts': 'z\n' });
      await Bun.write(`${repository}/${disk}`, 'a\n');
      const git = ['-C', repository, '-c', 'core.precomposeunicode=false'];
      await Bun.$`${GIT} ${git} update-index --add ${tracked}`;
      expect(await Bun.$`${GIT} ${git} ls-files -z`.text()).toBe(`${tracked}\0z.ts\0`);
      const walk = async (scope: string): Promise<string> => {
        const { stderr, stdout } = await invoke(env, [repository, scope, '--jobs', '2']);
        return stderr === '' ? stdout : stderr;
      };
      const other = spellings.find((spelling) => spelling !== tracked) ?? '';
      const told = await pooled(['true', 'false'], 1, async (composes) => {
        await Bun.$`${GIT} -C ${repository} config core.precomposeunicode ${composes}`;
        return [await walk(tracked), await walk(other)];
      });
      const refused = `line-walk: ${other}: Git tracks it as ${tracked}, so name it so, in ${repository}\n`;
      return { refused, told: told.flat(), tracked };
    }),
  );
  for (const { refused, told, tracked } of walked) {
    const fresh = `0 walked, 0 errors\nround 1 not settled: 1 to judge · ${tracked} · 0 files changed since\n`;
    expect(told[0]).toContain(`file ${tracked} 0 findings\n`);
    // typed decomposed, it is composed where Git composes; typed composed, the decomposed one Git tracks is told
    const composed = tracked === spellings[0] ? fresh : refused;
    expect(told.slice(1)).toEqual([composed, fresh, refused]);
  }
});

test("a file or directory named as a walk is a unit of its own beside the walk, and a scope holding a space none of two scopes': each has its record, so none is walked twice a round", async () => {
  const { env, repository } = await rig({
    'b': 'b\n',
    'stack:.': 'a\n',
    'stack:x/finding.ts': 'f\n',
    'x y': 'x\n',
  });
  const walk = async (...scopes: readonly string[]): Promise<string> => {
    const { stderr, stdout } = await invoke(env, [repository, ...scopes, '--jobs', '1']);
    return `${stderr}${stdout}`;
  };
  const walked = await walk('.');
  expect(walked).toContain('file ./stack:. 0 findings\nfile ./stack:x/finding.ts 3 findings\n');
  expect(walked).toContain('directory ./stack:x 0 findings\n');
  const stood = 'round 1 not settled: 4 to judge · . · 0 files changed since\n';
  expect(walked).toEndWith(`walk stack:. 1 findings\n7 walked, 0 errors\n${stood}`);
  expect(await walk('.')).toBe(`0 walked, 0 errors\n${stood}`);
  // named as --report names it
  const { stdout } = await invoke(env, [repository, '--report']);
  const [, identity = ''] = /^\.\/stack:x\/finding\.ts #1(?<at>@\w+) /mu.exec(stdout) ?? [];
  const words = ['--verdict', './stack:x/finding.ts', `1${identity}`, 'reject', 'moot'];
  expect(await invoke(env, [repository, ...words])).toMatchObject({
    stdout: './stack:x/finding.ts #1 reject\n',
  });
  // the scope is the path itself
  expect(await walk('stack:.')).toStartWith(
    'file ./stack:. 0 findings\nwalk stack:stack:. 1 findings\n',
  );
  expect(await walk('x y')).toStartWith(
    `file x y 0 findings\n${String.raw`walk "stack:\"x y\"" 1 findings`}\n`,
  );
  // gone, its record is forgotten as any is
  await Bun.$`${GIT} -C ${repository} rm -q ${'stack:.'}`;
  const commit = ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'gone'];
  await Bun.$`${GIT} -C ${repository} ${commit}`;
  // what is left of it lets no slip beside it through
  expect(await walk('stack:.', 'slip')).toBe(
    `line-walk: slip: Git tracks no file there in ${repository}\n`,
  );
  await walk('.');
  expect(await recordFile(repository, './stack:.').exists()).toBe(false);
  expect(await recordFile(repository, './stack:x/finding.ts').exists()).toBe(true);
});

test("a removed scope's hostile name is told escaped, in one line, as the records under it are forgotten", async () => {
  const { env, repository } = await rig({ 'src/a.ts': 'a\n' });
  await save(await ledgerOf(`${repository}/.git`), { ...LEFT, unit: `${HOSTILE}/b.ts` });
  expect(await invoke(env, [repository, HOSTILE])).toEqual({
    code: 0,
    stderr: '',
    stdout: [
      `${shown(HOSTILE)}: Git tracks no file there any more; its records are forgotten, but those judged or that may hold a fault`,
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
      'old: Git tracks no file there any more; its records are forgotten, but those judged or that may hold a fault',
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
  // a walk of two scopes from before they were refused, its record under no path
  await save(state, { digest: 'd', findings: [], unit: 'stack:old odl' });
  const walk = await invoke(env, [repository, 'old', 'odl']);
  expect([walk.code, await recordFile(repository, 'stack:old odl').exists()]).toEqual([0, false]);
  expect(await isStarted(root)).toBe(false);
  // beside a scope that holds files, those are walked
  await save(state, LEFT);
  const both = await invoke(env, [repository, 'old', 'src', '--jobs', JOBS]);
  expect([both.code, both.stderr]).toEqual([0, '']);
  expect(both.stdout).toStartWith(forgetting.stdout.split('\n').slice(0, 2).join('\n'));
  expect(both.stdout).toContain(
    '\n3 walked, 0 errors\nround 1 not settled: 1 to judge · old src · ',
  );
});
