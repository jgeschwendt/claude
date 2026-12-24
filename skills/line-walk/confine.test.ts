// what a pi walker may read: confine.ts's handler, called as pi calls it, over a repository beside a secret it links to.
// That pi honours what it answers is no part of the gate, which needs no pi
import { expect, mock, test } from 'bun:test';
import { COMBINING_ACUTE, E_ACUTE } from './characters';
import confine from './confine';
import { rejectionOf, scratchDirectory } from './rig';
import { byCodeUnit } from './units';

type Input = Record<string, unknown>;

const fs = process.getBuiltinModule('node:fs/promises');
// a name's é composed, as a model writes it, and decomposed; the spaces macOS and a page put for a plain one; ’
const [COMPOSED, DECOMPOSED] = [`${E_ACUTE}.ts`, `e${COMBINING_ACUTE}.ts`];
const CURLY = '\u{2019}';
const NARROW = '\u{202F}';
const NO_BREAK = '\u{A0}';

type Given = Parameters<Parameters<typeof confine>[0]['on']>;

/**
the extension's handlers, each after its event, as pi is given them
*/
const handlers = (): Given[] => {
  const on = mock<(...given: Given) => void>();
  confine({ on });
  expect(on.mock.calls.map(([event]) => event)).toEqual(['tool_call', 'tool_result']);
  return on.mock.calls;
};
/**
the path pi calls `toolName` with once the extension let the call through, or `blocked`
*/
const pathOf = async (cwd: string, toolName: string, input: Input): Promise<unknown> => {
  const called = handlers().find((given) => given[0] === 'tool_call');
  const answer = await called?.[1]({ input, toolName }, { cwd });
  expect(answer).toBeDefined();
  if (answer?.block === true) {
    expect(answer.reason).toMatch(/^(?:not in the repository: |only find, grep, ls and read )/u);
    return 'blocked';
  }
  return input['path'];
};
/**
a repository, a no-break space in its own name, beside outside/secret.txt, which it reaches by a link, a linked directory and each name pi would try
*/
const confinement = async (): Promise<{ outside: string; repository: string }> => {
  const base = scratchDirectory();
  const [outside, repository] = [`${base}/outside`, `${base}/the${NO_BREAK}repo`];
  const files = [
    `${outside}/secret.txt`,
    `${repository}-twin/secret.txt`,
    `${repository}/src/a.ts`,
    `${repository}/~/a.ts`,
    `${repository}/@types/a.ts`,
    `${repository}/in${COMPOSED}`,
    `${repository}/no${NO_BREAK}break.ts`,
    `${repository}/.git/line-walk/units/u.json`,
    `${repository}/.github/ci.yaml`,
    `${repository}/.gitignore`,
    `${repository}/n${DECOMPOSED}/.git/config`,
    `${repository}/src/a.git/b.ts`,
    `${repository}/up/.GIT/config`,
  ];
  await Promise.all(files.map(async (path) => Bun.write(path, 'x\n')));
  const links = {
    [`Shot 9.41${NARROW}AM.png`]: `${outside}/secret.txt`,
    'hooks': `${repository}/.git/line-walk`,
    'inner': `${repository}/src`,
    [`l${CURLY}x.ts`]: `${outside}/secret.txt`,
    'link.txt': `${outside}/secret.txt`,
    'linkdir': outside,
    'no break.ts': `${outside}/secret.txt`,
    [`out${DECOMPOSED}`]: `${outside}/secret.txt`,
  };
  await Promise.all(
    Object.entries(links).map(async ([name, to]) => fs.symlink(to, `${repository}/${name}`)),
  );
  return { outside, repository };
};

