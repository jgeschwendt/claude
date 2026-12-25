// The cochange walk's evidence, end to end: the pairs its brief is told, over real commits, and what makes its record stale.
import { expect, test } from 'bun:test';
import { COMBINING_ACUTE } from './characters';
import { cochangedOf } from './cochange';
import { sha256 } from './ledger';
import { GIT, type Run, SKILL, calls, invoke, recordFile, recordOf, rig, shortSkill } from './rig';
import { unitsOf } from './units';

const HEADING =
  'Files changed together, by 2 or more of the newest 1,000 commits here, those of more than 30 files left out, the most often first:\n\n';
const NONE =
  'No two of its files were changed together by 2 of the newest 1,000 commits here, those of more than 30 files left out: history says nothing here, so propose nothing from it.';
// a commit past this many files is left out
const WIDE = 30;
const SHOWN = 40;
const LINE_CHARS = 1024;

/**
a rig whose ladder's one walk is cochange, its `walk` of the scopes given returning the run and the brief of that walk
*/
const cochanging = async (
  files: Parameters<typeof rig>[0],
): Promise<
  Awaited<ReturnType<typeof rig>> & {
    commit: (paths: readonly string[], body: string) => Promise<void>;
    walk: (...words: readonly string[]) => Promise<{ brief: string; ran: Run }>;
  }
> => {
  const world = await rig(files);
  const { env, repository, root } = world;
  const skill = await shortSkill(root);
  const short = await Bun.file(`${skill}/SKILL.md`).text();
  await Bun.write(`${skill}/SKILL.md`, short.replace('| stack |', '| cochange |'));
  return {
    ...world,
    commit: async (paths, body): Promise<void> => {
      await Promise.all(paths.map(async (path) => Bun.write(`${repository}/${path}`, body)));
      await Bun.$`${GIT} -C ${repository} add . && ${GIT} -C ${repository} commit -q -m ${body}`;
    },
    walk: async (...words): Promise<{ brief: string; ran: Run }> => {
      await Bun.write(`${root}/calls`, '');
      const ran = await invoke(env, [repository, ...words, '--jobs', '1'], { skill });
      const made = (await Bun.file(`${root}/calls`).text()) === '' ? [] : await calls(root);
      const prompts = made.map(({ argv }) => argv.at(-1) ?? '');
      return { brief: prompts.find((each) => each.includes('Unit: cochange:')) ?? '', ran };
    },
  };
};

/**
what each unit of `repository` under `scopes` is told, no walker started, by the units that are told anything
*/
const toldOf = async (
  repository: string,
  scopes: Parameters<typeof cochangedOf>[1]['scopes'] = ['.'],
): Promise<Record<string, string>> => {
  const io = { env: Bun.env, now: Date.now, skill: SKILL, stderr: String, stdout: String };
  const ladder = { files: ['line'], ranks: [], text: '', walks: ['cochange', 'stack'] };
  const context = { io, ladder, repository, scopes, timeout: WIDE };
  const { units } = await unitsOf(context);
  const told = await Promise.all(
    units.map(async (unit): Promise<[string, string]> => {
      const cochanged = await cochangedOf(unit, context);
      return [unit.unit, 'error' in cochanged ? cochanged.error : cochanged.text];
    }),
  );
  return Object.fromEntries(told.filter(([, text]) => text !== ''));
};

const EXECUTABLE = 0o755;
// a gpg that signs anything, and says so of each signature it is shown
const SIGNER = `#!/bin/sh
case "$*" in *--verify*) echo signed >&2; exit ;; esac
cat >/dev/null
printf '\\n[GNUPG:] SIG_CREATED \\n' >&2
printf -- '-----BEGIN PGP SIGNATURE-----\\n\\nx\\n-----END PGP SIGNATURE-----\\n'
`;
test('the cochange walk alone is told the pairs of files the same commits changed, most often first, a wide commit, a pair once together and a marked, untracked or unreached file left out, whatever the owner configured', async () => {
  const wide = Array.from({ length: WIDE - 2 }, (_unused, at) => `wide/${at}.ts`);
  const { commit, repository, root } = await cochanging({
    '.gitattributes': 'gen.ts linguist-generated\n',
    'a.ts': 'a\n',
    'b "q".ts': 'b\n',
    'gen.ts': 'g\n',
    'src/c.ts': 'c\n',
  });
  // each commit signed, and its signature shown, which would count as a file of the commit after it
  const signer = `${root}/bin/gpg`;
  await Bun.write(signer, SIGNER);
  await process.getBuiltinModule('node:fs/promises').chmod(signer, EXECUTABLE);
  const config = `${repository}/.git/config`;
  const signed = `${await Bun.file(config).text()}[commit]\ngpgSign = true\n[gpg]\nprogram = ${signer}\n`;
  await Bun.write(config, signed);
  await commit(['a.ts', 'b "q".ts', 'gen.ts', 'gone.ts'], 'one\n');
  await commit(['a.ts', 'b "q".ts', 'gen.ts', 'gone.ts'], 'two\n');
  // 30 files, counted, then 31, left out
  await commit([...wide, 'a.ts', 'src/c.ts'], 'three\n');
  await commit([...wide, 'a.ts', 'b "q".ts', 'src/c.ts'], 'four\n');
  await Bun.$`${GIT} -C ${repository} rm -q -r gone.ts wide && ${GIT} -C ${repository} commit -q -m gone`;
  const hostile =
    '[color]\nui = always\n[diff]\nexternal = /nowhere\norderFile = /nowhere\nrelative = true\n[log]\nfollow = true\nshowRoot = false\nshowSignature = true\n';
  await Bun.write(config, `${signed}${hostile}`);
  // the rig's first commit holds every file it began with, so a pair of those is there once more
  const pair = '- 2 commits: a.ts + src/c.ts';
  expect(await toldOf(repository)).toEqual({
    'cochange:.': `\n\n${HEADING}${String.raw`- 3 commits: a.ts + "b \"q\".ts"`}\n${pair}`,
  });
  // a scope's pairs alone, a commit still as wide as it is outside it
  expect(Object.values(await toldOf(repository, ['a.ts', 'src']))).toEqual([
    `\n\n${HEADING}${pair}`,
  ]);
});

