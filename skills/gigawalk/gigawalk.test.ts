// The cut against every tracked file of this repository, then whole walks of a scratch repository: a scratch HOME, with
// fake.ts on PATH as `claude`, which answers by $HOME/rules.json. The walk runs in-process through `run`, its argv and
// io, so coverage reaches it; only one that is to be killed or stopped runs from gigawalk.ts, its entry.
import { afterAll, expect, spyOn, test } from 'bun:test';
import { list, object, parse, string } from 'verax';
import type { Io } from './clone';
import { cut, keyOf, link, meets, patched, patchesOf, twinsOf } from './cut';
import { run } from './run';
import { readAll, viewOf } from './view';

const fs = process.getBuiltinModule('node:fs');
const ENTRY = `${import.meta.dir}/gigawalk.ts`;
const FAKE = `${import.meta.dir}/fake.ts`;
const REPOSITORY = `${import.meta.dir}/../..`;
const AS = ['-c', 'user.name=t', '-c', 'user.email=t@localhost'];
// dollars, more than the run it is spent in may
const DEAR = 10;
// and what an answer of the stand-in costs
const CENT = 0.01;
// and what 72,000 characters cost to read
const READ_WHOLE = 0.19;
// lines of a block too large to share a part
const LARGE = 13;
// of an inner block, two of which make a long one
const INNER = 35;
// of a user, more than its neighbour's prompt shows
const CALLS = 15;
// of a file past the limit
const HUGE = 12_000;
// milliseconds a check may take, where it is to take more
const LIMIT = 2000;
// digits of a commit in a name
const SHA = 12;
// a text that is no UTF-8
const LATIN = Buffer.from('café\n', 'latin1');
const callShape = object('call', { argv: list(string()), prompt: string() });

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) {
    fs.rmSync(root, { force: true, recursive: true });
  }
});

const SOURCE = `// what one is
export const one = 1;

export const two = (value: number): number => value + one;
`;
const USER = `import { two } from '../a';

export const three = two(1);
`;
const LONG = `export const long = (): number => {\n${[1, 2]
  .map((each) => `  const inner${each} = [\n${'    0,\n'.repeat(INNER)}  ];\n`)
  .join('')}  return inner1.length;\n};\n`;