test('a pi walker reads what is really in the repository, by its real path, and nothing else', async () => {
  const { outside, repository } = await confinement();
  const secret = `${outside}/secret.txt`;
  // each call, and the path under the repository it reads, or that it is blocked
  const cases: [string, Input, string][] = [
    ['read', { path: 'src/a.ts' }, '/src/a.ts'],
    ['grep', { path: '.', pattern: '../x' }, ''],
    ['find', { path: '.', pattern: '*.ts' }, ''],
    ['ls', { path: 'src' }, '/src'],
    ['read', { path: secret }, 'blocked'],
    ['read', { path: '../outside/secret.txt' }, 'blocked'],
    ['read', { path: 'link.txt' }, 'blocked'],
    ['read', { path: 'linkdir/secret.txt' }, 'blocked'],
    ['read', { path: `file://${secret}` }, 'blocked'],
    ['read', { path: `@${secret}` }, 'blocked'],
    ['grep', { path: outside, pattern: 'x' }, 'blocked'],
    ['grep', { path: 'linkdir', pattern: 'x' }, 'blocked'],
    // the whole repository: ripgrep follows no link under it
    ['grep', { path: '.', pattern: 'x' }, ''],
    ['grep', { glob: '../outside/*', path: '.', pattern: 'x' }, 'blocked'],
    ['find', { path: outside, pattern: 'secret*' }, 'blocked'],
    ['find', { path: '.', pattern: '../outside/secret*' }, 'blocked'],
    ['ls', { path: outside }, 'blocked'],
    ['ls', { path: 'linkdir' }, 'blocked'],
    // the rest of a path's reach: the root by default and by name, its parent, a twin sharing its prefix, a link within
    ['ls', {}, ''],
    ['ls', { path: repository }, ''],
    ['ls', { path: '..' }, 'blocked'],
    ['ls', { path: `${repository}-twin` }, 'blocked'],
    ['read', { path: 'inner/a.ts' }, '/src/a.ts'],
    ['read', { path: 'missing.ts' }, 'blocked'],
    ['read', { path: 'src/a.ts\0' }, 'blocked'],
    // a glob's `..` in braces and last, and two dots in a name
    ['grep', { glob: '!{src,..}/*', pattern: 'x' }, 'blocked'],
    ['find', { pattern: 'src/..' }, 'blocked'],
    ['find', { pattern: 'a..b.ts' }, ''],
    // what a path could be taken for, read as it is written: a home, an @, a file URL
    ['read', { path: '~' }, '/~'],
    ['read', { path: '~/a.ts' }, '/~/a.ts'],
    ['read', { path: '~/.ssh/config' }, 'blocked'],
    ['read', { path: '@types/a.ts' }, '/@types/a.ts'],
    ['read', { path: '@~/a.ts' }, 'blocked'],
    ['read', { path: `file://${repository}/src/a.ts` }, 'blocked'],
    // its fallbacks, each a link out: a screenshot's narrow space, a decomposed é, a curly quote; and an é inside
    ['read', { path: 'Shot 9.41 AM.png' }, 'blocked'],
    ['read', { path: `Shot 9.41${NARROW}AM.png` }, 'blocked'],
    ['read', { path: `out${COMPOSED}` }, 'blocked'],
    ['read', { path: "l'x.ts" }, 'blocked'],
    ['read', { path: `in${COMPOSED}` }, `/in${COMPOSED}`],
    // a file really in the repository whose name pi, that file gone, would try as the link's beside it
    ['read', { path: `no${NO_BREAK}break.ts` }, 'blocked'],
    // the Git directory, under it, by a link, in another case, one the disk holds in another, and a nested repository's, its folder's é either way
    ['ls', { path: '.git' }, 'blocked'],
    ['read', { path: 'up/.GIT/config' }, 'blocked'],
    ['grep', { path: '.git/line-walk', pattern: 'x' }, 'blocked'],
    ['find', { path: 'hooks/units', pattern: '*' }, 'blocked'],
    ['read', { path: '.GIT/line-walk/units/u.json' }, 'blocked'],
    ['read', { path: `n${DECOMPOSED}/.git/config` }, 'blocked'],
    ['read', { path: `n${COMPOSED}/.git/config` }, 'blocked'],
    // names that only begin or end as it does
    ['read', { path: '.gitignore' }, '/.gitignore'],
    ['ls', { path: '.github' }, '/.github'],
    ['read', { path: 'src/a.git/b.ts' }, '/src/a.git/b.ts'],
    // no other tool, a name every object has among them, and no argument but text
    ['bash', { command: 'cat src/a.ts' }, 'blocked'],
    ['write', { content: '', path: 'src/a.ts' }, 'blocked'],
    ['constructor', { path: 'src/a.ts' }, 'blocked'],
    ['read', { path: ['src/a.ts'] }, 'blocked'],
    ['find', { pattern: ['*'] }, 'blocked'],
  ];
  const wanted = cases.map(([tool, input, path]) => [
    `${tool} ${JSON.stringify(input)}`,
    // from the root, never by its name, which pi would vary as it does the rest
    path === 'blocked' ? path : `.${path}`,
  ]);
  const read = await Promise.all(
    cases.map(async ([tool, input]) => [
      `${tool} ${JSON.stringify(input)}`,
      await pathOf(repository, tool, input),
    ]),
  );
  expect(read).toEqual(wanted);
});

test("a repository under a folder named .git is read as any; ls's listing names no Git directory, in any case, and keeps the rest; another tool's result is left as it is", async () => {
  const repository = `${scratchDirectory()}/.git/repo`;
  await Bun.write(`${repository}/a.ts`, 'x\n');
  expect(await pathOf(repository, 'read', { path: 'a.ts' })).toBe('./a.ts');
  const content = ['.git/\n.github/\n.gitignore\na.git/\nsub/', '.GIT/', 'a.ts\n.git'].map(
    (text) => ({ text, type: 'text' as const }),
  );
  const unnamed = handlers().find((given) => given[0] === 'tool_result')?.[1];
  const listed = ['.github/\n.gitignore\na.git/\nsub/', '', 'a.ts\n'];
  expect(unnamed?.({ content, toolName: 'ls' })).toEqual({
    content: listed.map((text) => ({ text, type: 'text' })),
  });
  expect(unnamed?.({ content, toolName: 'read' })).toBeUndefined();
});

test('a repository that does not resolve throws, which blocks the call', async () => {
  const reading = pathOf(`${scratchDirectory()}/gone`, 'ls', {});
  expect(await rejectionOf(reading)).toContain('ENOENT');
});

test('whatever a path is made of, one let through is a real path in the repository with no space pi would try as another', async () => {
  const { repository } = await confinement();
  const parts = ['..', '.', '', '~', '@', 'file:', 'src', 'a.ts', 'inner', 'linkdir', 'secret.txt'];
  const pairs = parts.flatMap((first) => parts.map((second) => [first, second]));
  const paths = ['/', '//', '', NO_BREAK, ' '].flatMap((glue) =>
    pairs.flatMap((pair) => parts.map((third) => [...pair, third].join(glue))),
  );
  const read = await Promise.all(paths.map(async (path) => pathOf(repository, 'read', { path })));
  const through = [...new Set(read.map(String))].filter((path) => path !== 'blocked');
  expect(through.toSorted(byCodeUnit)).toEqual(
    ['', '/src', '/src/a.ts', '/~', '/~/a.ts'].map((path) => `.${path}`),
  );
});