test('a pair past the fortieth is counted, the most often first, a line past 1,024 characters cut', async () => {
  // ten files, the last never twice with the first four, are 41 pairs, their names long enough that a line of two is cut
  const FILES = 10;
  const FIRST = 4;
  const NAME = 200;
  const names = Array.from({ length: FILES }, (_unused, at) => `${at}`.repeat(NAME));
  const paths = names.map((name) => `${name}/${name}/${name}.ts`);
  const { commit, repository } = await cochanging({ [paths[0] ?? '']: 'x\n' });
  await commit(paths, 'one\n');
  await commit(paths.slice(0, -1), 'two\n');
  await commit(paths.slice(FIRST), 'three\n');
  // a pair that is not the first by name, once more
  await commit(paths.slice(FIRST, FIRST + 2), 'four\n');
  const { 'cochange:.': told = '' } = await toldOf(repository);
  const listed = (told.split(HEADING)[1] ?? '').split('\n');
  expect(listed).toHaveLength(SHOWN + 1);
  expect(listed.at(-1)).toBe('- … 1 more pairs, each no more often');
  expect(listed[0]).toMatch(/^- 4 commits: 4+\/4+\/4+\.ts \+ 5+.*…$/u);
  expect(listed[1]).toMatch(/^- 3 commits: 4+\/4+\/4+\.ts \+ 6+.*…$/u);
  expect(listed[0]).toHaveLength(LINE_CHARS);
});

test('forty pairs are all told, with no count of more', async () => {
  const [four, rest] = [
    ['0.ts', '1.ts', '2.ts', '3.ts'],
    ['4.ts', '5.ts', '6.ts', '7.ts', '8.ts'],
  ];
  const { commit, repository } = await cochanging({ 'a.ts': 'x\n' });
  // the 36 pairs of the first nine twice, and the tenth's with the first four
  await commit([...four, ...rest, '9.ts'], 'one\n');
  await commit([...four, ...rest], 'two\n');
  await commit([...four, '9.ts'], 'three\n');
  const { 'cochange:.': told = '' } = await toldOf(repository);
  const listed = (told.split(HEADING)[1] ?? '').split('\n');
  expect(listed).toHaveLength(SHOWN);
  expect(listed.at(-1)).toBe('- 2 commits: 7.ts + 8.ts');
});

test('a scope Git tracks decomposed is told its history, asked for by its own bytes', async () => {
  const { repository } = await cochanging({ 'a.ts': 'a\n' });
  const scope = `cafe${COMBINING_ACUTE}`;
  const git = [...GIT, '-C', repository, '-c', 'core.precomposeunicode=false'];
  const both = async (body: string): Promise<void> => {
    const paths = ['b.ts', 'c.ts'].map((name) => `${repository}/${scope}/${name}`);
    await Promise.all(paths.map(async (path) => Bun.write(path, body)));
    await Bun.$`${git} add . && ${git} commit -q -m ${body}`;
  };
  await both('one');
  await both('two');
  const pair = `${scope}/b.ts + ${scope}/c.ts`;
  expect(Object.values(await toldOf(repository, [scope]))).toEqual([
    `\n\n${HEADING}- 2 commits: ${pair}`,
  ]);
});

/**
`path` changed to `body`, as fast-import reads it
*/
const changed = (path: string, body: string): string =>
  `M 100644 inline ${path}\ndata ${body.length}\n${body}\n`;