/**
a scratch HOME with the stand-in on its bin/ and a repository `repo` whose `src` is to be walked
*/
const rig = async (files: Record<string, string> = {}): Promise<string> => {
  const made = await Bun.$`mktemp -d`.text();
  const home = await Bun.$`realpath ${made.trim()}`.text();
  const root = home.trim();
  roots.push(root);
  await Bun.write(`${root}/bin/claude`, `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" "$@"\n`);
  await Bun.$`chmod 755 ${root}/bin/claude`;
  const all = { 'README.md': 'outside\n', 'src/a.ts': SOURCE, 'src/sub/b.ts': USER, ...files };
  await Promise.all(
    Object.entries(all).map(async ([file, text]) => Bun.write(`${root}/repo/${file}`, text)),
  );
  await Bun.write(`${root}/rules.json`, '[]');
  await Bun.$`git init -qb main && git add -A && git ${AS} commit -qm 'form: first'`.cwd(
    `${root}/repo`,
  );
  return root;
};
/**
what the stand-in does from now on, each rule for one prompt unless it says otherwise
*/
const ruled = async (root: string, rules: readonly Record<string, unknown>[]): Promise<void> => {
  await Bun.$`rm -rf ${root}/calls ${rules.map((_rule, index) => `${root}/used-${index}`)}`;
  await Bun.write(`${root}/rules.json`, JSON.stringify(rules));
};
const calls = async (root: string): Promise<{ argv: string[]; prompt: string }[]> => {
  const file = Bun.file(`${root}/calls`);
  const text = (await file.exists()) ? await file.text() : '';
  return text
    .split('\n')
    .filter(Boolean)
    .map((line) => parse(JSON.parse(line), callShape));
};
const promptsOf = async (root: string): Promise<string[]> => {
  const all = await calls(root);
  return all.map(({ prompt }) => prompt);
};
const environmentOf = (root: string): Record<string, string> => ({
  HOME: root,
  PATH: `${root}/bin:/usr/bin:/bin`,
  // where a killed walk leaves what its children had said
  TMPDIR: root,
});
const wordsOf = (root: string, folder: string, flags: readonly string[]): string[] => [
  `${root}/repo`,
  folder,
  '--check',
  '! grep -rq BROKEN src',
  '--max',
  '30',
  ...flags,
];
type Walked = { base: string; code: number; out: string; told: string };
type More = Partial<Pick<Io, 'env' | 'limit'>> & { folder?: string };
/**
the walk of a folder with `flags`, its check that nothing in it says BROKEN
*/
const walk = async (root: string, flags: readonly string[], more: More = {}): Promise<Walked> => {
  const { env: extra, folder = 'src', limit } = more;
  let told = '';
  let out = '';
  const { signal } = new AbortController();
  const code = await run(wordsOf(root, folder, flags), {
    env: { ...environmentOf(root), ...extra },
    limit,
    signal,
    stderr: (text) => {
      told += text;
    },
    stdout: (text) => {
      out += text;
    },
  });
  const { base = '' } = /(?<base>\/[^ ]*)\/\{result/u.exec(out)?.groups ?? {};
  return { base, code, out, told };
};
const refusal = async (root: string, flags: readonly string[], more?: More): Promise<string> => {
  const { code, out, told } = await walk(root, flags, more);
  expect([code, out]).toEqual([1, '']);
  return told;
};
/**
the walk as its own process, from its entry
*/
const started = (root: string, flags: readonly string[]): Bun.Subprocess =>
  Bun.spawn([process.execPath, ENTRY, ...wordsOf(root, 'src', flags)], {
    env: environmentOf(root),
    stderr: 'ignore',
    stdout: 'ignore',
  });
const killed = async (root: string, flags: readonly string[]): Promise<void> => {
  const child = started(root, flags);
  await child.exited;
  expect(child.signalCode).toBe('SIGKILL');
};
/**
waits until no process runs `command`; one left behind has the test time out
*/
const gone = async (command: string): Promise<void> => {
  const { exitCode } = await Bun.$`pgrep -f ${command}`.nothrow().quiet();
  await (exitCode === 0 ? gone(command) : undefined);
};
const committed = async (root: string): Promise<void> => {
  await Bun.$`git add -A && git ${AS} commit -q --allow-empty -m 'form: next'`.cwd(`${root}/repo`);
};
const brought = (
  what: string,
  edits: readonly [string, string][] = [],
): Record<string, unknown> => ({
  edits: edits.map(([old, next]) => ({ new: next, old })),
  gain: 'repeat gone',
  what,
  why: 'plainer',
});
const PART = '^### src/a.ts#one';
const ON_PART = { unit: 'src/a.ts#one, two', when: PART };
const LAND = brought('land one', [['export const one = 1;', 'export const one = 2;']]);
const FOLDER = '^The folder src:';
const MAKER = '^Passed up to you';
const read = async (root: string, file: string): Promise<string> =>
  Bun.file(`${root}/${file}`).text();
/**
the last run's own directory in `base`, all others' gone
*/
const ownOf = (base: string): string => {
  const [own = '', ...others] = fs.readdirSync(base).filter((name) => name.startsWith('run-'));
  expect(others).toEqual([]);
  return `${base}/${own}`;
};

test('every tracked file is cut into parts that own each character once, and an edit lands through its part', async () => {
  const listed = await Bun.$`git -C ${REPOSITORY} ls-files -s -z`.text();
  const tracked = await Promise.all(
    listed.matchAll(/(?<mode>\d+) [^\t]*\t(?<file>[^\0]*)\0/gu).map(async ({ groups }) => {
      const { file = '', mode = '' } = groups ?? {};
      const at = Bun.file(`${REPOSITORY}/${file}`);
      const isFile = mode.startsWith('100') && (await at.exists());
      return { bytes: isFile ? await at.bytes() : new Uint8Array(), file, mode };
    }),
  );
  // read and not linked: linking takes each plain word of megabytes of data for a use of the code that declares it
  const view = readAll(tracked);
  expect(view.texts.size + view.skipped.length).toBe(tracked.length);
  for (const [file, text] of view.texts) {
    const parts = cut(file, text);
    // a part's own ground is what its holes, each another part's, leave of it
    const owned = parts
      .flatMap(({ from, holes, to }) => {
        const edges = [from, ...holes.flatMap((hole) => [hole.from, hole.to]), to];
        return Array.from({ length: edges.length / 2 }, (_unused, index) =>
          edges.slice(index * 2, index * 2 + 2),
        );
      })
      .filter(([from, to]) => from !== to)
      .toSorted(([left = 0], [right = 0]) => left - right);
    expect(owned.flat()).toEqual([
      0,
      ...owned.slice(1).flatMap(([from = 0]) => [from, from]),
      text.length,
    ]);
    const ids = parts.map(({ id }) => id);
    expect(ids).toEqual([...new Set(ids)]);
    // each part's longest stretch marked, all at once
    const patches = parts.flatMap((part) => {
      const stretches = part.code.split(/⟨[^⟩]*⟩/u);
      const [code = ''] = stretches.toSorted((left, right) => right.length - left.length);
      const found = patchesOf(text, part, [{ new: `\0${code}`, old: code }]);
      expect(found).toHaveLength(part.code.split(code).length === 2 ? 1 : 0);
      return found;
    });
    const marked = patched(text, patches);
    expect(marked.split('\0')).toHaveLength(patches.length + 1);
    expect(marked.replaceAll('\0', '')).toBe(text);
  }
});

const idsOf = (file: string, text: string): string[] =>
  cut(file, text).map(({ id }) => id.slice(file.length + 1));
const body = (line: string): string => `${line}\n`.repeat(LARGE);
test('code is cut by its layout, whatever its language, with what stands above a block in it', () => {
  const rust = `use std::fs;\n\n/// what it is\n#[derive(\n    Debug,\n)]\npub struct Shape {\n${body('    side: u8,')}}\n\nimpl Shape {\n${body('    // more')}}\n`;
  expect(idsOf('a.rs', rust)).toEqual(['imports', 'Shape', 'Shape (2)']);
  expect(cut('a.rs', rust)[1]?.code).toStartWith('/// what it is\n#[derive(');
  const swift = `@main\nstruct App: View {\n${body('  let a = 1')}}\n\nextension App {\n${body('  func b() {}')}}\n`;
  expect(idsOf('a.swift', swift)).toEqual(['App', 'App (2)']);
  const elixir = `defmodule My.App do\n${body('  @doc "it"')}end\n\ndefmodule My.Other do\n  @doc """\nout\n  """\n${body('  def a, do: 1')}end\n`;
  expect(idsOf('a.ex', elixir)).toEqual(['App', 'Other']);
  const shell = `#!/bin/sh\nset -eu\n\nbuild() {\n${body('  echo it')}}\n\nif [ -n "$1" ]; then\n  build\nelse\n${body('  true')}fi\n`;
  expect(idsOf('tool', shell)).toEqual(['set -eu', 'build', 'if [ -n "$1" ]; then']);
  const typed = `const { a, b: c = 1, ...rest } = it;\n/*\n a\nblock\n*/\nexport * from './a';\nexport default it;\nconst text = \`\nflush\n\`;\nconst long =\n  // why\n  1;\n`;
  expect(idsOf('a.ts', typed)).toEqual(['a, c, rest, exports, export default it;, text …']);
});
test('a long block gives up its larger inner blocks, a document is cut by its headings, a page by its sections', () => {
  expect(idsOf('a.ts', LONG)).toEqual(['long', 'long > inner1', 'long > inner2']);
  expect(cut('a.ts', LONG)[0]?.code).toContain('{\n⟨inner1⟩\n⟨inner2⟩\n  return');
  expect(idsOf('a.md', 'top\n# One\n```\n# not\n```\n## Two\n')).toEqual(['head', 'One', 'Two']);
  expect(idsOf('a.md', '# One\n')).toEqual(['One']);
  expect(idsOf('a.html', '<body>\n  <section id="x">\n</section>\n')).toEqual(['head', 'x']);
  expect(idsOf('a.json', '{\n"a": 1\n}\n')).toEqual(['(whole)']);
});
const WORDS = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu';
const twin = (name: string, words = WORDS): string =>
  `export const ${name} = (): string => {\n${words.replaceAll(/\w+/gu, "  '$&';\n")}};\n`;
test('parts are linked by the names they declare, their own file first, and likely twins are paired', () => {
  const parts = [
    ...cut('a.ts', twin('one')),
    ...cut('b.ts', twin('two')),
    ...cut('c.ts', twin('three', WORDS.replace('alpha', 'omega'))),
    ...cut('d.ts', 'one();'),
  ];
  const links = link(parts);
  expect(links.get('d.ts#one();')?.uses.map(({ id }) => id)).toEqual(['a.ts#one']);
  expect(links.get('a.ts#one')?.usedBy.map(({ id }) => id)).toEqual(['d.ts#one();']);
  expect(twinsOf(parts).map((pair) => pair.map(({ file }) => file).join(' '))).toEqual([
    'a.ts b.ts',
    'a.ts c.ts',
    'b.ts c.ts',
  ]);
});
test('a data file uses what it names as code does, never by a plain word of its prose', () => {
  const parts = [
    ...cut('a.ts', twin('take')),
    ...cut('b.ts', twin('takeAll')),
    ...cut('c.json', '{ "take": "They take it.",\n  "run": "takeAll" }\n'),
    // a script with no extension is code past its first part too
    ...cut('d', `#!/bin/sh\n${'echo\n'.repeat(LARGE)}\ntake\n`),
  ];
  const links = link(parts);
  expect(links.get('c.json#(whole)')?.uses.map(({ id }) => id)).toEqual(['b.ts#takeAll']);
  const users = links.get('a.ts#take')?.usedBy ?? [];
  expect(users.map(({ file }) => file)).toEqual(['d']);
  const all = parts.find(({ id }) => id === 'b.ts#takeAll');
  expect(all && meets(all, links.get(all.id)).map(({ text }) => text)).toEqual([
    '  "run": "takeAll" }',
  ]);
});
/**
the key of what is in `user`, the text of a file that uses the one of `used`, by the extension of both
*/
const keyWith = (kind: string, used: string, user = 'use(shape);\n'): string => {
  const parts = [...cut(`a.${kind}`, used), ...cut(`b.${kind}`, user)];
  const own = parts.at(-1);
  return own === undefined ? '' : keyOf(own, link(parts).get(own.id));
};
const ARROW =
  'export const shape = (\n  a: string,\n): {\n  b: number;\n} => {\n  return g(a);\n};\n';
const STRUCT = '#[derive(Debug)]\npub struct shape {\n    a: u8,\n}\n';
const RUST = '#[inline]\npub fn shape(\n    a: u8,\n) -> u8 {\n    todo()\n}\n';
const ELIXIR = '@doc "it"\ndef shape(a) do\n  todo\nend\n';
const PYTHON = 'def shape(a: int):\n    todo()\n';
const DERIVED = 'class shape(Base):\n    side = 1\n';
// each too long to give its methods whole
const WORK = `${'    work()\n'.repeat(INNER)}    last()\n`;
const LONG_PYTHON = `class shape:\n  def area(a: int):\n${WORK}  def edge():\n${WORK}`;
const LONG_TYPED = `export class shape {\n  area(a: string): number {\n${WORK}  }\n  edge(): number {\n${WORK}  }\n}\n`;
// each a language, the text of a thing used, a word of it, and whether that is in its face
const FACES: [string, string, string, boolean][] = [
  ['ts', ARROW, 'number', true],
  ['ts', ARROW, 'g(a)', false],
  ['rs', STRUCT, 'u8', true],
  ['rs', RUST, 'a: u8', true],
  ['rs', RUST, 'todo', false],
  ['ex', ELIXIR, '(a)', true],
  ['ex', ELIXIR, 'todo', false],
  ['py', PYTHON, 'int', true],
  ['py', PYTHON, 'todo', false],
  ['py', DERIVED, 'side', true],
  ['py', LONG_PYTHON, 'int', true],
  ['py', LONG_PYTHON, 'last', false],
  ['ts', LONG_TYPED, 'string', true],
  ['ts', LONG_TYPED, 'last', false],
];
test("a part's key is its own text to the space, all of a type it uses, and of a function all but the body", () => {
  for (const [kind, text, word, isFace] of FACES) {
    const isMoved = keyWith(kind, text) !== keyWith(kind, text.replace(word, 'other'));
    expect([text, word, isMoved]).toEqual([text, word, isFace]);
  }
  const nested = 'def f(a):\n    if a:\n        x()\n        y()\n';
  expect(keyWith('py', '', nested)).not.toBe(keyWith('py', '', nested.replace('    y', 'y')));
});
test('no two parts, files or folders share an id, whatever their names', () => {
  expect(idsOf('a.md', '# A\n# A (2)\n# A\n')).toEqual(['A', 'A (2)', 'A (3)']);
  const files = { 'a.md': '# b#c\n# x\n', 'a.md#b': '# c\n', 'a.md#x': '# y\n' };
  const tracked = Object.entries(files).map(([file, text]) => ({
    bytes: Buffer.from(text),
    file,
    mode: '100644',
  }));
  const ids = Object.values(viewOf('.', tracked, {}).targets).flatMap((tier) =>
    tier.map(({ id }) => id),
  );
  expect(ids).toEqual([...new Set(ids)]);
});
test('a file and a folder are asked what only they show: likely twins once, where they meet, and what is brought below', async () => {
  const root = await rig({
    'src/sub/c.ts': `${twin('one')}\n${twin('two')}\nthree();\n`,
    'src/sub/d.ts': twin('three'),
  });
  await ruled(root, [
    { proposals: [brought('hold in file')], when: '^=== src/sub/c.ts[^]*only what the whole file' },
    { proposals: [brought('hold in sub')], when: '^The folder src/sub:' },
    { proposals: [brought('hold again')], when: '^=== src/sub/c.ts[^]*only what the whole file' },
  ]);
  const { out } = await walk(root, []);
  expect(out).toStartWith('round 1: 6 parts, 1 files, 2 folders open · 2 brought, 0 made, 2 held');
  const prompts = await promptsOf(root);
  const asked = prompts.filter((prompt) => prompt.includes('\n\nThe folder src'));
  const [inSub = '', inTop = '', , again = ''] = asked;
  expect(inSub.match(/^- .* ~ .*$/gmu)?.map((pair) => pair.replaceAll(/#\w+/gu, ''))).toEqual([
    '- src/sub/c.ts ~ src/sub/c.ts',
    '- src/sub/c.ts ~ src/sub/d.ts',
    '- src/sub/c.ts ~ src/sub/d.ts',
  ]);
  expect(inSub).toContain('- src/sub/c.ts: hold in file');
  expect(inTop).toContain('judge whether each pair does one job twice:\nnone\n');
  expect(inTop).toContain('- src/sub/: hold in sub');
  expect(again).toContain('\n- src/sub/: hold in sub → held: ruled');
});
test('a folder that holds only folders is asked too, but not for the twins its one folder was', async () => {
  const root = await rig({
    'src/deep/in/c.ts': twin('one'),
    'src/deep/in/d.ts': twin('three'),
  });
  const { out } = await walk(root, ['--rounds', '1']);
  expect(out).toStartWith('round 1: 4 parts, 0 files, 3 folders open');
  const prompts = await promptsOf(root);
  const twins = prompts.flatMap((prompt) => {
    const [, folder, pairs = ''] =
      /\n\nThe folder (?<folder>.*):[^]*job twice:\n(?<pairs>[^]*?)\n\n/u.exec(prompt) ?? [];
    return folder === undefined ? [] : [[folder, pairs.replaceAll(/#\w+/gu, '')]];
  });
  expect(twins).toEqual([
    ['src/deep/in', '- src/deep/in/c.ts ~ src/deep/in/d.ts'],
    ['src/deep', 'none'],
    ['src', 'none'],
  ]);
});

test('a round lands what is folded on, holds what is not, sends up what crosses, and keeps all of it as a patch', async () => {
  const root = await rig({
    'src/c.md': '# C\n',
    'src/empty': '',
    'src/raw.bin': '\0',
    'src/x.lock': 'x\n',
  });
  await Bun.write(`${root}/repo/src/latin.txt`, LATIN);
  await Bun.$`ln -s a.ts src/link.ts`.cwd(`${root}/repo`);
  await committed(root);
  await ruled(root, [
    {
      ...ON_PART,
      faults: ['two is never tested here'],
      proposals: [
        brought('land one', [
          ['value + one', 'one + value'],
          ['export const one = 1;', 'export const one = 2;'],
        ]),
        brought('land over it', [['one = 1', 'one = 3']]),
        brought('hold it', [['value + one', 'value']]),
        brought('up make src/new.ts made', []),
        brought('land outside', [["import { two } from '../a';", '']]),
        brought('skip me', []),
      ],
    },
    {
      faults: ['two is never tested here'],
      proposals: [brought('make src/sub/d.ts made'), brought('make src/latin.txt cafe')],
      when: FOLDER,
    },
  ]);
  const { base, code, out, told } = await walk(root, [
    '--rounds',
    '1',
    '--format',
    'echo formatted >>"$HOME/formats"',
  ]);
  expect([code, told]).toEqual([0, '']);
  expect(out).toMatch(
    /^round 1: 3 parts, 0 files, 1 folders open · 8 brought, 4 made, 3 held, 1 unruled · \$0\.\d\d, /u,
  );
  expect(out).toContain('gigawalk src: stopped after 1 rounds · 8 brought, 4 made, 3 held · ');
  const patch = await read(base, 'result.patch');
  expect(patch).toContain('+export const one = 2;');
  expect(patch).toContain('=> one + value;');
  expect(patch).toContain('+++ b/src/new.ts');
  expect(patch).toContain('+++ b/src/sub/d.ts');
  const report = await read(base, 'report.md');
  expect(report).toContain('- r1 `src/a.ts#one, two`: land one\n  plainer ruled');
  expect(report).toContain('- r1 `src/a.ts#one, two`: hold it\n  ruled');
  expect(report.match(/never tested/gu)).toHaveLength(1);
  // the checkout is as it was, and the patch is good for it
  expect(await read(root, 'repo/src/a.ts')).toBe(SOURCE);
  expect(await Bun.$`git -C ${root}/repo status --porcelain`.text()).toBe('');
  await Bun.$`git -C ${root}/repo apply --check ${base}/result.patch`;
  expect(await Bun.$`git -C ${ownOf(base)}/clone log -2 --format=%s`.text()).toBe(
    'form: next\nform: next\n',
  );
  expect(await read(root, 'formats')).toStartWith('formatted\n');
  const [asked] = await calls(root);
  expect(asked?.argv).toContain('--safe-mode');
  expect(asked?.argv[asked.argv.indexOf('--setting-sources') + 1]).toBe('');
  // another on top of it reports what both made and saw
  await walk(root, ['--rounds', '1']);
  const both = await read(base, 'report.md');
  expect(both).toContain('land one');
  expect(both).toContain('never tested');
  expect(await read(base, 'result.patch')).toBe(patch);
  await Bun.write(`${root}/repo/src/b.txt`, LATIN);
  await committed(root);
  const dry = await walk(root, ['--dry']);
  for (const each of [
    'c.md',
    'b.txt (not UTF-8)',
    'link.ts (symlink)',
    'raw.bin (binary)',
    'empty (empty)',
    'x.lock (lock file)',
  ]) {
    expect(dry.out).toContain(`src/${each}`);
  }
});

test('a red check bisects the batch and leaves only what broke it; a maker that leaves one red is set aside', async () => {
  const root = await rig();
  await ruled(root, [
    {
      ...ON_PART,
      proposals: [
        LAND,
        brought('land two', [['value + one', 'BROKEN']]),
        brought('land note', [['// what one is', '// it is']]),
      ],
    },
  ]);
  const { base, code, out, told } = await walk(root, ['--rounds', '1']);
  expect([code, told]).toEqual([0, '']);
  expect(out).toContain('3 brought, 2 made, 1 held, 0 unruled');
  const patch = await read(base, 'result.patch');
  expect(patch).toContain('+// it is');
  expect(patch).not.toContain('BROKEN');
  const asked = await calls(root);
  expect(asked.at(-1)?.prompt).toContain('"red":"! grep -rq BROKEN src: exit 1');
  // what it may do names no check, which could be read as a pattern
  expect(asked.at(-1)?.argv.join(' ')).toEndWith(
    ` --allowedTools Edit(./src/**) Write(./src/**) Bash(${ownOf(base)}/check)`,
  );
  await Bun.$`${ownOf(base)}/check`;
  await Bun.write(`${ownOf(base)}/clone/src/bad.ts`, 'BROKEN\n');
  const { exitCode } = await Bun.$`${ownOf(base)}/check`.nothrow();
  expect(exitCode).toBe(1);

  await ruled(root, [
    {
      ...ON_PART,
      proposals: [brought('up make src/bad.ts BROKEN'), brought('up only')],
      when: '^### src/a',
    },
  ]);
  await Bun.write(`${root}/repo/src/a.ts`, SOURCE.replace('one = 1', 'one = 7'));
  await committed(root);
  const red = await walk(root, ['--rounds', '1']);
  expect(red.out).toContain('2 brought, 0 made, 1 held, 1 unruled');
  expect(red.told).toContain(`set aside in ${base}/red-1.diff: the maker left a check red: `);
  expect(await read(red.base, 'red-1.diff')).toContain('+BROKEN');
  expect(await read(red.base, 'result.patch')).toBe('');
  // one more try was asked for, and no third
  const makers = await promptsOf(root);
  expect(makers.filter((prompt) => prompt.includes('\n\nPassed up to you'))).toHaveLength(2);
});
// what the maker is asked for a second time only
const AGAIN = 'A maker before you ruled as below';
const UP = [brought('up make src/good.ts fine'), brought('up make src/note.txt BROKEN')];
test('a maker that left a check red mends its own work once, and only what it takes back is not made', async () => {
  const root = await rig({ 'src/note.txt': 'same\n' });
  const answer = {
    rulings: [
      { id: 'r1p1', made: true, reason: 'stands' },
      { id: 'r1p2', made: false, reason: 'breaks it' },
    ],
  };
  await ruled(root, [
    { ...ON_PART, proposals: UP },
    {
      says: JSON.stringify({ structured_output: answer, total_cost_usd: 1 }),
      when: AGAIN,
      writes: { 'src/note.txt': 'same\n' },
    },
  ]);
  // what a check leaves beside the first maker's work is not the second's
  const junk = 'test ! -f src/good.ts || echo junk >src/junk.ts';
  const { base, out, told } = await walk(root, ['--rounds', '1', '--check', junk]);
  expect([out.includes('2 brought, 1 made, 1 held, 0 unruled'), told]).toEqual([true, '']);
  const patch = await read(base, 'result.patch');
  expect(patch.match(/^\+.*$/gmu)).toEqual(['+++ b/src/good.ts', '+fine']);
  expect(fs.existsSync(`${base}/red-1.diff`)).toBe(false);
  const prompts = await promptsOf(root);
  expect(prompts.at(-1)).toContain('but it left a check red: ! grep -rq BROKEN src: exit 1');
  expect(prompts.at(-1)?.match(/^\{.*"made":true.*\}$/gmu)).toHaveLength(2);
  // what each kind of agent came to is kept: the makers' cent and dollar as one
  const state: unknown = await Bun.file(`${base}/state.json`).json();
  const kinds = { defend: CENT, folder: CENT, make: 1 + CENT, needs: CENT };
  expect(state).toMatchObject({ run: { rounds: [{ kinds }] } });
});
test("a second try that breaks a rule is refused, and with none to be had the first maker's work is set aside", async () => {
  const root = await rig({ '.gitignore': '*.log\n', 'src/note.txt': 'same\n' });
  await ruled(root, [
    { ...ON_PART, proposals: UP },
    { when: AGAIN, writes: { 'src/n.log': 'x\n' } },
  ]);
  const { base, out, told } = await walk(root, ['--rounds', '1']);
  expect(out).toContain('2 brought, 0 made, 0 held, 2 unruled');
  expect(told).toContain('red-1.diff: the maker wrote what Git ignores, src/n.log');
  expect(fs.existsSync(`${ownOf(base)}/clone/src/n.log`)).toBe(false);
  const poor = await rig({ 'src/note.txt': 'same\n' });
  await ruled(poor, [
    { ...ON_PART, proposals: [...UP, brought('up only')] },
    { cost: DEAR, when: MAKER },
  ]);
  const spent = await walk(poor, ['--max', '10.2', '--rounds', '1']);
  expect(spent.out).toContain('3 brought, 0 made, 1 held, 2 unruled');
  expect(spent.told).toContain('red-1.diff: the maker left a check red: ');
  expect(spent.told).toContain('and it was not mended: Error: make: Error: no agent fits the $0.');
  const kept = await read(spent.base, 'red-1.diff');
  expect(kept).toContain('+BROKEN');
  expect(kept).toContain('+fine');
});

test('two looks at one text close it, each with its own question, and a later run keeps them', async () => {
  const root = await rig();
  const { code, out } = await walk(root, ['--rounds', '5']);
  expect(code).toBe(0);
  expect(out).toContain('gigawalk src: ended, nothing open · 0 brought');
  expect(out.match(/^round/gmu)).toHaveLength(2);
  const prompts = await promptsOf(root);
  const [first = '', second = '', ...more] = prompts.filter((prompt) =>
    prompt.includes('\n### src/a.ts#one, two\n'),
  );
  expect(first).toContain('Put these to each statement');
  expect(second).toContain('Do the other thing');
  expect(more).toEqual([]);
  await ruled(root, []);
  const again = await walk(root, []);
  expect(again.out).toContain('ended, nothing open');
  expect(await calls(root)).toEqual([]);
});

test('to the end, two fresh challengers are ruled on and nothing of theirs is made', async () => {
  const root = await rig();
  const found = ['fold it', 'hold it', 'same as it'].map((what) =>
    Object.assign(brought(what), { where: 'src/a.ts' }),
  );
  await ruled(root, [
    { proposals: found, when: '^Read every file line by line' },
    { ...ON_PART, proposals: [brought('hold')] },
  ]);
  const { base, out } = await walk(root, ['--end']);
  expect(out).toContain('ended, nothing open');
  expect(out).toContain('fresh: 1 of 3 won');
  expect(await read(base, 'report.md')).toContain('fold it');
  expect(await read(base, 'result.patch')).toBe('');
  // a later run's are told on top of them, and it rules on its own alone
  const more = Object.assign(brought('fold more'), { where: 'src/a.ts' });
  await ruled(root, [{ proposals: [more], when: '^Read every file line by line' }]);
  const again = await walk(root, ['--fresh']);
  expect(again.out).toContain('fresh: 2 of 4 won');
  const prompts = await promptsOf(root);
  expect(prompts.at(-1)?.match(/^\{"id":"f\d"/gmu)).toEqual(['{"id":"f4"']);
  expect(await read(base, 'report.md')).toMatch(/won `src\/a\.ts`: fold it[^]*: fold more/u);
  await ruled(root, []);
  await walk(root, ['--fresh']);
  expect(await promptsOf(root)).toHaveLength(2);
});

test('what one agent does not answer stays open and stops no other; when none answers the run says so', async () => {
  const root = await rig();
  await ruled(root, [
    { says: '', when: PART },
    { says: '{"is_error":true,"total_cost_usd":0.5}', when: '^### src/sub/b' },
  ]);
  const { out, told } = await walk(root, ['--rounds', '1']);
  expect(told).toContain('✘ Error: part src/a.ts#one, two: Error: claude exited 1 with no answer');
  expect(told).toContain('✘ Error: part src/sub/b.ts');
  expect(out).toContain('2 of 2 parts open');
  const none = await rig();
  await ruled(none, [{ isAlways: true, says: '', when: '' }]);
  expect(await refusal(none, [])).toContain(
    'no agent answered; the same command goes on from here',
  );
  // nor when claude may not be run, or is not there
  await Bun.$`chmod 644 ${none}/bin/claude`;
  expect(await refusal(none, [])).toContain('claude exited 126 with no answer');
  await Bun.$`mv ${none}/bin/claude ${none}/claude`;
  expect(await refusal(none, [])).toContain('claude exited 127 with no answer');
  await Bun.$`mv ${none}/claude ${none}/bin/claude && chmod 755 ${none}/bin/claude`;
  await ruled(none, []);
  // and those that never began are not paid for
  const after = await walk(none, ['--rounds', '1']);
  expect(after.out).toContain('$0.04, $0.04 in all');
});

test("a round's estimate holds what each file's defender is given to read, the files it meets too", async () => {
  // two users of a long file, or of nothing, with as much text
  const estimated = async (used: string): Promise<number> => {
    const long = `export const ${WORDS.replaceAll(' ', '_')} = [\n${'  12345678,\n'.repeat(HUGE / 2)}];\n`;
    const users = Object.fromEntries(['c', 'd'].map((name) => [`src/${name}.ts`, `${used};\n`]));
    const { out } = await walk(await rig({ 'src/long.ts': long, ...users }), ['--dry']);
    return Number(/a round about \$(?<dollars>.*)/u.exec(out)?.groups?.['dollars']);
  };
  const apart = await estimated(WORDS.replaceAll(' ', '-'));
  const met = await estimated(WORDS.replaceAll(' ', '_'));
  expect(Math.round((met - apart) / READ_WHOLE)).toBe(2);
});
test('an agent waits for a slot of money, and a round that would not fit what is left does not start', async () => {
  const words = WORDS.match(/\b\w{5}\b/gu) ?? [];
  const files = Object.fromEntries(
    words.map((word) => [`src/${word}.ts`, `export const ${word} = 1;\n`]),
  );
  const root = await rig(files);
  const { out } = await walk(root, ['--max', '3']);
  expect(out.match(/^round/gmu)).toHaveLength(2);
  const dear = await rig();
  await ruled(dear, [{ cost: DEAR, when: PART }]);
  const { out: stopped, told } = await walk(dear, ['--max', '9', '--rounds', '3']);
  expect(stopped).toContain('stopped, as the next round needs about $');
  expect(told).toContain('left to spend');
  // out of money with not one answer, it ends all the same, and the next has its own
  const broke = await rig();
  await ruled(broke, [{ isAlways: true, says: '{"is_error":true,"total_cost_usd":3}', when: '' }]);
  const { code, out: said } = await walk(broke, ['--max', '5']);
  expect(code).toBe(0);
  expect(said).toContain('and $0.00 is left · 0 brought');
  await ruled(broke, []);
  const { out: next } = await walk(broke, ['--max', '5']);
  expect(next).toContain('ended, nothing open');
});

const KILLED = [
  { ...ON_PART, proposals: [LAND, brought('up make src/new.ts made')] },
  { isKilling: true, when: MAKER },
];
test('a killed run goes on where it stood, asking again only what was in flight, whose worst cost is paid', async () => {
  const root = await rig();
  await ruled(root, KILLED);
  await killed(root, ['--rounds', '1']);
  const before = await promptsOf(root);
  await ruled(root, []);
  const { base, out } = await walk(root, ['--rounds', '1']);
  expect(out).toContain('2 brought, 2 made');
  // the maker's three dollars, then its cent
  expect(out).toMatch(/ \$3\.\d\d in all/u);
  const [again = '', ...more] = await promptsOf(root);
  // the same prompt, but for the script in the run's own directory
  const own = /\/run-\w+/gu;
  expect(again.replaceAll(own, '')).toBe(before.at(-1)?.replaceAll(own, '') ?? '');
  expect(more).toEqual([]);
  const patch = await read(base, 'result.patch');
  expect(patch).toContain('+++ b/src/new.ts');
  expect(patch).toContain('+export const one = 2;');
});
test('what a killed run left running reaches no later one, nor does a lock its Git left', async () => {
  const root = await rig();
  await Bun.$`mkfifo ${root}/go ${root}/done`;
  // the check kills the walk, and writes in its clone once the next one is at work
  const stray = 'kill -9 $PPID; read -r _ <"$HOME/go"; echo a >src/stray.ts; echo a >"$HOME/done"';
  await killed(root, ['--check', stray]);
  await ruled(root, [{ ...ON_PART, proposals: [LAND] }]);
  // after a batch, though not before the first
  const format =
    'mkdir "$HOME/ready" 2>/dev/null || { echo a >"$HOME/go"; read -r _ <"$HOME/done"; }';
  const { base, out } = await walk(root, ['--rounds', '1', '--format', format]);
  expect(out).toContain('1 brought, 1 made');
  const patch = await read(base, 'result.patch');
  expect(patch).toContain('+export const one = 2;');
  expect(patch).not.toContain('stray');
  await Bun.write(`${ownOf(base)}/clone/.git/index.lock`, '');
  const dry = await walk(root, ['--dry']);
  expect([dry.code, dry.told]).toEqual([0, '']);
  // what it made is still there
  await walk(root, ['--rounds', '1']);
  expect(await read(base, 'result.patch')).toBe(patch);
  ownOf(base);
});
test('a fresh challenger who answered before a kill is not asked again', async () => {
  const root = await rig();
  await ruled(root, [
    {
      proposals: [Object.assign(brought('fold it'), { where: 'src/a.ts' })],
      when: '^Read every file line by line',
    },
    { isKilling: true, when: 'a second one asking the same' },
  ]);
  await killed(root, ['--rounds', '1', '--fresh']);
  await ruled(root, []);
  const { out } = await walk(root, ['--rounds', '1', '--fresh']);
  expect(out).toContain('fresh: 1 of 1 won');
  expect(await promptsOf(root)).toHaveLength(1);
});

test('once HEAD has moved the walk begins anew: its result is kept beside, and what it made is known where it landed', async () => {
  const root = await rig();
  const shaOf = async (): Promise<string> => {
    const sha = await Bun.$`git -C ${root}/repo rev-parse HEAD`.text();
    return sha.slice(0, SHA);
  };
  const first = await shaOf();
  await ruled(root, KILLED);
  await killed(root, ['--rounds', '1']);
  await committed(root);
  await ruled(root, [{ ...ON_PART, proposals: [LAND] }]);
  const { base, out } = await walk(root, ['--rounds', '1']);
  expect(out).toContain(`begun anew, as HEAD was ${first} before; its patch and report are `);
  expect(await read(base, `${first}.patch`)).toContain('+export const one = 2;');
  expect(await read(base, `${first}.md`)).toContain('`: land one\n');
  expect(await read(base, `${first}.md`)).toContain(
    '- r1p2 `src/a.ts#one, two`: up make src/new.ts',
  );
  const unlanded = await promptsOf(root);
  expect(unlanded.join('\n')).not.toContain('land one → made');
  // landed, it is known as made
  await Bun.$`git -C ${root}/repo apply ${base}/result.patch`;
  const second = await shaOf();
  await committed(root);
  await ruled(root, []);
  await walk(root, ['--rounds', '1']);
  const landed = await promptsOf(root);
  expect(landed.join('\n')).toContain('land one → made');
  // and one start's result never takes another's place
  const kept = await read(base, `${second}.patch`);
  await Bun.$`git -C ${root}/repo checkout -q ${second}`;
  await walk(root, ['--rounds', '1']);
  await Bun.$`git -C ${root}/repo checkout -q ${first}`;
  const { out: again } = await walk(root, ['--rounds', '1']);
  expect(again).toContain(`${base}/${second}-2.patch`);
  expect(await read(base, `${second}.patch`)).toBe(kept);
});
test("a shallow repository's walk goes on once its root has moved", async () => {
  const root = await rig();
  // with a commit below it, or a clone of depth 1 is whole
  await committed(root);
  await Bun.$`mv repo upstream && git clone -q --depth 1 file://${root}/upstream repo`.cwd(root);
  await ruled(root, [{ ...ON_PART, proposals: [LAND] }]);
  await walk(root, ['--rounds', '1']);
  await Bun.$`git ${AS} commit -q --allow-empty -m 'form: next'`.cwd(`${root}/upstream`);
  await Bun.$`git fetch -q --depth 1 && git reset -q --hard origin/HEAD`.cwd(`${root}/repo`);
  const { base, code } = await walk(root, ['--rounds', '1']);
  expect(code).toBe(0);
  ownOf(base);
});

test('what landed stays known as made, though a later run changes nothing or its own does not land', async () => {
  const root = await rig({ 'src/note.txt': 'same\n' });
  await ruled(root, [{ ...ON_PART, proposals: [LAND] }]);
  const { base } = await walk(root, ['--rounds', '1']);
  await Bun.$`git -C ${root}/repo apply ${base}/result.patch`;
  await committed(root);
  await ruled(root, [{ ...ON_PART, proposals: [brought('up make src/note.txt same')] }]);
  await walk(root, ['--rounds', '1']);
  expect(await read(base, 'result.patch')).toBe('');
  // the owner goes on elsewhere, and then in the folder
  await Bun.write(`${root}/repo/README.md`, 'more\n');
  await committed(root);
  const more = brought('land more', [['value + one', 'one + value']]);
  await ruled(root, [{ ...ON_PART, proposals: [more] }]);
  const { out } = await walk(root, ['--rounds', '1']);
  expect(out).toContain('1 made');
  const second = await promptsOf(root);
  expect(second.join('\n')).toContain('land one → made');
  expect(second.join('\n')).toContain('make src/note.txt same → made');
  await Bun.write(`${root}/repo/src/sub/b.ts`, `${USER}\nexport const four = 4;\n`);
  await committed(root);
  await ruled(root, []);
  await walk(root, ['--rounds', '1']);
  const third = await promptsOf(root);
  expect(third.join('\n')).toContain('land one → made');
  expect(third.join('\n')).not.toContain('land more → made');
});

test('what a setup or a check leaves is neither committed nor cleaned away, and the start must stay as it is', async () => {
  const root = await rig();
  await ruled(root, [
    { proposals: [LAND], unit: ON_PART.unit, when: `${PART}[^]*Do the other thing` },
  ]);
  const setup = 'echo hi >"gen [1].txt"; mkdir src/gen; echo hi >src/gen/x.ts';
  const { base, out, told } = await walk(root, [
    '--setup',
    setup,
    '--check',
    'test -f "gen [1].txt" && test -f src/gen/x.ts',
    // it judges what is committed, so what it does to that is not
    '--check',
    'echo junk >>src/sub/b.ts; echo junk >src/junk.ts',
    // nor does it see what a formatter does outside the folder, which is not either
    '--format',
    '! grep -q "one = 2" src/a.ts || echo junk >>README.md',
    '--check',
    '! grep -q junk README.md',
  ]);
  expect([out.match(/1 made/gu)?.length, told]).toEqual([2, '']);
  const patch = await read(base, 'result.patch');
  expect(patch).toContain('one = 2');
  expect(patch).not.toMatch(/gen|junk/u);
  expect(await refusal(root, ['--format', 'echo "// more" >>src/a.ts'])).toBe(
    'gigawalk: --setup or --format changes the start, so commit that first:\nsrc/a.ts\n\n',
  );
});

test("a maker's work lands whole or not at all: not what Git ignores, nor what it says it did not make", async () => {
  const root = await rig({ '.gitignore': '*.log\n' });
  await ruled(root, [
    {
      ...ON_PART,
      proposals: [brought('up make src/n.log made'), brought('up make src/n.ts made')],
    },
  ]);
  const needing = ['--rounds', '1', '--check', 'test ! -f src/n.ts || test -f src/n.log'];
  const { base, out, told } = await walk(root, needing);
  expect(out).toContain('2 brought, 0 made, 0 held, 2 unruled');
  expect(told).toContain('red-1.diff: the maker wrote what Git ignores, src/n.log');
  expect(await read(base, 'red-1.diff')).toContain('+++ b/src/n.log');
  expect(await read(base, 'result.patch')).toBe('');
  expect(fs.existsSync(`${ownOf(base)}/clone/src/n.log`)).toBe(false);
  await ruled(root, [
    { ...ON_PART, proposals: [brought('hold it'), brought('up slip src/z.ts sneaky')] },
  ]);
  const slipped = await walk(root, needing);
  expect(slipped.out).toContain('2 brought, 0 made, 2 held, 0 unruled');
  expect(slipped.told).toContain('the maker says it made nothing, yet changed: src/z.ts');
  expect(await read(base, 'result.patch')).toBe('');
  // each is kept beside those of the runs before
  expect(await read(base, 'red-1.diff')).toContain('+++ b/src/n.log');
  expect(await read(base, 'red-1-2.diff')).toContain('+++ b/src/z.ts');
});

test("a maker's work is formatted before it is checked, and a formatter that fails on it leaves it red", async () => {
  const root = await rig();
  await ruled(root, [{ ...ON_PART, proposals: [brought('up make src/new.ts loose')] }]);
  const tight = '! grep -q loose src/new.ts 2>/dev/null || echo tight >src/new.ts';
  const { base, out, told } = await walk(root, ['--rounds', '1', '--format', tight]);
  expect([out.includes('1 brought, 1 made'), told]).toEqual([true, '']);
  expect(await read(base, 'result.patch')).toContain('+tight\n');
  await ruled(root, [{ ...ON_PART, proposals: [brought('up make src/other.ts odd')] }]);
  const failing = await walk(root, ['--rounds', '1', '--format', 'test ! -f src/other.ts']);
  expect(failing.told).toContain('the maker left a check red: test ! -f src/other.ts: exit 1');
});

test('a proposal no one ruled on is reported in full, and two answers for one part are one', async () => {
  const root = await rig();
  const twice = [[], [brought('skip it', [['value + one', 'value']])]].map((proposals) => ({
    proposals,
    unit: ON_PART.unit,
  }));
  const answer = { structured_output: { answers: twice, faults: [] } };
  await ruled(root, [{ says: JSON.stringify(answer), when: PART }]);
  const { base, out } = await walk(root, ['--rounds', '1']);
  expect(out).toContain('1 brought, 0 made, 0 held, 1 unruled');
  expect(await read(base, 'report.md')).toContain(
    '## Unruled, not applied\n\n- r1p1 `src/a.ts#one, two`: skip it\n  plainer\n\n      -value + one\n      +value\n',
  );
  // brought again, by its edits or in its words, it is listed by the last ruling alone
  await ruled(root, [
    { ...ON_PART, proposals: [brought('hold it', [['value + one', 'value']]), brought('hold on')] },
    { says: '', when: 'You defend src/a' },
    { says: '', when: MAKER },
  ]);
  const { out: more } = await walk(root, ['--rounds', '1']);
  expect(more).toContain('2 brought, 0 made, 0 held, 2 unruled');
  expect(await read(base, 'report.md')).not.toContain('skip it');
  await ruled(root, [{ ...ON_PART, proposals: [brought('hold on')] }]);
  await walk(root, ['--rounds', '1']);
  const report = await read(base, 'report.md');
  expect(report.match(/: hold (?:it|on)/gu)).toEqual([': hold on', ': hold it']);
});

test('a check leaves none of its process group: not when done, past its limit, or when the walk is stopped in it', async () => {
  const root = await rig();
  // each the seconds of a sleep no other process has
  const [done, late, stopped] = ['86401.5', '86402.5', '86403.5'];
  using kills = spyOn(process, 'kill');
  const { code } = await walk(root, ['--rounds', '1', '--check', `sleep ${done} & true`]);
  expect(code).toBe(0);
  // each group's last kill is refused, as only then is none of it left: one alone can miss a child being forked
  const lasts = new Map(
    kills.mock.calls.map(([group], index) => [group, kills.mock.results[index]?.type]),
  );
  expect([...new Set(lasts.values())]).toEqual(['throw']);
  await gone(`sleep ${done}`);
  expect(await refusal(root, ['--check', `sleep ${late}; true`], { limit: LIMIT })).toContain(
    'could be judged: sleep 86402.5; true: exit 137',
  );
  await gone(`sleep ${late}`);
  await Bun.$`mkfifo ${root}/up`;
  const child = started(root, ['--check', `echo up >"$HOME/up"; sleep ${stopped}; true`]);
  await Bun.$`cat ${root}/up`.quiet();
  child.kill('SIGTERM');
  expect(await child.exited).toBe(1);
  await gone(`sleep ${stopped}`);
});

test("the owner's repository is only read, whatever Git's own variables say", async () => {
  const root = await rig();
  const index = `${root}/repo/.git/index`;
  const { mtimeMs } = fs.statSync(index);
  // a time the index does not have, which a `git status` would write in it
  fs.utimesSync(`${root}/repo/src/a.ts`, 1, 1);
  await ruled(root, [{ ...ON_PART, proposals: [LAND] }]);
  const { out } = await walk(root, ['--rounds', '1'], {
    env: { GIT_DIR: `${root}/repo/.git`, GIT_WORK_TREE: `${root}/repo` },
  });
  expect(out).toContain('1 made');
  expect(fs.statSync(index).mtimeMs).toBe(mtimeMs);
  expect(await read(root, 'repo/src/a.ts')).toBe(SOURCE);
  expect(await Bun.$`git -C ${root}/repo branch`.text()).toBe('* main\n');
});

test("the owner's settings of Git change neither what a walk makes nor his repository", async () => {
  const root = await rig();
  await Bun.write(
    `${root}/.gitconfig`,
    '[apply]\nwhitespace = error\n[clone]\ndefaultRemoteName = up\n[color]\nui = always\n[core]\nautocrlf = true\nfsmonitor = true\n[diff]\nexternal = echo\n[protocol]\nversion = 0\n',
  );
  await ruled(root, [
    {
      ...ON_PART,
      proposals: [
        brought('land spaced', [['one = 1;', 'one = 2;  ']]),
        brought('up make src/bad.ts BROKEN'),
      ],
    },
  ]);
  const before = fs.readdirSync(`${root}/repo/.git`);
  const flags = ['--rounds', '1', '--check', 'git rev-parse -q --verify origin/main'];
  const ending = ['--check', 'git ls-files --eol src/a.ts | grep -q w/lf'];
  const { base, out } = await walk(root, [...flags, ...ending]);
  expect(out).toContain('2 brought, 1 made, 0 held, 1 unruled');
  expect(await read(base, 'result.patch')).toContain('+export const one = 2;  \n');
  expect(await read(base, 'red-1.diff')).toContain('\n+BROKEN\n');
  // killed after a commit and before its checkout, a walk leaves it under no name, which the first protocol gives none by
  await Bun.$`git -C ${ownOf(base)}/clone checkout -q --detach origin/main`;
  const { code } = await walk(root, flags);
  expect(code).toBe(0);
  expect(fs.readdirSync(`${root}/repo/.git`)).toEqual(before);
});

test('the entry prints a dry cut, and no agent is asked', async () => {
  const root = await rig();
  const dry = await Bun.$`${process.execPath} ${ENTRY} . src --dry`
    .cwd(`${root}/repo`)
    .env(environmentOf(root))
    .text();
  expect(dry).toStartWith(
    'gigawalk src · open: 2 of 2 parts, 0 of 0 files, 1 of 1 folders · a round about $',
  );
  expect(await calls(root)).toEqual([]);
});

test('past the limit an agent is given a map and the tools to read with', async () => {
  const root = await rig({
    'src/big.ts': `${LONG}export const big = [\n${'  12345678,\n'.repeat(HUGE)}];\n`,
    'src/user.ts': `import { big, long } from './big';\n${'long(big);\n'.repeat(CALLS)}`,
  });
  const { code } = await walk(root, ['--rounds', '1'], { folder: '.' });
  expect(code).toBe(0);
  const asked = await calls(root);
  const reading = asked.filter(({ argv }) => argv.includes('Read,Grep,Glob'));
  expect(reading.some(({ prompt }) => prompt.includes('Too long to give whole'))).toBe(true);
  expect(asked.some(({ prompt }) => prompt.includes('more lines'))).toBe(true);
});

test('refuses what it cannot read, a folder with uncommitted changes, a failed setup, a red start, a held target', async () => {
  const root = await rig({ 'src/[slug]/p.ts': 'export const p = 1;\n' });
  expect(await refusal(root, ['--rounds', '0'])).toContain('usage: gigawalk.ts <repo> <folder>');
  expect(await refusal(root, [], { folder: 'src/[slug]' })).toContain('the "[" in src/[slug] or ');
  expect(await refusal(root, ['--setup', 'true', '--setup', 'exit 1'])).toContain(
    '--setup and --format: { true',
  );
  expect(await refusal(root, ['--check', 'echo why; false'])).toContain(
    'red before any change, so none could be judged: echo why; false: exit 1\nwhy',
  );
  expect(await refusal(root, [], { folder: 'none' })).toContain('gigawalk: git -C');
  // the first run stands in its setup, on two pipes, while a second is refused
  await Bun.$`mkfifo ${root}/up ${root}/go`;
  const first = refusal(root, ['--setup', 'echo up >"$HOME/up"; read -r _ <"$HOME/go"; exit 1']);
  await Bun.$`cat ${root}/up`.quiet();
  expect(await refusal(root, ['--dry'])).toContain('gigawalk: another run holds ');
  await Bun.$`echo go > ${root}/go`;
  expect(await first).toContain('--setup');
  await Bun.write(`${root}/repo/src/a.ts`, 'changed\n');
  expect(await refusal(root, [])).toContain(
    'src has uncommitted changes, which the walk would not see:\n M src/a.ts',
  );
  await Bun.$`git config status.showUntrackedFiles no && echo a >src/new.ts`.cwd(`${root}/repo`);
  expect(await refusal(root, [])).toContain('\n?? src/new.ts');
});