const COMMITS = 1000;
test.each([
  [COMMITS + 2, 'is not told', NONE],
  [COMMITS, 'is told, a merge past them no commit of theirs', `${HEADING}- 2 commits: a.ts + b.ts`],
])(
  'the newest 1,000 commits are counted, none before: a pair only the two oldest of %i changed together %s',
  async (total, _what, told) => {
    const { repository } = await cochanging({ 'a.ts': 'a\n', 'b.ts': 'b\n' });
    const commits = Array.from({ length: total }, (_unused, at) => {
      const parents = { 0: 'from refs/heads/main^0\n', [total - 1]: `merge :${total - 2}\n` };
      const both = at === 0 ? changed('b.ts', 'both') : '';
      return `commit refs/heads/main\nmark :${at + 1}\ncommitter lw <lw@example.invalid> 1700000000 +0000\ndata 0\n${parents[at] ?? ''}${both}${changed('a.ts', String(at))}\n`;
    });
    const history = new Response(commits.join(''));
    await Bun.$`${GIT} -C ${repository} fast-import --quiet < ${history}`;
    const counted = await Bun.$`${GIT} -C ${repository} rev-list --count --no-merges HEAD`.text();
    expect(Number(counted)).toBe(total);
    expect(await toldOf(repository)).toEqual({ 'cochange:.': `\n\n${told}` });
  },
);

test('a file renamed away is one its commit changed, by its old name too', async () => {
  const { commit, repository } = await cochanging({ 'a.ts': 'a\n', 'b.ts': 'b\n' });
  await Bun.$`${GIT} -C ${repository} mv b.ts c.ts`;
  await commit(['a.ts'], 'renamed\n');
  await commit(['b.ts'], 'back\n');
  expect(await toldOf(repository)).toEqual({
    'cochange:.': `\n\n${HEADING}- 2 commits: a.ts + b.ts`,
  });
});

test('a deepening of the cochange walk is told its pairs as its first walk was', async () => {
  const { commit, repository, walk } = await cochanging({ 'a.ts': 'a\n', 'b.ts': 'b\n' });
  await commit(['a.ts', 'b.ts'], 'both\n');
  const scopes = ['a.ts', 'b.ts'];
  const first = await walk(...scopes);
  // made the oldest, so the one walk below deepens it
  const unit = 'cochange:a.ts b.ts';
  const record = { ...(await recordOf(repository, unit)), written: 0 };
  await Bun.write(recordFile(repository, unit), JSON.stringify(record));
  const deeper = await walk(...scopes, '--walker', 'pi', '--forever', '--walks', '1');
  expect(deeper.ran.stdout).toContain('walk cochange:a.ts b.ts [cochange] 0 findings\n');
  const told = `\n\n${HEADING}- 2 commits: a.ts + b.ts\n`;
  expect([first.brief.includes(told), deeper.brief.includes(told)]).toEqual([true, true]);
});

test('a directory that is no repository has no history to tell, and that is an error, never an empty one', async () => {
  const { root } = await rig({ 'a.ts': 'a\n' });
  const io = { env: Bun.env, now: Date.now, skill: SKILL, stderr: String, stdout: String };
  const reach = ['a.ts'];
  const told = await cochangedOf(
    { digest: '', kind: 'walk', marked: [], reach, rungs: [], unit: 'cochange:.' },
    { io, repository: root, scopes: ['.'], timeout: WIDE },
  );
  expect('error' in told && told.error).toStartWith('git log: ');
});

test("a history with no pair says so; its record of content alone begins one round more, one told history a round by content, never by a commit; Git's failure is the walk's error", async () => {
  const NAMES = ['a.ts', 'b.ts'];
  const { commit, repository, walk } = await cochanging({ 'a.ts': 'a\n', 'b.ts': 'b\n' });
  const first = await walk();
  expect(first.brief).toContain(`\n\n${NONE}\n\n`);
  const [unit, record] = ['cochange:.', await recordOf(repository, 'cochange:.')];
  const top = await recordOf(repository, '.');
  expect(record?.digest).toBe(sha256(`history\0${top?.digest}`));
  // as a run before it was told history left it
  await Bun.write(recordFile(repository, unit), JSON.stringify({ ...record, digest: top?.digest }));
  const again = await walk();
  const stood = 'settled at round 2 · . · 0 files changed since\n';
  expect(again.ran.stdout).toEndWith(
    `walk cochange:. 0 findings\n${NAMES.length + 1} walked, 0 errors\n${stood}`,
  );
  await Bun.$`${GIT} -C ${repository} commit -q --allow-empty -m empty`;
  const rested = await walk();
  expect(rested.ran.stdout).toBe(`0 walked, 0 errors\n${stood}`);
  await commit(NAMES, 'both\n');
  const head = await Bun.$`${GIT} -C ${repository} rev-parse HEAD`.text();
  const object = `${repository}/.git/objects/${head.slice(0, 2)}/${head.trim().slice(2)}`;
  await Bun.$`mv ${object} ${object}.away`;
  const { brief, ran } = await walk();
  expect(brief).toBe('');
  expect(ran.code).toBe(1);
  expect(ran.stderr).toStartWith('line-walk: cochange:.: git log: ');
  // no commit yet is no failure
  await Bun.$`${GIT} -C ${repository} update-ref -d HEAD`.nothrow().quiet();
  await Bun.write(`${repository}/.git/HEAD`, 'ref: refs/heads/unborn\n');
  const unborn = await walk();
  expect(unborn.ran).toMatchObject({ code: 0, stderr: '' });
  expect(unborn.brief).toContain(NONE);
});
